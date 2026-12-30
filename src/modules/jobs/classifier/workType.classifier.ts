import { WorkType } from '../../../shared/types/domain.types.js';

/**
 * Contract & Employment Type Heuristic Engine (TASK-32.2 / Issue #98, extended in TASK-74.3 / Issue #316).
 *
 * Order of Precedence (highest confidence first):
 * 1. Structured source field (`job.workType` / board metadata).
 * 2. Title-level explicit work-type tokens (English & Arabic).
 * 3. Description work-type evidence (extended scan window, ignoring negated contractor disclaimers and "smart contract").
 * 4. Contradiction detection: conflicting signals in the same tier degrade safely to UNKNOWN.
 * 5. Conservative default: absent evidence returns WorkType.UNKNOWN.
 */
export class WorkTypeClassifier {
  private static readonly MAX_DESCRIPTION_CHARS = 6000;

  private static readonly NEGATED_CONTRACTOR_CLAUSE_RE =
    /\b(?:no|not|without)\s+(?:corp[- ]to[- ]corp|c2c|contractors?|freelancers?|agencies|b2b)\b/gi;

  // Contract & Freelance keywords (avoids matching "smart contract")
  private static readonly CONTRACT_REGEX =
    /(?<!smart\s+)\b(?:contract|freelance|freelancer|contractor|consultant|temporary|temp|fixed[- ]term|project[- ]based|b2b|corp[- ]to[- ]corp|c2c|1099)\b|(?:\b\d+\s*(?:months?|wks?|weeks?|yrs?|years?)\s+contract\b)|(?:عقد(?:\s+عمل)?|عمل\s+حر|مستقل|فريلانس(?:ر)?|عقد\s+محدد\s+المدة|مشروع\s+مؤقت|تعاقد)/i;

  // Part-Time keywords
  private static readonly PART_TIME_REGEX =
    /\b(?:part[- ]time|parttime|(?:10|15|20|25|30)\s*(?:-\s*(?:20|25|30))?\s*(?:hours?|hrs?)\s*(?:per|a|\/)\s*week)\b|(?:دوام\s+جزئي|عمل\s+جزئي|نصف\s+دوام)/i;

  // Internship & Trainee keywords (title allows bare "intern", description uses role-scoped cues)
  private static readonly INTERNSHIP_TITLE_REGEX =
    /\b(?:intern|internship|trainee|apprentice|co[- ]?op|student\s+worker|working\s+student)\b|(?:تدريب|متدرب|تدريب\s+تعاوني|تدريب\s+عملي|تدريب\s+صيفي|تدريب\s+ميداني)/i;

  private static readonly INTERNSHIP_DESC_REGEX =
    /\b(?:internship(?:\s+program)?|summer\s+intern(?:ship)?|co[- ]?op\s+(?:program|position)|apprenticeship|trainee\s+(?:program|role)|student\s+worker|working\s+student|this\s+is\s+(?:an?\s+)?intern(?:ship)?)\b|(?:تدريب(?:\s+(?:تعاوني|عملي|صيفي|ميداني))?|متدرب|فرصة\s+تدريب)/i;

  // Full-Time keywords and structured ATS benefit/schedule evidence
  private static readonly FULL_TIME_REGEX =
    /\b(?:full[- ]time|fulltime|permanent|direct[- ]hire|salaried(?:\s+(?:position|role))?|40\s*(?:hours?|hrs?)\s*(?:per|a|\/)\s*week|employment\s+type[:\s]+full|comprehensive\s+benefits(?:\s+package)?|full\s+benefits\s+package|401\s*\(?k\)?|medical,?\s+dental,?\s*(?:and\s+)?vision|paid\s+parental\s+leave)\b|(?:دوام\s+كامل|عمل\s+كامل|وظيفة\s+دائمة|تفرغ\s+تام|بدوام\s+كامل)/i;

  /**
   * Classifies the work/employment type for a given job.
   */
  public classify(job: {
    title?: string | null;
    description?: string | null;
    workType?: string | WorkType | null;
  }): WorkType {
    // 1. Structured source field mapping
    if (job.workType) {
      const structured = this.normalizeStructuredWorkType(job.workType);
      if (structured !== WorkType.UNKNOWN) {
        return structured;
      }
    }

    const title = (job.title || '').trim();
    const rawDesc = (job.description || '').slice(0, WorkTypeClassifier.MAX_DESCRIPTION_CHARS);
    const descSample = rawDesc.replace(WorkTypeClassifier.NEGATED_CONTRACTOR_CLAUSE_RE, ' ');

    // 2. Title-Level Explicit Token Matching (Highest Textual Confidence)
    const hasContractTitle = WorkTypeClassifier.CONTRACT_REGEX.test(title);
    const hasPartTimeTitle = WorkTypeClassifier.PART_TIME_REGEX.test(title);
    const hasInternshipTitle = WorkTypeClassifier.INTERNSHIP_TITLE_REGEX.test(title);
    const hasFullTimeTitle = WorkTypeClassifier.FULL_TIME_REGEX.test(title);

    const titleMatchCount =
      Number(hasContractTitle) +
      Number(hasPartTimeTitle) +
      Number(hasInternshipTitle) +
      Number(hasFullTimeTitle);

    // Contradiction in title itself (e.g. "Full-time / Part-time Engineer")
    if (titleMatchCount > 1) {
      return WorkType.UNKNOWN;
    }

    if (hasContractTitle) return WorkType.CONTRACT;
    if (hasPartTimeTitle) return WorkType.PART_TIME;
    if (hasInternshipTitle) return WorkType.INTERNSHIP;
    if (hasFullTimeTitle) return WorkType.FULL_TIME;

    // 3. Description Keyword & ATS Evidence Heuristics
    const hasContractDesc = WorkTypeClassifier.CONTRACT_REGEX.test(descSample);
    const hasPartTimeDesc = WorkTypeClassifier.PART_TIME_REGEX.test(descSample);
    const hasInternshipDesc = WorkTypeClassifier.INTERNSHIP_DESC_REGEX.test(descSample);
    const hasFullTimeDesc = WorkTypeClassifier.FULL_TIME_REGEX.test(descSample);

    const descMatchCount =
      Number(hasContractDesc) +
      Number(hasPartTimeDesc) +
      Number(hasInternshipDesc) +
      Number(hasFullTimeDesc);

    // If only one distinct work type is indicated in the description, accept it
    if (descMatchCount === 1) {
      if (hasContractDesc) return WorkType.CONTRACT;
      if (hasPartTimeDesc) return WorkType.PART_TIME;
      if (hasInternshipDesc) return WorkType.INTERNSHIP;
      if (hasFullTimeDesc) return WorkType.FULL_TIME;
    }

    // 4. Default conservative fallback: Do not invent certainty
    return WorkType.UNKNOWN;
  }

  /**
   * Normalizes structured work types from varying job board sources.
   */
  private normalizeStructuredWorkType(raw: string | WorkType): WorkType {
    const str = String(raw).trim().toUpperCase().replace(/[\s-]/g, '_');

    switch (str) {
      case 'FULL_TIME':
      case 'FULLTIME':
      case 'FULL_TIME_POSITION':
      case 'REGULAR_FULL_TIME':
      case 'FULL':
      case 'FT':
      case 'PERMANENT':
      case 'REGULAR':
      case 'DIRECT_HIRE':
      case 'EMPLOYEE':
      case 'SALARIED':
        return WorkType.FULL_TIME;

      case 'PART_TIME':
      case 'PARTTIME':
      case 'PART_TIME_POSITION':
      case 'PART':
      case 'PT':
        return WorkType.PART_TIME;

      case 'CONTRACT':
      case 'CONTRACTOR':
      case 'FREELANCE':
      case 'FREELANCER':
      case 'TEMPORARY':
      case 'TEMP':
      case 'FIXED_TERM':
      case 'PROJECT_BASED':
      case 'B2B':
      case 'CORP_TO_CORP':
      case 'C2C':
      case '1099':
        return WorkType.CONTRACT;

      case 'INTERNSHIP':
      case 'INTERNSHIP_PROGRAM':
      case 'SUMMER_INTERN':
      case 'INTERN':
      case 'TRAINEE':
      case 'COOP':
      case 'CO_OP':
      case 'APPRENTICE':
      case 'WORKING_STUDENT':
        return WorkType.INTERNSHIP;

      default:
        return WorkType.UNKNOWN;
    }
  }
}

export const workTypeClassifier = new WorkTypeClassifier();
