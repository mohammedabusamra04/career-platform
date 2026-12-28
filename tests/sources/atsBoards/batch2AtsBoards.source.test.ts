import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  DEFAULT_RECRUITEE_BOARDS,
  RecruiteeJobSource,
} from '../../../src/modules/jobs/sources/atsBoards/recruitee.source.js';
import {
  BreezyHrJobSource,
  DEFAULT_BREEZY_BOARDS,
} from '../../../src/modules/jobs/sources/atsBoards/breezyHr.source.js';
import {
  DEFAULT_SMART_RECRUITERS_BOARDS,
  SmartRecruitersJobSource,
} from '../../../src/modules/jobs/sources/atsBoards/smartRecruiters.source.js';
import { JobSourceType } from '../../../src/modules/jobs/job.types.js';
import { ExperienceLevel, WorkType } from '../../../src/shared/types/job.js';

describe('Batch 2 Shared ATS Board Adapters (Recruitee, Breezy HR, SmartRecruiters)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('RecruiteeJobSource', () => {
    it('exports all 5 default Recruitee boards and falls back from custom origin 404 to recruitee.com', async () => {
      expect(DEFAULT_RECRUITEE_BOARDS).toEqual([
        'tether',
        'sahl',
        'azmtalent',
        'novakidschool',
        'digitalforms',
      ]);

      const nowIso = new Date().toISOString();
      const offersPayload = {
        offers: [
          {
            id: 1,
            title: 'Senior Backend Rust Engineer',
            company_name: 'Tether',
            department: 'Engineering',
            location: 'Remote',
            remote: true,
            hybrid: false,
            on_site: false,
            status: 'published',
            employment_type_code: 'fulltime_permanent',
            experience_code: 'senior',
            careers_url: 'https://tether.recruitee.com/o/senior-backend-rust',
            careers_apply_url: 'https://tether.recruitee.com/o/senior-backend-rust/c/new',
            published_at: nowIso,
            description: '<p>Distributed Rust backend systems.</p>',
          },
          {
            id: 2,
            title: 'Mobile Engineer (Hybrid)',
            company_name: 'Sahl',
            department: 'Engineering',
            city: 'Cairo',
            country: 'Egypt',
            country_code: 'EG',
            remote: false,
            hybrid: true,
            on_site: false,
            status: 'published',
            employment_type_code: 'fulltime_permanent',
            experience_code: 'mid_level',
            careers_url: 'https://sahl.recruitee.com/o/mobile-engineer',
            published_at: nowIso,
          },
          {
            id: 3,
            title: 'Senior General Accountant',
            department: 'Finance & Accounting',
            status: 'published',
            careers_url: 'https://sahl.recruitee.com/o/accountant',
          },
          {
            id: 4,
            title: 'Product Manager',
            department: 'Product',
            status: 'published',
            careers_url: 'https://sahl.recruitee.com/o/pm',
          },
          {
            id: 5,
            title: 'QA Engineer (Closed Nov 12, 2026)',
            department: 'Engineering',
            status: 'published',
            careers_url: 'https://sahl.recruitee.com/o/closed-qa',
          },
          {
            id: 6,
            title: 'Apply on siteApply',
            department: 'Engineering',
            status: 'published',
            careers_url: 'https://sahl.recruitee.com/o/cta',
          },
          {
            id: 7,
            title: 'Paywalled DevOps Engineer',
            department: 'Engineering',
            status: 'published',
            careers_url: 'https://lensa.com/jobs/devops',
          },
        ],
      };

      const fetchMock = vi.fn().mockImplementation(async (url: string) => {
        if (String(url).includes('careers.tether.io')) {
          return { ok: false, status: 404, statusText: 'Not Found' };
        }
        return { ok: true, json: async () => offersPayload };
      });
      global.fetch = fetchMock;

      const source = new RecruiteeJobSource(['tether']);
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.RECRUITEE);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://careers.tether.io/api/offers/',
        expect.any(Object),
      );
      expect(fetchMock).toHaveBeenCalledWith(
        'https://tether.recruitee.com/api/offers/',
        expect.any(Object),
      );
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Backend Rust Engineer',
        workType: WorkType.REMOTE,
        remote: true,
        experienceLevel: ExperienceLevel.SENIOR,
      });
      expect(jobs[0].description).toContain('Employment Type: Full-time');
      expect(jobs[1]).toMatchObject({
        title: 'Mobile Engineer (Hybrid)',
        country: 'EG',
        workType: WorkType.HYBRID,
        remote: false,
        experienceLevel: ExperienceLevel.MID,
      });
    });
  });

  describe('BreezyHrJobSource', () => {
    it('exports all 3 default Breezy boards, maps hybrid/remote/on-site, and excludes non-tech roles', async () => {
      expect(DEFAULT_BREEZY_BOARDS).toEqual(['kiddiekredit', 'almentor', 'hudhud']);

      const breezyPayload = [
        {
          id: '1',
          name: 'Senior Frontend Engineer (React)',
          url: 'https://almentor.breezy.hr/p/1-senior-frontend',
          published_date: new Date().toISOString(),
          type: { id: 'fullTime', name: 'Full-Time' },
          department: 'Engineering',
          company: { name: 'almentor' },
          location: {
            name: 'Cairo, EG',
            city: 'Cairo',
            country: { name: 'Egypt', id: 'EG' },
            is_remote: true,
            remote_details: { value: 'hybrid', label: 'Hybrid (Some remote, some in person)' },
          },
        },
        {
          id: '2',
          name: 'Android Engineer - Saudi Based',
          url: 'https://hudhud.breezy.hr/p/2-android',
          published_date: new Date().toISOString(),
          type: { id: 'fullTime', name: 'Full-Time' },
          department: 'Mobile',
          company: { name: 'Hudhud' },
          location: {
            name: 'Riyadh, SA',
            city: 'Riyadh',
            country: { name: 'Saudi Arabia', id: 'SA' },
            is_remote: false,
          },
        },
        {
          id: '3',
          name: 'Business Development & Solutions Specialist',
          url: 'https://almentor.breezy.hr/p/3-bd',
          department: 'Sales',
          location: { name: 'Cairo, EG' },
        },
        {
          id: '4',
          name: 'View Job',
          url: 'https://almentor.breezy.hr/p/4-cta',
          department: 'Engineering',
        },
        {
          id: '5',
          name: 'Backend Engineer',
          url: 'https://lensa.com/jobs/backend',
          department: 'Engineering',
        },
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => breezyPayload,
      });

      const source = new BreezyHrJobSource(['almentor']);
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.BREEZY_HR);
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Frontend Engineer (React)',
        country: 'EG',
        workType: WorkType.HYBRID,
        remote: false,
      });
      expect(jobs[0].description).toContain('Employment Type: Full-Time');
      expect(jobs[1]).toMatchObject({
        title: 'Android Engineer - Saudi Based',
        country: 'SA',
        workType: WorkType.ON_SITE,
        remote: false,
      });
    });
  });

  describe('SmartRecruitersJobSource', () => {
    it('constructs public SmartRecruiters apply URLs, maps work modes/experience, and excludes non-tech functions', async () => {
      expect(DEFAULT_SMART_RECRUITERS_BOARDS).toEqual(['Silvaco1', 'DeliveryHero']);

      const srPayload = {
        content: [
          {
            id: '744000169152788',
            name: 'Senior Data Engineer',
            releasedDate: new Date().toISOString(),
            company: { identifier: 'DeliveryHero', name: 'Delivery Hero' },
            location: {
              city: 'Berlin',
              country: 'de',
              remote: false,
              hybrid: true,
              fullLocation: 'Berlin, Germany',
            },
            department: { label: 'Technology' },
            function: { id: 'it', label: 'Information Technology' },
            typeOfEmployment: { id: 'permanent', label: 'Full-time' },
            experienceLevel: { id: 'mid_senior_level', label: 'Mid-Senior level' },
          },
          {
            id: '999',
            name: 'Account Manager Italy',
            company: { identifier: 'DeliveryHero', name: 'Delivery Hero' },
            function: { id: 'sales', label: 'Sales' },
            location: { city: 'Milan', country: 'it', remote: false, hybrid: true },
          },
          {
            id: '888',
            name: 'HR Business Partner',
            company: { identifier: 'DeliveryHero', name: 'Delivery Hero' },
            function: { id: 'hr', label: 'Human Resources' },
          },
          {
            id: '777',
            name: 'Security Engineer (Expired)',
            company: { identifier: 'DeliveryHero', name: 'Delivery Hero' },
            function: { id: 'sec', label: 'Engineering' },
          },
        ],
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => srPayload,
      });

      const source = new SmartRecruitersJobSource(['DeliveryHero']);
      const jobs = await source.fetchJobs();

      expect(source.type).toBe(JobSourceType.SMART_RECRUITERS);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        title: 'Senior Data Engineer',
        company: 'Delivery Hero',
        url: 'https://jobs.smartrecruiters.com/DeliveryHero/744000169152788',
        applicationUrl: 'https://jobs.smartrecruiters.com/DeliveryHero/744000169152788',
        country: 'DE',
        workType: WorkType.HYBRID,
        remote: false,
        experienceLevel: ExperienceLevel.MID,
      });
      expect(jobs[0].description).toContain('Employment Type: Full-time');
    });
  });
});
