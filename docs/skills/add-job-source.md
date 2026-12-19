---
name: add-job-source
description: Mandatory engineering checklist and architecture standard for adding, auditing, or fixing any job source in DeployMe (career-platform). Enforces native site filtering, all-path parity, closed-listing guards, work type, experience level, employment arrangement extraction, and negative regression tests.
---

# DeployMe Job Source Engineering Skill (`add-job-source`)

Follow every rule in this document whenever adding a new `*.source.ts` or updating an existing job source under `src/modules/jobs/sources/`.

---

## 1. Native Site Filtering First (Before Any Scraping)

Before writing a single parser line, inspect the target site's native structure and **filter at the source**:

1. **Public JSON API / GraphQL:** Use native query parameters (`category`, `industry`, `department`, `tags`, `remote`, `career_level`, `job_types`) so non-tech listings are excluded before download.
   - Examples: `jobicy` (`&industry=dev`), `remotive` (`&category=software-dev`), `wuzzuf` (`filters[career_level]`, `filters[job_types]`), `workable` (`department`).
2. **Category-Scoped URLs or RSS Feeds:** Target the site's dedicated software/engineering category URL instead of the site-wide homepage.
   - Examples: `mostaql` (`category=development` / `ai-machine-learning` / `design`), `baeed` (`categories/remote-programming-jobs`), `weworkremotely` (`categories/remote-programming-jobs.rss`), `dailyRemote` (`remote-software-development-jobs`).
3. **ATS Boards (Greenhouse, Lever, Ashby, Workable, Teamtailor):** Always read and filter on the board's native `department` / `team` / `categories` fields rather than relying solely on the title.
4. **Defense-in-Depth Safety Net:** Even when native filters exist, always run `regionalJobSupport.ts` guards (`isInvalidScrapedTitle`, `isClosedOrExpiredListing`, `isAllowedTechCategory`) as the final safety net.

---

## 2. All-Path Parity (Zero Bypass Rule)

If a source supports multiple extraction paths (e.g., `API` + `RSS fallback`, or `JSON-LD` + `Cheerio HTML fallback`):

- Extract a **shared post-processing / validation helper** inside the source file and pass **every** path's candidates through the exact same gates:
  1. `isPaywalledOrMiddlemanUrl(applyUrl)`
  2. `isInvalidScrapedTitle(title)`
  3. `isClosedOrExpiredListing(rawStatusTextOrTitle)`
  4. `isAllowedTechCategory([...nativeCategoriesOrDepartments, title])`
  5. Geo-eligibility check (`isGeoEligibleLocation` / timezone check for international boards)
  6. `matchesSearchQuery(searchable, query)`
- **Never** return `jsonLd.items` or `rssItems` early without running the same category, title, and closed-status guards used on the primary path.

---

## 3. Closed / Expired Listings & Freshness

- **Inspect status badges and text:** Check status selectors (e.g., `.status`, `.badge`, `.label`, `.project__status`) and raw card/JSON-LD text for closed indicators:
  - English: `Closed`, `Filled`, `Expired`, `No longer accepting`, `Position filled`, `Archived`
  - Arabic: `مغلق`, `مكتمل`, `قيد التنفيذ`, `ملغي`, `منتهي`
- **Never disable age limits:** Do **not** pass `maxAgeMs: Number.MAX_SAFE_INTEGER` to `extractJsonLdJobPostings`. Use the standard freshness window (or the source's explicit `validThrough` / `datePosted` check via `isListingOlderThan`).
- **Clean title isolation:** Extract the title from its dedicated heading element (`h2`, `h3`, `.job-title`) — never call `.text()` on a broad wrapper `<a>` tag that concatenates location, salary, or `Closed <date>` into the job title.

---

## 4. Strict 10-Specialization Tech Scoping

DeployMe strictly targets **10 technical specializations**:
`BACKEND`, `FRONTEND`, `FULLSTACK`, `MOBILE`, `DEVOPS`, `UIUX`, `DATA`, `QA`, `SECURITY`, `AI_ENGINEER`.

- **Exclude non-tech roles even at tech companies:** `Accountant`, `Finance`, `Financial Reporting`, `DPO`, `Legal`, `Compliance`, `HR`, `Recruiter`, `Sales`, `Marketing`, `Procurement`, `Logistics`, `Customer Support`, `Product Manager`, `Project Manager`, `CEO`, `COO`, `CFO`, `Operations`, `Business Development`, `Executive Assistant`.
- **Never** treat bare `product` as a tech keyword (it leaks `Product Manager` / `Sr. Product Manager`).
- Support both **English and Arabic** technical terms (`مطور`, `مبرمج`, `مهندس برمجيات`, `تطوير تطبيقات`, `ذكاء اصطناعي`, `أمن سيبراني`, `اختبار جودة`, `تصميم واجهات`, `بيانات`, `سحابة`).

---

## 5. Mandatory Metadata: Work Type, Experience Level & Work Arrangement

Every source **must** preserve and accurately map these three core dimensions instead of dropping them or hardcoding inaccurate defaults:

### A. Work Type & Geo-Eligibility (`workType` / `location`)

- Explicitly detect **`REMOTE`**, **`HYBRID`**, or **`ONSITE`** from structured fields (`employmentType`, `jobLocationType: "TELECOMMUTE"`, `remote: true`, `workplaceType`) or location badges/text (`Remote`, `Work from anywhere`, `عن بُعد`, `هجين`, `حضوري`).
- **Palestine & MENA Geo-Eligibility:** On international boards, reject country-locked roles (`US Only`, `EU Residents Only`, `UK Only`) using `isGeoEligibleLocation(..., { allowPalestine: true, allowMena: true, allowEmea: true })` or timezone restrictions (`UTC+0` to `UTC+4`).
- Never hardcode `'Remote (MENA)'` if the scraped card explicitly states an on-site city (`Makkah, Saudi Arabia`, `Riyadh - Onsite`) without remote confirmation.

### B. Experience Level (`experienceLevel`)

- Map native seniority fields or title/badge signals into DeployMe's `ExperienceLevel` enum:
  - `INTERN`: `Intern`, `Internship`, `Student`, `Trainee`, `Graduate`, `تدريب`, `متدرب`
  - `JUNIOR`: `Junior`, `Entry`, `Associate`, `0-2 years`, `مبتدئ`, `حديث تخرج`
  - `MID`: `Mid`, `Mid-Level`, `Intermediate`, `2-5 years`, `متوسط`
  - `SENIOR`: `Senior`, `Sr.`, `Staff`, `Principal`, `5+ years`, `خبير`, `أول`
  - `LEAD`: `Lead`, `Tech Lead`, `Engineering Manager`, `Architect`, `Head of Engineering`, `قائد تقني`
- If the site provides a native level field (e.g., Wuzzuf `career_level`, Himalayas `seniority`, Workable `experience`), map it directly before falling back to title/description inference.

### C. Work / Employment Arrangement (`employmentType` / `jobType`)

- Preserve the native engagement type whenever exposed by the site (`FULL_TIME`, `PART_TIME`, `CONTRACT`, `FREELANCE`, `INTERNSHIP`, `دوام كامل`, `دوام جزئي`, `عقد`, `مستقل`) so downstream matching and digest cards reflect the real contract structure.

---

## 6. Reliability & HTTP Hygiene

- Inherit from `BaseJobSource` (`defaultTimeoutMs = 20s`, standard `User-Agent`, `Accept`, `Accept-Language`).
- Respect bounded concurrency (`JobSourceCoordinator` worker pool) and never trigger unbounded parallel pagination inside a single source.
- Cap results at `DEFAULT_MAX_JOBS_PER_SOURCE` and sort remote/fresh listings first.

---

## 7. Mandatory Unit Tests (`tests/sources/**/*.source.test.ts`)

Every new or modified source **must** include unit tests covering all 6 cases:

1. **Valid English tech job** (maps title, company, URL, `workType`, `experienceLevel`, and employment arrangement accurately).
2. **Valid Arabic tech job** (for MENA/bilingual sources — confirms Arabic tech keywords pass).
3. **Non-tech role rejection** (e.g., `Senior Accountant`, `Product Manager`, `CEO`, `HR Specialist`) on **both** primary (`API`/`JSON-LD`) and fallback (`HTML`/`RSS`) paths.
4. **Closed / expired job rejection** (e.g., `Closed Nov 12, 2026`, `مغلق`, or expired `validThrough`).
5. **Broken CTA / scraped button title rejection** (e.g., `Apply on siteApply`, `View Job`).
6. **Geo / Work-Type guard** (rejects `US Only` / paywalled middleman URLs; preserves `REMOTE` vs `ONSITE` and `INTERN`/`JUNIOR`/`SENIOR` accurately).

Before opening a PR, run:

```bash
npm run format:check
npm test
```
