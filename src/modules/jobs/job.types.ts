import { WorkType, ExperienceLevel } from '../../shared/types/job.js';
import type { RemoteScope } from '../../shared/types/domain.types.js';

export enum JobSourceType {
  ARBEITNOW = 'arbeitnow',
  ADZUNA = 'adzuna',
  JOOBLE = 'jooble',
  TANQEEB = 'tanqeeb',
  TAQNEEB = 'taqneeb',
  MOSTAQEL = 'mostaqel',
  BAEED = 'baeed',
  SOUQ = 'souq',
  BAYT = 'bayt',
  NARIGULF = 'narigulf',
  FREELANCER = 'freelancer',
  WE_WORK_REMOTELY = 'we_work_remotely',
  REMOTIVE = 'remotive',
  WUZZUF = 'wuzzuf',
  FORASNA = 'forasna',
  FOR9A = 'for9a',
  AKHTABOOT = 'akhtaboot',
  GULF_TALENT = 'gulftalent',
  JOBMATCH_PALESTINE = 'jobmatch_palestine',
  GREENHOUSE = 'greenhouse',
  LEVER = 'lever',
  ASHBY = 'ashby',
  HIMALAYAS = 'himalayas',
  JOBICY = 'jobicy',
  REMOTE_OK = 'remote_ok',
  REAL_WORK_FROM_ANYWHERE = 'real_work_from_anywhere',
  FOUR_DAY_WEEK = 'four_day_week',
  WORKING_NOMADS = 'working_nomads',
  DAILY_REMOTE = 'daily_remote',
  JOBGETHER = 'jobgether',
  BRIGHT_GAZA = 'bright_gaza',
  GGATEWAY = 'ggateway',
  TABBY = 'tabby',
  YABNEE = 'yabnee',
  WORKABLE = 'workable',
  TEAMTAILOR = 'teamtailor',
  REMOTE_FIRST_JOBS = 'remote_first_jobs',
  DJINNI = 'djinni',
  UNIFONIC = 'unifonic',
  REMOTE_YEAH = 'remote_yeah',
  LINKEDIN = 'linkedin',
  GOOGLE_ALERTS = 'google_alerts',
  GOOGLE_BOOLEAN = 'google_boolean',
  OTHER = 'other',
}

export interface Job {
  title: string;
  company: string;
  source: JobSourceType | string;
  applicationUrl: string;
  url: string;

  location?: string;
  country?: string;
  remote?: boolean;
  remoteScope?: RemoteScope;

  workType?: WorkType;
  experienceLevel?: ExperienceLevel;

  description?: string;
  skills: string[];

  publicationDate: Date;
  publishedAt?: Date;

  salaryMin?: number;
  salaryMax?: number;
  currency?: string;

  scrapedAt: Date;
  sourcesSeen?: string[];
}

export type RawJobListing = Job;

export interface JobSearchQuery {
  jobTitle: string;
  workType?: WorkType;
  experienceLevel?: ExperienceLevel;
  location?: string;
  skills?: string[];
}
