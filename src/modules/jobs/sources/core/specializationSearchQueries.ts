import { Specialization } from '../../../../shared/types/domain.types.js';
import type { JobSearchQuery } from '../../job.types.js';

export interface SpecializationSearchQuery {
  readonly specialization: Specialization;
  readonly jobTitle: string;
  readonly arabicJobTitle: string;
}

/**
 * Search query seeds covering all 10 approved technical specializations
 * so background collection avoids missing non-"Developer" stacks (e.g. UI/UX, Data, QA, Security, AI).
 */
export const SPECIALIZATION_SEARCH_QUERIES: readonly SpecializationSearchQuery[] = [
  {
    specialization: Specialization.BACKEND,
    jobTitle: 'Backend Developer',
    arabicJobTitle: 'مطور باك اند',
  },
  {
    specialization: Specialization.FRONTEND,
    jobTitle: 'Frontend Developer',
    arabicJobTitle: 'مطور واجهات امامية',
  },
  {
    specialization: Specialization.FULLSTACK,
    jobTitle: 'Full Stack Developer',
    arabicJobTitle: 'مطور ويب متكامل',
  },
  {
    specialization: Specialization.MOBILE,
    jobTitle: 'Mobile Developer',
    arabicJobTitle: 'مطور تطبيقات جوال',
  },
  {
    specialization: Specialization.DEVOPS,
    jobTitle: 'DevOps Engineer',
    arabicJobTitle: 'مهندس DevOps',
  },
  {
    specialization: Specialization.UIUX,
    jobTitle: 'UI UX Designer',
    arabicJobTitle: 'مصمم UI UX',
  },
  {
    specialization: Specialization.DATA,
    jobTitle: 'Data Engineer',
    arabicJobTitle: 'مهندس بيانات',
  },
  {
    specialization: Specialization.QA,
    jobTitle: 'QA Engineer',
    arabicJobTitle: 'مهندس جودة برمجيات QA',
  },
  {
    specialization: Specialization.SECURITY,
    jobTitle: 'Cybersecurity Engineer',
    arabicJobTitle: 'أمن سيبراني',
  },
  {
    specialization: Specialization.AI_ENGINEER,
    jobTitle: 'AI Machine Learning Engineer',
    arabicJobTitle: 'مهندس ذكاء اصطناعي',
  },
];

/**
 * Returns `[baseQuery]` when an explicit jobTitle query is provided, or expands
 * into 10 queries covering every specialization for background pool collection.
 */
export function buildSpecializationQueries(
  baseQuery?: JobSearchQuery,
  useArabic = false,
): JobSearchQuery[] {
  if (baseQuery?.jobTitle && baseQuery.jobTitle.trim().length > 0) {
    return [baseQuery];
  }

  return SPECIALIZATION_SEARCH_QUERIES.map((entry) => ({
    ...baseQuery,
    jobTitle: useArabic ? entry.arabicJobTitle : entry.jobTitle,
  }));
}
