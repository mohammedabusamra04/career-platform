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

function extractRoleTextForAiVeto(description: string): string {
  const roleHeadingMatch = ROLE_SECTION_HEADING_RE.exec(description);
  const companyHeadingMatch = COMPANY_SECTION_HEADING_RE.exec(description);

  if (roleHeadingMatch && companyHeadingMatch) {
    if (companyHeadingMatch.index < roleHeadingMatch.index) {
      return description.slice(roleHeadingMatch.index);
    }
    return description.slice(0, companyHeadingMatch.index);
  }

  if (companyHeadingMatch) {
    return description.slice(0, companyHeadingMatch.index);
  }

  return description;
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

  const roleText = extractRoleTextForAiVeto(description);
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
    if (rawSorted[0][1] < 16) {
      return null;
    }

    let sortedSpecs = rawSorted;
    let aiVetoFired = false;

    if (
      scores.has(Specialization.AI_ENGINEER) &&
      !isAiAllowedByTitleVeto(context.title, description)
    ) {
      aiVetoFired = true;
      sortedSpecs = rawSorted.filter(([spec]) => spec !== Specialization.AI_ENGINEER);
      if (sortedSpecs.length === 0) {
        return null;
      }
    }

    const minThreshold = aiVetoFired && sortedSpecs[0][1] < 16 ? 1 : 16;
    if (sortedSpecs[0][1] < minThreshold) {
      return null;
    }

    const primarySpecialization = sortedSpecs[0][0];
    let secondarySpecialization: Specialization | null = null;

    if (sortedSpecs.length > 1) {
      const second = sortedSpecs[1];
      if (second[1] >= 16) {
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
                spec !== Specialization.FRONTEND && spec !== Specialization.BACKEND && score >= 16,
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
                spec !== Specialization.BACKEND && spec !== primarySpecialization && score >= 16,
            );
          secondarySpecialization = distinct ? distinct[0] : null;
        } else {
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
   * Scores job description and skills against specialization rules.
   */
  public scoreDescription(
    description: string,
    skillsText: string = '',
  ): Map<Specialization, number> {
    const scores = new Map<Specialization, number>();

    for (const rule of SPECIALIZATION_TAXONOMY_RULES) {
      let score = 0;
      if (rule.skillsRegex) {
        // Explicit skills array carries 3x priority over incidental description keywords
        const skillMatches = skillsText
          ? (skillsText.match(new RegExp(rule.skillsRegex.source, 'gi')) || []).length
          : 0;
        score += skillMatches * rule.weight * 3;

        // Description skill occurrences
        const descSkillMatches = (
          description.slice(0, 1500).match(new RegExp(rule.skillsRegex.source, 'gi')) || []
        ).length;
        score += descSkillMatches * rule.weight;
      }

      // Title / role matches in description
      const descTitleMatches = (
        description.slice(0, 1500).match(new RegExp(rule.titleRegex.source, 'gi')) || []
      ).length;
      score += descTitleMatches * rule.weight;

      if (score > 0) {
        scores.set(rule.spec, score);
      }
    }

    return scores;
  }
}

export const contextualDescriptionStage = new ContextualDescriptionStage();
