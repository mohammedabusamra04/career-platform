import { ExperienceLevel, WorkType } from '@prisma/client';

export interface LabelledSeniorityWorkTypeCase {
  id: string;
  title: string;
  description: string;
  sourceExperienceLevel?: string;
  sourceWorkType?: string;
  expectedExperienceLevel: ExperienceLevel;
  expectedWorkType: WorkType;
}

const PADDING_TECH_BODY =
  'You will design scalable APIs, write automated tests, review pull requests, participate in architecture discussions, monitor production telemetry, collaborate closely with engineering manager leadership and senior engineers across squads, and iterate with product partners on reliability improvements. '.repeat(
    5,
  );

/**
 * Labelled realistic dataset (25 postings across English, Arabic, ATS footers > 1000 chars,
 * and structured source hints) representing typical board traffic.
 */
export const LABELLED_SENIORITY_WORKTYPE_FIXTURE: readonly LabelledSeniorityWorkTypeCase[] = [
  {
    id: 'sw-01',
    title: 'Software Engineering Intern',
    description: 'Paid 12-week summer internship for students studying Computer Science.',
    expectedExperienceLevel: ExperienceLevel.INTERN,
    expectedWorkType: WorkType.INTERNSHIP,
  },
  {
    id: 'sw-02',
    title: 'متدرب تطوير برمجيات',
    description: 'فرصة تدريب عملي بدوام جزئي للطلبة في قسم هندسة البرمجيات.',
    expectedExperienceLevel: ExperienceLevel.INTERN,
    expectedWorkType: WorkType.PART_TIME,
  },
  {
    id: 'sw-03',
    title: 'New Grad Software Engineer',
    description: 'Full-time permanent role designed for recent university graduates.',
    expectedExperienceLevel: ExperienceLevel.JUNIOR,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-04',
    title: 'Backend Software Engineer',
    description:
      'Open to early career and new grad candidates (< 2 years experience). Comprehensive benefits and 401k package.',
    expectedExperienceLevel: ExperienceLevel.JUNIOR,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-05',
    title: 'مطور تطبيقات ويب',
    description: 'مطلوب مطور حديث التخرج للعمل بدوام كامل في فريق المنتج.',
    expectedExperienceLevel: ExperienceLevel.JUNIOR,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-06',
    title: 'Full Stack Engineer',
    description: `${PADDING_TECH_BODY} Qualifications: 3+ years of experience building web applications. Employment Type: Full-Time salaried role with medical, dental, and vision insurance.`,
    expectedExperienceLevel: ExperienceLevel.MID,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-07',
    title: 'Frontend Engineer',
    description: `${PADDING_TECH_BODY} Requirements: minimum 2 years of experience in React. Full-time direct-hire position. No contractors or C2C.`,
    expectedExperienceLevel: ExperienceLevel.MID,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-08',
    title: 'مطور برمجيات باك اند',
    description: 'يشترط خبرة لا تقل عن 3 سنوات في Node.js. وظيفة دائمة دوام كامل.',
    expectedExperienceLevel: ExperienceLevel.MID,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-09',
    title: 'Data Engineer',
    description:
      'Build warehouse ETL pipelines with 2-4 years of SQL/dbt experience. 6 months contract (B2B contractor).',
    expectedExperienceLevel: ExperienceLevel.MID,
    expectedWorkType: WorkType.CONTRACT,
  },
  {
    id: 'sw-10',
    title: 'Senior Backend Engineer',
    description: `${PADDING_TECH_BODY} Compensation includes paid parental leave, 401(k), and full benefits package.`,
    expectedExperienceLevel: ExperienceLevel.SENIOR,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-11',
    title: 'Platform Software Engineer',
    description:
      'Looking for an engineer with 5 years of experience in Kubernetes and Terraform. Salaried full-time role.',
    expectedExperienceLevel: ExperienceLevel.SENIOR,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-12',
    title: 'مهندس أمن سيبراني',
    description: 'مطلوب خبرة لا تقل عن 6 سنوات في أمن الشبكات. العمل بنظام عقد محدد المدة.',
    expectedExperienceLevel: ExperienceLevel.SENIOR,
    expectedWorkType: WorkType.CONTRACT,
  },
  {
    id: 'sw-13',
    title: 'React Native Developer',
    description:
      'Ship mobile features for iOS and Android apps. Schedule: 20 hours per week part-time.',
    sourceExperienceLevel: 'MID',
    expectedExperienceLevel: ExperienceLevel.MID,
    expectedWorkType: WorkType.PART_TIME,
  },
  {
    id: 'sw-14',
    title: 'Cloud Infrastructure Engineer',
    description: 'Automate AWS deployments with Terraform and Go microservices.',
    sourceWorkType: 'FT',
    expectedExperienceLevel: ExperienceLevel.UNKNOWN,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-15',
    title: 'Software Developer',
    description:
      'Write clean Python APIs while collaborating with the engineering manager and senior staff engineers on roadmap goals. 40 hours per week permanent role.',
    expectedExperienceLevel: ExperienceLevel.UNKNOWN,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-16',
    title: 'API Integration Developer',
    description:
      'Implement REST webhooks with partner teams and mentor engineering interns during sprint reviews.',
    sourceWorkType: 'FULL_TIME',
    expectedExperienceLevel: ExperienceLevel.UNKNOWN,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-17',
    title: 'Blockchain Protocol Engineer',
    description:
      'Audit smart contract execution paths in Rust while collaborating with staff engineers. Full-time permanent role.',
    expectedExperienceLevel: ExperienceLevel.UNKNOWN,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-18',
    title: 'QA Automation Engineer',
    description:
      'Own Playwright test suites alongside product managers and engineering leads. Regular 40 hrs/week position.',
    sourceExperienceLevel: 'MID_LEVEL',
    expectedExperienceLevel: ExperienceLevel.MID,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-19',
    title: 'Freelance Laravel Developer',
    description: 'Build SaaS billing workflows with multi-tenant PostgreSQL schemas.',
    expectedExperienceLevel: ExperienceLevel.UNKNOWN,
    expectedWorkType: WorkType.CONTRACT,
  },
  {
    id: 'sw-20',
    title: 'Mobile Engineering Trainee',
    description: 'Hands-on training working alongside iOS and Android engineers.',
    sourceWorkType: 'INTERNSHIP_PROGRAM',
    expectedExperienceLevel: ExperienceLevel.INTERN,
    expectedWorkType: WorkType.INTERNSHIP,
  },
  {
    id: 'sw-21',
    title: 'Python Backend Developer',
    description: 'Build backend APIs and collaborate with team members on feature roadmaps.',
    expectedExperienceLevel: ExperienceLevel.UNKNOWN,
    expectedWorkType: WorkType.UNKNOWN,
  },
  {
    id: 'sw-22',
    title: 'Backend Developer',
    description: `${PADDING_TECH_BODY} Seeking a builder to join our core platform. Full-time employee with comprehensive healthcare and 401k benefits.`,
    expectedExperienceLevel: ExperienceLevel.UNKNOWN,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-23',
    title: 'DevOps Engineer',
    description: `${PADDING_TECH_BODY} Must bring 4+ years of production AWS experience. Permanent position.`,
    expectedExperienceLevel: ExperienceLevel.SENIOR,
    expectedWorkType: WorkType.FULL_TIME,
  },
  {
    id: 'sw-24',
    title: 'Fullstack Web Developer',
    description:
      'Build internal dashboards in TypeScript and Next.js. Independent contractor C2C engagement.',
    expectedExperienceLevel: ExperienceLevel.UNKNOWN,
    expectedWorkType: WorkType.CONTRACT,
  },
  {
    id: 'sw-25',
    title: 'Entry-Level QA Engineer (Playwright)',
    description:
      'Great fit for recent graduates starting automated testing careers. Part-time 25 hrs/week.',
    expectedExperienceLevel: ExperienceLevel.JUNIOR,
    expectedWorkType: WorkType.PART_TIME,
  },
];
