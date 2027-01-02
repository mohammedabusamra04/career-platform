import { Specialization } from '../../../../shared/types/domain.types.js';
import type { IClassificationStage, StageContext, StageResult } from '../classificationTypes.js';
import { SPECIALIZATION_TAXONOMY_RULES } from '../specializationTaxonomy.js';
import { hasAiTitleToken } from './titleRoleLockStage.js';

const COMPANY_SECTION_HEADING_RE =
  /^\s*(?:about\s+us|about\s+the\s+company|about\s+(?!the\s+role\b|this\s+role\b|role\b|the\s+position\b|the\s+job\b)[a-z0-9][a-z0-9 .&-]{1,40}|who\s+we\s+are|company\s+description|our\s+company|من\s+نحن|عن\s+الشركة)\s*[:\-–—]/im;
const ROLE_SECTION_HEADING_RE =
  /(?:^|\n|\.\s+)(?:about\s+the\s+role|the\s+role|responsibilities|what\s+you(?:'ll|’ll|\s+will)\s+do|what\s+we(?:'re|\s+are)\s+looking\s+for|requirements|your\s+impact|المهام|المسؤوليات)\s*[:\-–—]/i;

const AI_PHRASE_IN_SENTENCE_RE =
  /\b(?:ai|artificial\s+intelligence|machine\s+learning|ml|deep\s+learning|nlp|llm|llms|computer\s+vision|generative\s+ai|rag|langchain|pytorch|tensorflow|scikit-learn|huggingface|transformers|prompt\s+engineering?)\b|(?:ذكاء\s+اصطناعي|تعلم\s+الآلة|تعلم\s+عميق)/i;
const AI_RESPONSIBILITY_VERB_RE =
  /\b(?:build(?:ing|s)?|built|train(?:ing|s)?|trained|deploy(?:ing|s)?|deployed|fine[- ]?tun(?:e|ing|ed|es)|evaluat(?:e|ing|ed|es)|ship(?:ping|s|ped)?|implement(?:ing|s|ed)?)\b|(?:بناء|تدريب|نشر|تطوير|تقييم|تطبيق)/i;

const AI_ANTI_SIGNALS: readonly string[] =
  SPECIALIZATION_TAXONOMY_RULES.find((rule) => rule.spec === Specialization.AI_ENGINEER)
    ?.antiSignals ?? [];

const EXPLICIT_FULLSTACK_TOKEN_RE =
  /\b(?:fullstack|full-stack|full\s+stack|mern|mean(?:\s+stack)?)\b|(?:فول\s+ستاك|مطور\s+شامل)/i;
const EXCLUSIVE_FRONTEND_SIGNAL_RE =
  /\b(?:frontend|front-end|front\s+end|react|vue|angular|svelte|next\.js|nuxt|html|css|tailwind|lovable|ui\s+developer|web\s+designer)\b|(?:واجهات\s+أمامية|فرونت\s*اند|رياكت)/i;
const UNHEADED_COMPANY_BLURB_RE =
  /\b(?:is\s+an?\s+[^.]{1,100}\b(?:company|startup|platform|leader|consultancy)|we\s+are\s+an?\s+|our\s+company|founded\s+in|headquartered\s+in|about\s+us|who\s+we\s+are)\b|(?:شركة\s+(?:رائدة|تقنية|متخصصة))/i;

const DESCRIPTION_THRESHOLD = 16;
const COMPANY_SECTION_WEIGHT = 0.25;
const UNHEADED_SPLIT_CHARS = 300;

export interface SplitDescriptionSections {
  roleText: string;
  companyText: string;
}

/**
 * Splits a description into role responsibilities vs company blurb sections.
 * Returns companyText = '' when no recognizable company section or blurb prefix exists.
 */
export function splitRoleAndCompanySections(description: string): SplitDescriptionSections {
  if (!description) {
    return { roleText: '', companyText: '' };
  }

  const companyMatch = COMPANY_SECTION_HEADING_RE.exec(description);
  const roleMatch = ROLE_SECTION_HEADING_RE.exec(description);

  if (companyMatch && roleMatch) {
    if (companyMatch.index < roleMatch.index) {
      return {
        companyText: description.slice(0, roleMatch.index),
        roleText: description.slice(roleMatch.index),
      };
    }
    return {
      roleText: description.slice(0, companyMatch.index),
      companyText: description.slice(companyMatch.index),
    };
  }

  if (companyMatch) {
    return {
      roleText: description.slice(0, companyMatch.index),
      companyText: description.slice(companyMatch.index),
    };
  }

  if (roleMatch && roleMatch.index > 0) {
    return {
      companyText: description.slice(0, roleMatch.index),
      roleText: description.slice(roleMatch.index),
    };
  }

  if (description.length > UNHEADED_SPLIT_CHARS) {
    const prefix = description.slice(0, UNHEADED_SPLIT_CHARS + 40);
    if (UNHEADED_COMPANY_BLURB_RE.test(prefix)) {
      const sentenceBoundary = description.lastIndexOf('.', UNHEADED_SPLIT_CHARS + 40);
      const newlineBoundary = description.lastIndexOf('\n', UNHEADED_SPLIT_CHARS + 40);
      const boundary = Math.max(sentenceBoundary, newlineBoundary);
      const splitIndex = boundary >= 150 ? boundary + 1 : UNHEADED_SPLIT_CHARS;
      return {
        companyText: description.slice(0, splitIndex),
        roleText: description.slice(splitIndex),
      };
    }
  }

  return { roleText: description, companyText: '' };
}

function sentenceContainsAiAntiSignal(sentence: string): boolean {
  const lower = sentence.toLowerCase();
  return AI_ANTI_SIGNALS.some((phrase) => lower.includes(phrase));
}

function isAiAllowedByTitleVeto(title: string, description: string): boolean {
  if (hasAiTitleToken(title)) {
    return true;
  }
  if (!description.trim()) {
    return false;
  }

  const { roleText } = splitRoleAndCompanySections(description);
  if (!roleText.trim()) {
    return false;
  }

  const sentences = roleText.split(/(?<=[.!?؟\n])\s+|\n+/);
  return sentences.some((sentence) => {
    const clean = sentence.trim();
    if (!clean || sentenceContainsAiAntiSignal(clean)) {
      return false;
    }
    return AI_PHRASE_IN_SENTENCE_RE.test(clean) && AI_RESPONSIBILITY_VERB_RE.test(clean);
  });
}

export class ContextualDescriptionStage implements IClassificationStage {
  public readonly name = 'CONTEXTUAL_DESCRIPTION';

  public execute(context: StageContext): StageResult | null {
    const description = context.description || '';
    const skillsText = (context.skills || []).join(' ');

    if (!description && !skillsText) {
      return null;
    }

    const scores = this.scoreDescription(description, skillsText);
    if (scores.size === 0) {
      return null;
    }

    const rawSorted = Array.from(scores.entries()).sort((a, b) => b[1] - a[1]);
    if (rawSorted[0][1] < DESCRIPTION_THRESHOLD) {
      return null;
    }

    const { roleText } = splitRoleAndCompanySections(description);
    const hasExplicitFullstack = EXPLICIT_FULLSTACK_TOKEN_RE.test(
      `${context.title} ${roleText} ${skillsText}`,
    );
    const frontendScore = scores.get(Specialization.FRONTEND) ?? 0;
    const backendScore = scores.get(Specialization.BACKEND) ?? 0;
    const frontendRule = SPECIALIZATION_TAXONOMY_RULES.find(
      (r) => r.spec === Specialization.FRONTEND,
    );
    const backendRule = SPECIALIZATION_TAXONOMY_RULES.find(
      (r) => r.spec === Specialization.BACKEND,
    );
    const hasFrontendInRole =
      EXCLUSIVE_FRONTEND_SIGNAL_RE.test(roleText) &&
      Boolean(
        frontendRule &&
        (frontendRule.titleRegex.test(roleText) || frontendRule.skillsRegex?.test(roleText)),
      );
    const hasBackendInRole = Boolean(
      backendRule &&
      (backendRule.titleRegex.test(roleText) || backendRule.skillsRegex?.test(roleText)),
    );
    const hasDualFrontendBackend =
      hasFrontendInRole &&
      hasBackendInRole &&
      frontendScore >= DESCRIPTION_THRESHOLD &&
      backendScore >= DESCRIPTION_THRESHOLD;

    let sortedSpecs = rawSorted;

    if (
      scores.has(Specialization.AI_ENGINEER) &&
      !isAiAllowedByTitleVeto(context.title, description)
    ) {
      sortedSpecs = sortedSpecs.filter(([spec]) => spec !== Specialization.AI_ENGINEER);
    }

    if (!hasExplicitFullstack && !hasDualFrontendBackend) {
      sortedSpecs = sortedSpecs.filter(([spec]) => spec !== Specialization.FULLSTACK);
    }

    if (sortedSpecs.length === 0 || sortedSpecs[0][1] < DESCRIPTION_THRESHOLD) {
      return null;
    }

    let primarySpecialization = sortedSpecs[0][0];
    let secondarySpecialization: Specialization | null = null;

    if (
      hasDualFrontendBackend &&
      (primarySpecialization === Specialization.FRONTEND ||
        primarySpecialization === Specialization.BACKEND)
    ) {
      primarySpecialization = Specialization.FULLSTACK;
    }

    if (sortedSpecs.length > 1) {
      const second = sortedSpecs[1];
      if (second[1] >= DESCRIPTION_THRESHOLD) {
        const nonBackendPrimaries: Specialization[] = [
          Specialization.DATA,
          Specialization.AI_ENGINEER,
          Specialization.QA,
          Specialization.DEVOPS,
          Specialization.SECURITY,
          Specialization.UIUX,
        ];
        if (primarySpecialization === Specialization.FULLSTACK) {
          const distinct = sortedSpecs
            .slice(1)
            .find(
              ([spec, score]) =>
                spec !== Specialization.FRONTEND &&
                spec !== Specialization.BACKEND &&
                spec !== Specialization.FULLSTACK &&
                score >= DESCRIPTION_THRESHOLD,
            );
          secondarySpecialization = distinct ? distinct[0] : null;
        } else if (
          nonBackendPrimaries.includes(primarySpecialization) &&
          second[0] === Specialization.BACKEND
        ) {
          const distinct = sortedSpecs
            .slice(1)
            .find(
              ([spec, score]) =>
                spec !== Specialization.BACKEND &&
                spec !== primarySpecialization &&
                score >= DESCRIPTION_THRESHOLD,
            );
          secondarySpecialization = distinct ? distinct[0] : null;
        } else if (second[0] !== primarySpecialization) {
          secondarySpecialization = second[0];
        }
      }
    }

    return {
      handled: true,
      primarySpecialization,
      secondarySpecialization,
      confidence: 0.75,
      classificationMethod: 'RULE_DESCRIPTION',
      isExcluded: false,
    };
  }

  /**
   * Scores job description (role block 1.0x, company block 0.25x) and skills against specialization rules.
   */
  public scoreDescription(
    description: string,
    skillsText: string = '',
  ): Map<Specialization, number> {
    const scores = new Map<Specialization, number>();
    const { roleText, companyText } = splitRoleAndCompanySections(description);

    const scoreTextSegment = (
      segment: string,
      rule: (typeof SPECIALIZATION_TAXONOMY_RULES)[number],
    ): number => {
      if (!segment) return 0;
      const bounded = segment.slice(0, 1500);
      let segmentScore = 0;
      if (rule.skillsRegex) {
        const descSkillMatches = (bounded.match(new RegExp(rule.skillsRegex.source, 'gi')) || [])
          .length;
        segmentScore += descSkillMatches * rule.weight;
      }
      const descTitleMatches = (bounded.match(new RegExp(rule.titleRegex.source, 'gi')) || [])
        .length;
      segmentScore += descTitleMatches * rule.weight;
      return segmentScore;
    };

    for (const rule of SPECIALIZATION_TAXONOMY_RULES) {
      let score = 0;
      if (rule.skillsRegex && skillsText) {
        const skillMatches = (skillsText.match(new RegExp(rule.skillsRegex.source, 'gi')) || [])
          .length;
        score += skillMatches * rule.weight * 3;
      }

      score += scoreTextSegment(roleText, rule);
      if (companyText) {
        score += scoreTextSegment(companyText, rule) * COMPANY_SECTION_WEIGHT;
      }

      if (score > 0) {
        scores.set(rule.spec, score);
      }
    }

    return scores;
  }
}

export const contextualDescriptionStage = new ContextualDescriptionStage();
