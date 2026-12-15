/**
 * ============================================================================
 * LinkedIn & Google Alerts Ingestor for DeployMe (Google Apps Script)
 * ============================================================================
 *
 * PURPOSE:
 * Automates the collection of fresh job postings from official LinkedIn Job Alert
 * and Google Alerts emails delivered to Gmail, parses and cleans job details
 * using linear O(N) non-backtracking HTML scanning, and pushes incremental batches
 * to the async DeployMe ingestion endpoint (/api/internal/jobs/ingest -> 202).
 *
 * 100% Free - Eliminates the need for paid RapidAPI JSearch or Firecrawl scrapers.
 *
 * SETUP INSTRUCTIONS:
 * 1. Open https://script.google.com -> New project ("DeployMe LinkedIn Ingestor").
 * 2. Paste this entire script into Code.gs.
 * 3. Configure Script Properties:
 *    - API_URL          -> https://<your-render-app>.onrender.com/api/internal/jobs/ingest
 *    - API_BEARER_TOKEN -> <YOUR_PIPELINE_API_SECRET_OR_API_BEARER_TOKEN>
 * 4. Run createDailyTrigger() or configure a daily 20:30 Asia/Gaza trigger.
 * ============================================================================
 */

// Configuration Defaults
var CONFIG = {
  SEARCH_QUERY:
    '(from:(jobalerts-noreply@linkedin.com OR jobs-noreply@linkedin.com) OR from:googlealerts-noreply@google.com) newer_than:1d -label:Processed-DeployMe',
  LABEL_NAME: 'Processed-DeployMe',
  MAX_THREADS: 15,
  BATCH_SIZE: 25,
  MAX_EXECUTION_MS: 240000, // 4-minute hard guard (well below Google's 6-minute limit)
  MAX_ANCHOR_TEXT_CHARS: 4000,
  MAX_ANCHORS_PER_EMAIL: 2000,
  REQUEST_TIMEOUT_MS: 30000,
  PAYWALLED_DOMAINS: [
    'lensa.com',
    'jobright.ai',
    'flexjobs.com',
    'jobleads.com',
    'bebee.com',
    'ziprecruiter.com',
    'remotive.com/accelerator',
  ],
};

/**
 * Main entry point: Wakes Render via /health, processes Gmail alert threads
 * incrementally within MAX_EXECUTION_MS, and labels each thread immediately
 * after its batches are accepted (2xx).
 */
function ingestLinkedInAlerts() {
  var startTime = Date.now();
  var scriptProps = PropertiesService.getScriptProperties();
  var apiUrl = scriptProps.getProperty('API_URL');
  var apiToken = scriptProps.getProperty('API_BEARER_TOKEN');

  if (!apiUrl || !apiToken) {
    Logger.log(
      '[DeployMe] ERROR: Missing API_URL or API_BEARER_TOKEN in Script Properties. Ingestion aborted.',
    );
    return;
  }

  Logger.log('[DeployMe] Searching Gmail for LinkedIn/Google job alert threads...');
  var threads = GmailApp.search(CONFIG.SEARCH_QUERY, 0, CONFIG.MAX_THREADS);

  if (!threads || threads.length === 0) {
    Logger.log('[DeployMe] No unprocessed job alert emails found.');
    return;
  }

  Logger.log('[DeployMe] Found ' + threads.length + ' unprocessed email thread(s).');

  // Wake Render cold-start instance before posting batches
  wakeBackendHealth(apiUrl);

  var label = getOrCreateLabel(CONFIG.LABEL_NAME);
  var seenUrls = {};
  var totalAccepted = 0;
  var threadsLabeled = 0;

  for (var i = 0; i < threads.length; i++) {
    if (Date.now() - startTime >= CONFIG.MAX_EXECUTION_MS) {
      Logger.log(
        '[DeployMe] Time guard reached (' +
          CONFIG.MAX_EXECUTION_MS +
          'ms) after ' +
          i +
          ' thread(s). Stopping cleanly for next run.',
      );
      break;
    }

    var thread = threads[i];
    var threadJobs = [];
    var messages = thread.getMessages();

    for (var m = 0; m < messages.length; m++) {
      try {
        var message = messages[m];
        var fromHeader = (message.getFrom() || '').toLowerCase();
        var subject = typeof message.getSubject === 'function' ? message.getSubject() : '';
        var htmlBody = message.getBody() || '';
        var messageDate = message.getDate();

        var parsedJobs =
          fromHeader.indexOf('googlealerts-noreply@google.com') !== -1
            ? extractGoogleAlertsFromHtml(htmlBody, messageDate)
            : extractJobsFromHtml(htmlBody, messageDate);

        Logger.log(
          '[DeployMe] Thread #' +
            i +
            ' Msg #' +
            m +
            ' ("' +
            subject +
            '", htmlLen=' +
            htmlBody.length +
            ') -> extracted ' +
            parsedJobs.length +
            ' job(s).',
        );

        for (var j = 0; j < parsedJobs.length; j++) {
          var job = parsedJobs[j];
          if (job.url && !isPaywalledUrl(job.url) && !seenUrls[job.url]) {
            seenUrls[job.url] = true;
            threadJobs.push(job);
          }
        }
      } catch (msgErr) {
        Logger.log(
          '[DeployMe] WARN: Failed parsing message #' +
            m +
            ' in thread #' +
            i +
            ': ' +
            msgErr.toString(),
        );
      }
    }

    if (threadJobs.length === 0) {
      thread.addLabel(label);
      thread.markRead();
      threadsLabeled++;
      continue;
    }

    var allBatchesAccepted = sendThreadBatches(apiUrl, apiToken, threadJobs, startTime);
    if (allBatchesAccepted) {
      thread.addLabel(label);
      thread.markRead();
      threadsLabeled++;
      totalAccepted += threadJobs.length;
    } else {
      Logger.log(
        '[DeployMe] WARN: Thread #' + i + ' batch delivery incomplete; left unlabeled for retry.',
      );
    }
  }

  Logger.log(
    '[DeployMe] Run finished in ' +
      (Date.now() - startTime) +
      'ms. Accepted jobs: ' +
      totalAccepted +
      ', Threads labeled: ' +
      threadsLabeled +
      '/' +
      threads.length,
  );
}

/**
 * Pings /health on the backend origin to wake Render from cold start.
 */
function wakeBackendHealth(apiUrl) {
  var originMatch = /^(https?:\/\/[^/]+)/i.exec(apiUrl || '');
  if (!originMatch) return;
  var healthUrl = originMatch[1] + '/health';

  try {
    var response = UrlFetchApp.fetch(healthUrl, {
      method: 'get',
      muteHttpExceptions: true,
    });
    Logger.log('[DeployMe] /health warm-up status: ' + response.getResponseCode());
  } catch (err) {
    Logger.log('[DeployMe] WARN: /health warm-up ping failed (continuing): ' + err.toString());
  }
}

/**
 * Sends a thread's extracted jobs in incremental batches of CONFIG.BATCH_SIZE.
 */
function sendThreadBatches(apiUrl, apiToken, jobs, startTime) {
  for (var offset = 0; offset < jobs.length; offset += CONFIG.BATCH_SIZE) {
    if (Date.now() - startTime >= CONFIG.MAX_EXECUTION_MS) {
      Logger.log('[DeployMe] Time guard hit mid-thread before sending remaining batch.');
      return false;
    }
    var batch = jobs.slice(offset, offset + CONFIG.BATCH_SIZE);
    if (!sendJobsToBackend(apiUrl, apiToken, batch)) {
      return false;
    }
  }
  return true;
}

/**
 * Scans HTML linearly via indexOf for `<a>` tags whose href passes `urlMatcher`,
 * returning bounded inner HTML without catastrophic regex backtracking or tight length cutoffs.
 */
function findMatchingAnchors(html, urlMatcher) {
  var results = [];
  if (!html) return results;

  var lower = html.toLowerCase();
  var pos = 0;
  var scanned = 0;

  while (pos < html.length && scanned < CONFIG.MAX_ANCHORS_PER_EMAIL) {
    var tagStart = lower.indexOf('<a', pos);
    if (tagStart === -1) break;

    var nextChar = lower.charAt(tagStart + 2);
    if (
      nextChar &&
      nextChar !== ' ' &&
      nextChar !== '\t' &&
      nextChar !== '\n' &&
      nextChar !== '\r' &&
      nextChar !== '>'
    ) {
      pos = tagStart + 2;
      continue;
    }

    var tagEnd = html.indexOf('>', tagStart + 2);
    if (tagEnd === -1) break;
    scanned++;

    if (tagEnd - tagStart <= 8000) {
      var openTag = html.substring(tagStart, tagEnd + 1);
      var hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(openTag);
      var rawHref = hrefMatch ? hrefMatch[1] || hrefMatch[2] || '' : '';

      if (rawHref && urlMatcher(rawHref)) {
        var closeWindowEnd = Math.min(html.length, tagEnd + 1 + CONFIG.MAX_ANCHOR_TEXT_CHARS);
        var closeIdx = lower.indexOf('</a>', tagEnd + 1);
        var innerHtml =
          closeIdx !== -1 && closeIdx <= closeWindowEnd ? html.substring(tagEnd + 1, closeIdx) : '';
        results.push({
          href: rawHref,
          index: tagStart,
          innerHtml: innerHtml,
        });
      }
    }

    pos = tagEnd + 1;
  }

  return results;
}

/**
 * Extracts job items from LinkedIn Job Alert HTML email body using linear non-backtracking scanning.
 */
function extractJobsFromHtml(html, messageDate) {
  var jobs = [];
  if (!html) return jobs;

  var linkedinJobIdRegex =
    /^https?:\/\/[^\s"'<>]*(?:linkedin\.com\/(?:comm\/)?jobs\/view\/|currentJobId=)(\d+)/i;

  var anchors = findMatchingAnchors(html, function (href) {
    return linkedinJobIdRegex.test(href);
  });

  var jobMap = {};

  for (var i = 0; i < anchors.length; i++) {
    var anchor = anchors[i];
    var idMatch = linkedinJobIdRegex.exec(anchor.href);
    if (!idMatch) continue;

    var jobId = idMatch[1];
    var cleanUrl = 'https://www.linkedin.com/jobs/view/' + jobId;
    if (jobMap[cleanUrl]) {
      continue;
    }

    var title = cleanHtmlText(anchor.innerHtml);
    if (!title || title.length < 3 || isGenericText(title)) {
      continue;
    }

    var surroundingContext = extractSurroundingContext(html, anchor.index, 1200);
    var metadata = extractCompanyAndLocation(surroundingContext, title);

    jobMap[cleanUrl] = {
      title: title,
      company: metadata.company || 'Company',
      location: metadata.location || 'Remote',
      url: cleanUrl,
      description:
        title +
        (metadata.company ? ' at ' + metadata.company : '') +
        (metadata.location ? ' - ' + metadata.location : ''),
      publishedAt: messageDate ? messageDate.toISOString() : new Date().toISOString(),
    };
  }

  for (var key in jobMap) {
    if (Object.prototype.hasOwnProperty.call(jobMap, key)) {
      jobs.push(jobMap[key]);
    }
  }

  return jobs;
}

/**
 * Extracts Internship + Remote opportunities from Google Alerts HTML emails
 * using linear non-backtracking scanning and unwrapping Google redirect links.
 */
function extractGoogleAlertsFromHtml(html, messageDate) {
  var jobs = [];
  if (!html) return jobs;

  var googleAlertRegex = /^https?:\/\/(?:www\.)?google\.com\/url\?/i;
  var anchors = findMatchingAnchors(html, function (href) {
    return googleAlertRegex.test(href);
  });

  var seen = {};

  for (var i = 0; i < anchors.length; i++) {
    var anchor = anchors[i];
    var rawRedirect = anchor.href.replace(/&amp;/g, '&');
    var targetUrl = unwrapGoogleAlertUrl(rawRedirect);
    var title = cleanHtmlText(anchor.innerHtml);

    if (!targetUrl || !title || title.length < 4 || isGenericText(title)) {
      continue;
    }
    if (isPaywalledUrl(targetUrl) || seen[targetUrl]) {
      continue;
    }
    seen[targetUrl] = true;

    jobs.push({
      title: title,
      company: 'Google Alert Listing',
      location: /remote/i.test(title) ? 'Remote' : 'Unspecified',
      url: targetUrl,
      source: 'google_alerts',
      description: title + ' (Google Alerts Internship + Remote feed)',
      publishedAt: messageDate ? messageDate.toISOString() : new Date().toISOString(),
    });
  }

  return jobs;
}

function unwrapGoogleAlertUrl(redirectUrl) {
  var paramMatch = /[?&](?:url|q)=([^&]+)/i.exec(redirectUrl);
  if (!paramMatch) return '';
  try {
    var decoded = decodeURIComponent(paramMatch[1]);
    return /^https?:\/\//i.test(decoded) ? decoded : '';
  } catch (e) {
    return '';
  }
}

function isPaywalledUrl(url) {
  var lower = (url || '').toLowerCase();
  for (var i = 0; i < CONFIG.PAYWALLED_DOMAINS.length; i++) {
    if (lower.indexOf(CONFIG.PAYWALLED_DOMAINS[i]) !== -1) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts company and location from surrounding HTML text blocks.
 */
function extractCompanyAndLocation(contextHtml, title) {
  var plainText = cleanHtmlText(contextHtml);
  var lines = plainText
    .split('\n')
    .map(function (l) {
      return l.trim();
    })
    .filter(function (l) {
      return l.length > 0;
    });

  var company = '';
  var location = '';

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (line === title && i + 1 < lines.length) {
      company = cleanCompanyName(lines[i + 1]);
      if (i + 2 < lines.length && !isGenericText(lines[i + 2])) {
        location = lines[i + 2];
      }
      break;
    }
  }

  return {
    company: company || 'Company',
    location: location || 'Remote',
  };
}

/**
 * Strips `<tag>...</tag>` blocks linearly via indexOf (zero regex backtracking).
 */
function stripTagBlockLinear(html, tagName) {
  var output = html;
  var openNeedle = '<' + tagName;
  var closeNeedle = '</' + tagName + '>';
  var guard = 0;

  while (guard < 50) {
    guard++;
    var lower = output.toLowerCase();
    var startIdx = lower.indexOf(openNeedle);
    if (startIdx === -1) break;
    var endIdx = lower.indexOf(closeNeedle, startIdx);
    if (endIdx === -1) {
      output = output.substring(0, startIdx);
      break;
    }
    output = output.substring(0, startIdx) + ' ' + output.substring(endIdx + closeNeedle.length);
  }
  return output;
}

/**
 * Strips HTML tags, decodes common entities, and normalizes whitespaces.
 */
function cleanHtmlText(htmlSnippet) {
  if (!htmlSnippet) return '';
  var withoutBlocks = stripTagBlockLinear(stripTagBlockLinear(htmlSnippet, 'style'), 'script');
  return withoutBlocks
    .replace(/<[^>]{0,1000}>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Filters out generic navigation and button text.
 */
function isGenericText(text) {
  var lower = text.toLowerCase();
  var genericPhrases = [
    'see all jobs',
    'view job',
    'apply',
    'unsubscribe',
    'privacy policy',
    'help',
    'manage alerts',
    'view more',
    'see more',
    'linkedin',
    'learn more',
  ];
  for (var i = 0; i < genericPhrases.length; i++) {
    if (lower === genericPhrases[i] || lower.indexOf(genericPhrases[i]) !== -1) {
      return true;
    }
  }
  return false;
}

/**
 * Sanitizes company name from common email artifacts.
 */
function cleanCompanyName(text) {
  if (!text) return 'Company';
  var cleaned = text.replace(/^(at|by)\s+/i, '').trim();
  if (isGenericText(cleaned) || cleaned.length > 80) {
    return 'Company';
  }
  return cleaned;
}

/**
 * Takes a snippet of HTML surrounding the matched index.
 */
function extractSurroundingContext(html, index, length) {
  var start = Math.max(0, index - 200);
  var end = Math.min(html.length, index + length);
  return html.substring(start, end);
}

/**
 * Sends a batch of parsed jobs to the backend internal ingestion endpoint.
 */
function sendJobsToBackend(apiUrl, apiToken, jobs) {
  var payload = {
    jobs: jobs,
  };

  var options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + apiToken,
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  try {
    var response = UrlFetchApp.fetch(apiUrl, options);
    var statusCode = response.getResponseCode();
    var responseText = response.getContentText();

    Logger.log('[DeployMe] Backend Response Code: ' + statusCode + ' (batch=' + jobs.length + ')');
    Logger.log('[DeployMe] Backend Response Body: ' + responseText);

    if (statusCode >= 200 && statusCode < 300) {
      return true;
    }
    Logger.log('[DeployMe] ERROR: Backend returned error status ' + statusCode);
    return false;
  } catch (err) {
    Logger.log('[DeployMe] ERROR: Exception occurred during UrlFetchApp: ' + err.toString());
    return false;
  }
}

/**
 * Retrieves an existing Gmail label or creates it if it doesn't exist.
 */
function getOrCreateLabel(labelName) {
  var label = GmailApp.getUserLabelByName(labelName);
  if (!label) {
    label = GmailApp.createLabel(labelName);
    Logger.log('[DeployMe] Created new Gmail label: ' + labelName);
  }
  return label;
}

/**
 * Helper function to programmatically set up a daily trigger at 20:30 Asia/Gaza.
 */
function createDailyTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'ingestLinkedInAlerts') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  ScriptApp.newTrigger('ingestLinkedInAlerts')
    .timeBased()
    .atHour(20)
    .nearMinute(30)
    .everyDays(1)
    .inTimezone('Asia/Gaza')
    .create();

  Logger.log('[DeployMe] Daily trigger successfully created for 20:30 Asia/Gaza.');
}
