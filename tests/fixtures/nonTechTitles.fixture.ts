import { Specialization } from '@prisma/client';

export interface AuditedNonTechTitleCase {
  title: string;
  company?: string;
  previousWrongSpecialization: Specialization;
  category:
    | 'public_relations'
    | 'field_technician'
    | 'non_software_lab'
    | 'clinical'
    | 'presentation_design'
    | 'mechanical'
    | 'chemical'
    | 'civil'
    | 'trust_and_safety'
    | 'presales_solutions'
    | 'data_entry'
    | 'employer_only_fragment';
}

/**
 * 27 audited non-software titles that previously slipped past the deterministic classifier
 * (or fell into the FULLSTACK catch-all). All must be rejected with isExcluded = true.
 */
export const AUDITED_NON_TECH_TITLES: readonly AuditedNonTechTitleCase[] = [
  {
    title: 'Sr. Intel Public Relations Specialist',
    company: 'CrowdStrike',
    previousWrongSpecialization: Specialization.AI_ENGINEER,
    category: 'public_relations',
  },
  {
    title: 'Field Journeyman Site Acceptance Technician',
    company: 'Crusoe',
    previousWrongSpecialization: Specialization.AI_ENGINEER,
    category: 'field_technician',
  },
  {
    title: 'Group Leader - Micro and Nano Technology Section',
    company: 'Lawrence Livermore National Laboratory',
    previousWrongSpecialization: Specialization.SECURITY,
    category: 'non_software_lab',
  },
  {
    title: 'AI Clinical Application Specialist',
    company: 'DeepHealth',
    previousWrongSpecialization: Specialization.AI_ENGINEER,
    category: 'clinical',
  },
  {
    title: 'Presentation Designer (Google Slides)',
    company: 'Mindrift',
    previousWrongSpecialization: Specialization.UIUX,
    category: 'presentation_design',
  },
  {
    title: 'Senior Mechanical Design Engineer - Liquid Cooling Systems',
    company: 'Armada',
    previousWrongSpecialization: Specialization.AI_ENGINEER,
    category: 'mechanical',
  },
  {
    title: 'Senior Mechanical Test Engineer',
    company: 'ICEYE',
    previousWrongSpecialization: Specialization.QA,
    category: 'mechanical',
  },
  {
    title: 'Chemical QA Documentation Specialist',
    company: 'ELVAN',
    previousWrongSpecialization: Specialization.QA,
    category: 'chemical',
  },
  {
    title: 'Solutions Engineer',
    company: 'Acme Cloud',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Senior Solutions Engineer',
    company: 'Datadog',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Field Solutions Engineer',
    company: 'Cloudflare',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Pre-Sales Solutions Engineer',
    company: 'Snowflake',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Enterprise Solutions Engineer',
    company: 'Confluent',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Customer Engineer',
    company: 'Google',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Senior Customer Engineer',
    company: 'Grafana Labs',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Cloud Customer Engineer',
    company: 'Mirantis',
    previousWrongSpecialization: Specialization.DEVOPS,
    category: 'presales_solutions',
  },
  {
    title: 'Value Engineer',
    company: 'Celonis',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Senior Value Engineer',
    company: 'UiPath',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'presales_solutions',
  },
  {
    title: 'Agile Defense',
    company: 'Agile Defense',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'employer_only_fragment',
  },
  {
    title: 'GRAIL',
    company: 'GRAIL',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'employer_only_fragment',
  },
  {
    title: 'Egen',
    company: 'Egen',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'employer_only_fragment',
  },
  {
    title: 'Loft Orbital Solutions',
    company: 'Loft Orbital Solutions',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'employer_only_fragment',
  },
  {
    title: 'Senior Civil Structural Engineer',
    company: 'AECOM',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'civil',
  },
  {
    title: 'Trust & Safety Policy Specialist',
    company: 'Discord',
    previousWrongSpecialization: Specialization.SECURITY,
    category: 'trust_and_safety',
  },
  {
    title: 'Trust and Safety Content Moderator',
    company: 'Telus Digital',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'trust_and_safety',
  },
  {
    title: 'Remote Data Entry Specialist',
    company: 'Direct Employer',
    previousWrongSpecialization: Specialization.DATA,
    category: 'data_entry',
  },
  {
    title: 'Mechanical HVAC Field Service Engineer',
    company: 'Trane',
    previousWrongSpecialization: Specialization.FULLSTACK,
    category: 'field_technician',
  },
];

