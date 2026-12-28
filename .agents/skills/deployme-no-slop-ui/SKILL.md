---
name: deployme-no-slop-ui
description: Design, build, and audit DeployMe web UI with zero AI slop, dual-tone branding, architectural tile background, 3px status-line job cards, bilingual RTL/LTR polish, English-only technical terms, zero emojis, and responsive accessibility.
---

# DeployMe Anti-Slop UI & UX Skill (v3 Final)

## 1. Brand & Visual System

- Always render the brand name with `Deploy` in cyan/blue (`var(--cyan)`) and `Me` in green (`var(--green)`), wrapped in `direction: ltr; unicode-bidi: isolate`.
- Apply this dual-tone brand styling consistently everywhere the brand appears (header logo, nav button labels including dynamic JS language swaps, `/about` heading and intro copy, and footer).
- Background layers (restraint-first, zero AI slop):
  - Subtle `96px × 96px` architectural tile lines (`rgba(56, 189, 248, 0.055)`) masked radially from the hero center.
  - Soft sapphire/cyan and faint green aura tied to the brand behind the hero only (`rgba(41, 182, 246, 0.12)` and `rgba(34, 197, 94, 0.06)`).
  - Ultra-fine `feTurbulence` film grain overlay (`opacity: 0.03`).
- Header uses a subtle dark translucent surface (`backdrop-filter: blur(10px)`). Keep job cards crisp, flat, and high-contrast without blur.
- Provide clean Light Mode overrides for all background layers and surfaces.

## 2. Hard Visual Bans

- NO Blueprint `+` corner crosshair ticks.
- NO neon glows, heavy gradients, gradient text, or floating blurred shells.
- NO transform/bounce/scale/spring hover animations. Use subtle border, background, or opacity transitions only.
- NO fake metric grids, eyebrow labels above headings, or vague SaaS filler copy.
- NO emojis anywhere in UI, navigation, buttons, chips, tags, or alerts. Use crisp Lucide-style SVG icons only.

## 3. Typography, Language & Copy Rules

- Keep ALL technical terms, skills, frameworks, specializations, chips, and platform names in **English only** (`Backend`, `Frontend`, `Full-Stack`, `Django`, `Android / Kotlin`, `Telegram`, `GitHub`). Never Arabize or transliterate them.
- Always append `"IBM Plex Sans Arabic"` as a fallback font on monospace classes so Arabic text never renders as tofu boxes (`□□□□`).
- Arabic prose: simple, natural, everyday Arabic with **no diacritics**.
- Use **"كل أنماط العمل"** instead of repeating remote/hybrid/onsite.
- Avoid stiff or noisy phrasing (`مسارات`, `بدل`, `دوشة`, `ضجيج`, `ضوضاء`).
- Hero H1 uses fluid sizing: `clamp(1.95rem, 3.6vw, 2.75rem)`, `line-height: 1.26`, `max-width: 760px`.
- Date filter labels in Arabic: `الكل (آخر 7 أيام)`, `آخر 3 أيام`, `آخر 24 ساعة`.

## 4. Job Card Polish (Scannable & Quiet)

- Use a smart `3px` start-side status line (`border-inline-start: 3px solid ...`) with a compact legend bar above the grid:
  - Green (`var(--green)`): fresh roles posted within the last 24h (with a small solid green dot next to the timestamp when unvisited).
  - Cyan (`var(--cyan)`): roles matching an active search/filter.
  - Muted slate (`rgba(148, 163, 184, 0.38)`): already visited roles (slightly lower opacity, restores to `1` on hover).
- Render a clean single metadata line separated by subtle dots (`Company · Spec · Level · Type`) and a second compact line for location and time.
- Render tech stack inline separated by cyan dots (`Node.js / TS · PostgreSQL · Redis`) above a hairline top border instead of crowded pill boxes.
- Keep hover feedback calm: border and `Quick view` / `معاينة سريعة ←` button brighten softly with zero scale/bounce.

## 5. UX, Filters, Pagination & Modals

- Scope the tech specialization dropdown with clean `<optgroup>` sections so labels never clip.
- Show an Active Filters bar with individual remove buttons when filters are applied.
- Hide stale result counts while Skeleton loading states are active.
- Drop noisy or empty tags (such as `"All"`).
- Pagination follows active direction:
  - Arabic (`dir="rtl"`): `السابق ← 1 ← ... ← 42 ← التالي`, counter `صفحة 1 من 42`.
  - English (`dir="ltr"`): `Previous → 1 → ... → 42 → Next`, counter `Page 1 of 42`.
- Quick Preview Modal:
  - Close immediately on `Escape`.
  - Never auto-focus destructive actions (such as `إبلاغ عن رابط معطل`).
  - Include an explicit `aria-label` on every icon-only button (such as `×`).
  - Mark the job card as visited immediately when opened and refresh the card state when closed.

## 6. `/about` Page Layout

- Hide the live ticker on `/about`.
- Center content with `max-width: 760px`.
- Calm first-person intro, 3 concise one-line value cards, and a `2×2` contact grid on tablet/desktop (1 column on mobile) with Lucide SVGs.

## 7. Review & Sign-Off Protocol

- Always work on a new feature branch (never commit directly to `main`).
- Run `npm run dev` and audit across `390px` (phone), `768px` (iPad/tablet), `1024px` (laptop), and `1280px+` (desktop).
- End every UI review with a verdict table using `PASS`, `REVISE`, or `ESCALATE` covering: Visual Cleanliness, Dual-Tone Branding, Bilingual RTL/LTR, Typography/Contrast, Job Card Readability, Interaction/A11y, and Responsiveness.
