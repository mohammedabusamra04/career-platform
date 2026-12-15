import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SCRIPT_PATH = path.resolve(process.cwd(), 'docs/scripts/linkedinGmailIngestor.gs');

function loadAppsScriptSandbox(overrides: Record<string, unknown> = {}) {
  const source = fs.readFileSync(SCRIPT_PATH, 'utf-8');
  const context: Record<string, unknown> = {
    Logger: { log: vi.fn() },
    Date,
    Object,
    Array,
    Math,
    JSON,
    encodeURIComponent,
    decodeURIComponent,
    ...overrides,
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context as Record<string, any>;
}

describe('TASK-63: LinkedIn & Google Alerts Apps Script Hardening', () => {
  it('avoids unbounded [\\s\\S]*? regex patterns and enforces MAX_EXECUTION_MS = 240000', () => {
    const source = fs.readFileSync(SCRIPT_PATH, 'utf-8');
    expect(source).not.toContain('[\\s\\S]*?');
    expect(source).toContain('MAX_EXECUTION_MS: 240000');
    expect(source).toContain('BATCH_SIZE: 25');
  });

  it('pings /health first, sends incremental <=25 job batches, and labels threads immediately on 202', () => {
    const linksHtml = Array.from({ length: 30 }, (_, idx) => {
      const id = 1000000 + idx;
      return `<a href="https://www.linkedin.com/jobs/view/${id}?trk=alert">Senior Engineer ${id}</a>`;
    }).join('\n');

    const thread1 = {
      getMessages: () => [
        {
          getFrom: () => 'jobalerts-noreply@linkedin.com',
          getBody: () => linksHtml,
          getDate: () => new Date('2026-12-15T10:00:00Z'),
        },
      ],
      addLabel: vi.fn(),
      markRead: vi.fn(),
    };

    const thread2 = {
      getMessages: () => [
        {
          getFrom: () => 'googlealerts-noreply@google.com',
          getBody: () =>
            '<a href="https://www.google.com/url?url=https%3A%2F%2Fboards.greenhouse.io%2Facme%2Fjobs%2F1">Remote Backend Intern</a>',
          getDate: () => new Date('2026-12-15T10:00:00Z'),
        },
      ],
      addLabel: vi.fn(),
      markRead: vi.fn(),
    };

    const fetchCalls: Array<{ url: string; method: string; batchSize?: number }> = [];
    const sandbox = loadAppsScriptSandbox({
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (key: string) =>
            key === 'API_URL'
              ? 'https://career-platform.onrender.com/api/internal/jobs/ingest'
              : 'secret-token',
        }),
      },
      GmailApp: {
        search: () => [thread1, thread2],
        getUserLabelByName: () => ({ name: 'Processed-DeployMe' }),
        createLabel: vi.fn(),
      },
      UrlFetchApp: {
        fetch: vi.fn((url: string, options: { method?: string; payload?: string }) => {
          const parsed = options?.payload ? JSON.parse(options.payload) : null;
          fetchCalls.push({
            url,
            method: (options?.method || 'get').toLowerCase(),
            batchSize: parsed?.jobs?.length,
          });
          return {
            getResponseCode: () => (url.endsWith('/health') ? 200 : 202),
            getContentText: () => '{"status":true,"code":202}',
          };
        }),
      },
    });

    sandbox.ingestLinkedInAlerts();

    expect(fetchCalls[0]).toEqual({
      url: 'https://career-platform.onrender.com/health',
      method: 'get',
      batchSize: undefined,
    });
    expect(fetchCalls.slice(1).map((c) => c.batchSize)).toEqual([25, 5, 1]);
    expect(thread1.addLabel).toHaveBeenCalledTimes(1);
    expect(thread1.markRead).toHaveBeenCalledTimes(1);
    expect(thread2.addLabel).toHaveBeenCalledTimes(1);
    expect(thread2.markRead).toHaveBeenCalledTimes(1);
  });

  it('stops cleanly at MAX_EXECUTION_MS without processing remaining threads and survives malformed messages', () => {
    let nowCallCount = 0;
    const fakeDate = class extends Date {
      static now() {
        nowCallCount++;
        return nowCallCount === 1 ? 0 : 250000;
      }
    };

    const unreachedThread = {
      getMessages: vi.fn(),
      addLabel: vi.fn(),
      markRead: vi.fn(),
    };

    const sandbox = loadAppsScriptSandbox({
      Date: fakeDate,
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (key: string) =>
            key === 'API_URL'
              ? 'https://career-platform.onrender.com/api/internal/jobs/ingest'
              : 'secret-token',
        }),
      },
      GmailApp: {
        search: () => [unreachedThread],
        getUserLabelByName: () => ({ name: 'Processed-DeployMe' }),
        createLabel: vi.fn(),
      },
      UrlFetchApp: {
        fetch: vi.fn(() => ({
          getResponseCode: () => 200,
          getContentText: () => 'ok',
        })),
      },
    });

    sandbox.ingestLinkedInAlerts();
    expect(unreachedThread.getMessages).not.toHaveBeenCalled();

    // Verify bounded HTML extraction safely handles unclosed/oversized anchor tags
    const malformedHtml = `<a href="https://www.linkedin.com/jobs/view/999888">Broken Anchor ${'x'.repeat(5000)}`;
    expect(sandbox.extractJobsFromHtml(malformedHtml, new Date())).toEqual([]);

    // Verify long LinkedIn tracking URLs (> 700 chars), long inline style attributes (> 700 chars),
    // and nested HTML inside <a>...</a> (> 700 chars) are extracted cleanly
    const longTracking = 'trackingId=' + 'A'.repeat(800);
    const longStyle = 'color:#0a66c2;' + 'margin:0;'.repeat(90);
    const longNestedHtml =
      '<span style="' + 'font-weight:bold;'.repeat(50) + '">Staff Backend Engineer</span>';
    const realisticLinkedInHtml = `<a style="${longStyle}" href="https://www.linkedin.com/comm/jobs/view/4499887766/?${longTracking}">${longNestedHtml}</a>`;
    const extracted = sandbox.extractJobsFromHtml(realisticLinkedInHtml, new Date());
    expect(extracted).toHaveLength(1);
    expect(extracted[0]).toMatchObject({
      title: 'Staff Backend Engineer',
      url: 'https://www.linkedin.com/jobs/view/4499887766',
    });
  });
});
