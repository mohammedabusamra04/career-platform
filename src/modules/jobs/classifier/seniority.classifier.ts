import { ExperienceLevel } from '../../../shared/types/domain.types.js';

export interface YearsOfExperienceEvidence {
  level: ExperienceLevel;
  minYears: number;
  maxYears: number;
}

const UNDER_TWO_YEARS_RE =
  /(?:\b(?:less\s+than|under|up\s+to)\s*(?:1|2)\s*(?:years?|yrs?)\b)|(?:\b(?:no|0)\s*(?:years?|yrs?)\s+(?:of\s+)?experience\b)|(?:أقل\s+من\s+سنتين|بدون\s+خبرة)/i;

const ARABIC_TWO_YEARS_RE =
  /(?:(?:لا\s+تقل\s+عن|أكثر\s+من|خبرة(?:\s+عملية)?(?:\s+لمدة)?|لمدة)\s+سنتين|سنتين\s+(?:من\s+)?الخبرة)/i;

const YEARS_OF_EXPERIENCE_RE =
  /(?:(?:at\s+least|minimum|min\.?|requires?|required|خبرة(?:\s+عملية)?(?:\s+لا\s+تقل\s+عن)?|لا\s+تقل\s+عن|أكثر\s+من)\s+)?(\+)?(\d+)\s*(?:-\s*(\d+))?\s*(\+)?\s*(?:years?|yrs?|سنوات|سنة|عاماً|عاما|أعوام)/gi;

/**
 * Shared pure evidence extractor for years-of-experience requirements across title and description.
 * Reused by both SeniorityClassifier and HardFilterEngine to avoid duplicating regex logic.
 */
export function extractYearsOfExperienceEvidence(text: string): YearsOfExperienceEvidence | null {
  if (!text || !text.trim()) {
    return null;
  }

  let hasUnderTwoYears = false;
  if (UNDER_TWO_YEARS_RE.test(text)) {
    hasUnderTwoYears = true;
  }

  const regex = new RegExp(YEARS_OF_EXPERIENCE_RE.source, 'gi');
  let match: RegExpExecArray | null;
  let detectedLevel: ExperienceLevel | null = null;
  let hasLevelConflict = false;
  let maxMinYears = -1;
  let maxMaxYears = -1;

  while ((match = regex.exec(text)) !== null) {
    const min = parseInt(match[2], 10);
    if (Number.isNaN(min) || min > 20) {
      continue;
    }

    const max = match[3] ? parseInt(match[3], 10) : min;
    const hasPlus =
      Boolean(match[1]) ||
      Boolean(match[4]) ||
      /at\s+least|minimum|min\.?|\+|أكثر|لا\s+تقل/i.test(match[0]);

    let level: ExperienceLevel;
    if (min >= 5 || (min >= 4 && hasPlus)) {
      level = ExperienceLevel.SENIOR;
    } else if (min >= 2 || (max >= 3 && max <= 5)) {
      level = ExperienceLevel.MID;
    } else if (max <= 2) {
      level = ExperienceLevel.JUNIOR;
    } else {
      level = ExperienceLevel.UNKNOWN;
    }

    if (min > maxMinYears) {
      maxMinYears = min;
    }
    if (max > maxMaxYears) {
      maxMaxYears = max;
    }

    if (level !== ExperienceLevel.UNKNOWN) {
      if (detectedLevel && detectedLevel !== level) {
        hasLevelConflict = true;
      } else {
        detectedLevel = level;
      }
    }
  }

  if (maxMinYears < 0 && ARABIC_TWO_YEARS_RE.test(text)) {
    return {
      level: ExperienceLevel.MID,
      minYears: 2,
      maxYears: 2,
    };
  }

  if (maxMinYears < 0) {
    return hasUnderTwoYears ? { level: ExperienceLevel.JUNIOR, minYears: 0, maxYears: 1 } : null;
  }

  if (hasUnderTwoYears && maxMinYears === 2) {
    return { level: ExperienceLevel.JUNIOR, minYears: 0, maxYears: maxMaxYears };
  }

  return {
    level: hasLevelConflict ? ExperienceLevel.UNKNOWN : (detectedLevel ?? ExperienceLevel.UNKNOWN),
    minYears: maxMinYears,
    maxYears: maxMaxYears,
  };
}

/**
 * Seniority Heuristic Engine (TASK-32.1 / Issue #97, hardened in TASK-74.3 / Issue #316).
 *
 * Order of Precedence (highest confidence first):
 * 1. Explicit title seniority & internship/new-grad tokens (English & Arabic). Contradictions -> UNKNOWN.
 * 2. Numerical years-of-experience evidence across title + description (0-20 yrs window).
 * 3. Structured source field (`job.experienceLevel`).
 * 4. Role-scoped description evidence (ignores incidental mentions such as "engineering manager" or "senior engineers").
 * 5. Conservative default: absent or conflicting evidence returns ExperienceLevel.UNKNOWN.
 */
export class SeniorityClassifier {
  private static readonly MAX_DESCRIPTION_CHARS = 6000;

  // Title leadership / senior tokens
  private static readonly SENIOR_TITLE_REGEX =
    /\b(?:senior|sr\.?|lead|staff|principal|architect|head of|director|vp|chief|expert|distinguished|manager|management|supervisor)\b|(?:\b(?:tech|team)\s+lead\b)|(?:خبير|أول|سينيور|قائد\s+فريق|رئيس\s+(?:قسم|فريق)?|معماري|مهندس\s+رئيسي|مدير|إدارة)/i;

  // Intern / Student / Trainee keywords (separated from Junior in TASK-61)
  private static readonly INTERN_TITLE_REGEX =
    /\b(?:intern|internship|trainee|apprentice|co[- ]?op|summer\s+training)\b|(?:تدريب\s+صيفي|تدريب\s+ميداني|تدريب\s+تعاوني|تدريب\s+عملي|متدرب|تدريب)/i;

  // Junior / Entry-level / New Grad keywords
  private static readonly JUNIOR_TITLE_REGEX =
    /\b(?:junior|jr\.?|entry[- ]level|associate|new\s+grad(?:uate)?|fresh\s+grad(?:uate)?|recent\s+grad(?:uate)?|early[- ]career|beginner)\b|(?:مبتدئ|جونيور|حديث\s+التخرج|مساعد)/i;

  // Mid-level keywords
  private static readonly MID_TITLE_REGEX =
    /\b(?:mid[- ]level|intermediate|medior|middle|midweight)\b|(?:متوسط\s+الخبرة|متوسط)/i;

  // Role-scoped description patterns (prevent incidental "engineering manager" / "senior engineers" from forcing SENIOR)
  private static readonly SENIOR_DESC_EVIDENCE_REGEX =
    /\b(?:seeking\s+(?:a\s+)?senior|hiring\s+(?:a\s+)?senior|senior[- ]level\s+(?:engineer|developer|role|position|candidate)|staff[- ]level|principal[- ]level|this\s+is\s+(?:a\s+)?senior)\b|(?:مستوى\s+(?:سينيور|أول)|خبرة\s+متقدمة)/i;

  private static readonly INTERN_DESC_EVIDENCE_REGEX =
    /\b(?:internship(?:\s+program)?|summer\s+intern(?:ship)?|co[- ]?op\s+(?:program|position|student)|apprenticeship|trainee\s+(?:program|role)|looking\s+for\s+(?:an?\s+)?intern|enrolled\s+in\s+(?:a\s+)?(?:bachelor|master|computer\s+science|university)\s+program)\b|(?:برنامج\s+(?:تدريب|تدريبي)|تدريب\s+صيفي|تدريب\s+تعاوني|تدريب\s+عملي|فرصة\s+تدريب|للمتدربين)/i;

  private static readonly JUNIOR_DESC_EVIDENCE_REGEX =
    /\b(?:new\s+grad(?:uate)?|recent\s+(?:college\s+|university\s+)?grad(?:uate)?|fresh\s+grad(?:uate)?|entry[- ]level(?:\s+(?:role|position|engineer|developer))?|early[- ]career|junior[- ]level)\b|(?:حديث\s+التخرج|حديثي\s+التخرج|مستوى\s+مبتدئ)/i;

  private static readonly MID_DESC_EVIDENCE_REGEX =
    /\b(?:mid[- ]level|intermediate[- ]level|midweight)\b|(?:خبرة\s+متوسطة|متوسط\s+الخبرة)/i;

  /**
   * Classifies the seniority level for a given job.
   */
  public classify(job: {
    title?: string | null;
    description?: string | null;
    experienceLevel?: string | ExperienceLevel | null;
  }): ExperienceLevel {
    const title = (job.title || '').trim();
    const descSample = (job.description || '').slice(0, SeniorityClassifier.MAX_DESCRIPTION_CHARS);

    // 1. Title Seniority Token Matching (Highest Confidence - overrides conflicting source hints)
    const hasSeniorTitle = SeniorityClassifier.SENIOR_TITLE_REGEX.test(title);
    const hasInternTitle = SeniorityClassifier.INTERN_TITLE_REGEX.test(title);
    const hasJuniorTitle = SeniorityClassifier.JUNIOR_TITLE_REGEX.test(title);
    const hasMidTitle = SeniorityClassifier.MID_TITLE_REGEX.test(title);

    // Contradiction in title itself (e.g., "Junior / Senior Engineer" or "Senior Intern")
    // Note: Entry-level / Junior + Intern (e.g. "Entry-Level Software Intern") resolves cleanly to INTERN.
    if (hasInternTitle) {
      if (hasSeniorTitle || hasMidTitle) {
        return ExperienceLevel.UNKNOWN;
      }
      return ExperienceLevel.INTERN;
    }

    const titleMatchCount = Number(hasSeniorTitle) + Number(hasJuniorTitle) + Number(hasMidTitle);
    if (titleMatchCount > 1) {
      return ExperienceLevel.UNKNOWN;
    }

    if (hasSeniorTitle) return ExperienceLevel.SENIOR;
    if (hasJuniorTitle) return ExperienceLevel.JUNIOR;
    if (hasMidTitle) return ExperienceLevel.MID;

    // 2. Years of Experience Numerical Analysis (Title + Description)
    const yearsEvidence = extractYearsOfExperienceEvidence(`${title} ${descSample}`);
    if (yearsEvidence && yearsEvidence.level !== ExperienceLevel.UNKNOWN) {
      return yearsEvidence.level;
    }

    // 3. Structured source field mapping (when title & years do not specify seniority)
    if (job.experienceLevel) {
      const structured = this.normalizeStructuredLevel(job.experienceLevel);
      if (structured !== ExperienceLevel.UNKNOWN) {
        return structured;
      }
    }

    // 4. Role-scoped Description Evidence Heuristics
    const hasSeniorDesc = SeniorityClassifier.SENIOR_DESC_EVIDENCE_REGEX.test(descSample);
    const hasInternDesc = SeniorityClassifier.INTERN_DESC_EVIDENCE_REGEX.test(descSample);
    const hasJuniorDesc = SeniorityClassifier.JUNIOR_DESC_EVIDENCE_REGEX.test(descSample);
    const hasMidDesc = SeniorityClassifier.MID_DESC_EVIDENCE_REGEX.test(descSample);

    if (hasInternDesc && !hasSeniorDesc && !hasMidDesc && !hasJuniorDesc) {
      return ExperienceLevel.INTERN;
    }

    const descMatchCount =
      Number(hasSeniorDesc) + Number(hasInternDesc) + Number(hasJuniorDesc) + Number(hasMidDesc);
    if (descMatchCount === 1) {
      if (hasSeniorDesc) return ExperienceLevel.SENIOR;
      if (hasInternDesc) return ExperienceLevel.INTERN;
      if (hasJuniorDesc) return ExperienceLevel.JUNIOR;
      if (hasMidDesc) return ExperienceLevel.MID;
    }

    // 5. Default conservative fallback: Do not invent certainty
    return ExperienceLevel.UNKNOWN;
  }

  /**
   * Normalizes structured levels from varying job board sources.
   */
  private normalizeStructuredLevel(raw: string | ExperienceLevel): ExperienceLevel {
    const str = String(raw).trim().toUpperCase().replace(/[\s-]/g, '_');

    switch (str) {
      case 'SENIOR':
      case 'SR':
      case 'LEAD':
      case 'PRINCIPAL':
      case 'STAFF':
      case 'EXPERT':
      case 'EXECUTIVE':
      case 'DIRECTOR':
        return ExperienceLevel.SENIOR;

      case 'MID':
      case 'MID_LEVEL':
      case 'MIDDLE':
      case 'INTERMEDIATE':
      case 'MEDIOR':
        return ExperienceLevel.MID;

      case 'INTERN':
      case 'INTERNSHIP':
      case 'TRAINEE':
      case 'APPRENTICE':
      case 'COOP':
      case 'CO_OP':
        return ExperienceLevel.INTERN;

      case 'JUNIOR':
      case 'JR':
      case 'ENTRY':
      case 'ENTRY_LEVEL':
      case 'ASSOCIATE':
      case 'GRADUATE':
      case 'FRESH_GRADUATE':
      case 'NEW_GRAD':
      case 'NEW_GRADUATE':
      case 'EARLY_CAREER':
        return ExperienceLevel.JUNIOR;

      default:
        return ExperienceLevel.UNKNOWN;
    }
  }
}

export const seniorityClassifier = new SeniorityClassifier();
