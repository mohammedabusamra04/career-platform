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

export interface Task79LiveAuditCase {
  id: string;
  source: string;
  title: string;
  company: string;
  expectedClass: string;
}

/**
 * 23 live non-software rows from the 1 Jan 2027 feed audit + extended exclusion checks (TASK-79.1).
 */
export const TASK79_1_LIVE_NON_SOFTWARE_CASES: readonly Task79LiveAuditCase[] = [
  {
    id: 'live-01',
    source: 'bayt',
    title: 'Health Safety Environment Engineer',
    company: 'UCC Holding',
    expectedClass: 'hse_safety',
  },
  {
    id: 'live-02',
    source: 'bayt',
    title: 'Resident Engineer',
    company: 'AtkinsRéalis',
    expectedClass: 'civil_structural_mechanical_electrical',
  },
  {
    id: 'live-03',
    source: 'wuzzuf',
    title: 'Engineering Section Head over civil works',
    company: 'Wuzzuf Employer',
    expectedClass: 'civil_structural_mechanical_electrical',
  },
  {
    id: 'live-04',
    source: 'bayt',
    title: 'IT Helpdesk Specialist',
    company: 'Syarah',
    expectedClass: 'helpdesk_desktop_sysadmin',
  },
  {
    id: 'live-05',
    source: 'remote_first_jobs',
    title: 'Global B2B Insurance Partner',
    company: 'SafetyWing',
    expectedClass: 'commercial',
  },
  {
    id: 'live-06',
    source: 'four_day_week',
    title: 'Client Partner',
    company: '4 Day Week Employer',
    expectedClass: 'commercial',
  },
  {
    id: 'live-07',
    source: 'four_day_week',
    title: 'Senior Game Scout',
    company: '4 Day Week Employer',
    expectedClass: 'games_publishing',
  },
  {
    id: 'live-08',
    source: 'four_day_week',
    title: 'Producer – Indie PC & Console',
    company: '4 Day Week Employer',
    expectedClass: 'games_publishing',
  },
  {
    id: 'live-09',
    source: 'four_day_week',
    title: 'Senior ERPNext Functional Consultant',
    company: '4 Day Week Employer',
    expectedClass: 'functional_consulting',
  },
  {
    id: 'live-10',
    source: 'four_day_week',
    title: 'Senior SEO Specialist',
    company: '4 Day Week Employer',
    expectedClass: 'marketing',
  },
  {
    id: 'live-11',
    source: 'wuzzuf',
    title: 'Quality Assurance Specialist, pharma SOPs',
    company: 'Revitalife Compounding',
    expectedClass: 'non_software_qa',
  },
  {
    id: 'live-12',
    source: 'forasna',
    title: 'Security & Loss Prevention Supervisor',
    company: 'lo.labeauty',
    expectedClass: 'physical_security',
  },
  {
    id: 'live-13',
    source: 'remotely_scaled',
    title: 'Detective & Police Officers – Freelance AI Trainer',
    company: 'Invisible Technologies',
    expectedClass: 'data_annotation_ai_training',
  },
  {
    id: 'live-14',
    source: 'remotely_scaled',
    title: 'Domain Researcher, Finance M&A',
    company: 'micro1',
    expectedClass: 'non_engineering_research',
  },
  {
    id: 'live-15',
    source: 'ashby',
    title: 'Knowledge Enablement Lead',
    company: 'Xe',
    expectedClass: 'enablement_training_leads',
  },
  {
    id: 'live-16',
    source: 'ashby',
    title: 'Lead – Embedded software engineer',
    company: 'Harmattan AI',
    expectedClass: 'hardware_design',
  },
  {
    id: 'live-17',
    source: 'open_train_ai',
    title: 'PCB Design Engineer',
    company: 'OpenTrain AI',
    expectedClass: 'hardware_design',
  },
  {
    id: 'live-18',
    source: 'lever',
    title: 'IT & Security Support Analyst',
    company: 'OpenZeppelin',
    expectedClass: 'helpdesk_desktop_sysadmin',
  },
  {
    id: 'live-19',
    source: 'ashby',
    title: 'Support Engineer EMEA',
    company: 'Supabase',
    expectedClass: 'vendor_support',
  },
  {
    id: 'live-20',
    source: 'ashby',
    title: 'Support Engineer EMEA (Cloud Support)',
    company: 'Supabase',
    expectedClass: 'vendor_support',
  },
  {
    id: 'live-21',
    source: 'ashby',
    title: 'Support Engineer EMEA (Enterprise)',
    company: 'Supabase',
    expectedClass: 'vendor_support',
  },
  {
    id: 'live-22',
    source: 'ashby',
    title: 'Success Engineer',
    company: 'Metabase',
    expectedClass: 'vendor_support',
  },
  {
    id: 'live-23',
    source: 'mostaql',
    title: 'tester-supply gig, buying 12 device testers',
    company: 'freelance',
    expectedClass: 'non_software_qa',
  },
];
