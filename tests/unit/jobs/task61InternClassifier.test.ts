import { describe, it, expect } from 'vitest';
import { ExperienceLevel, WorkType } from '@prisma/client';
import {
  SeniorityClassifier,
  extractYearsOfExperienceEvidence,
} from '../../../src/modules/jobs/classifier/seniority.classifier.js';
import { WorkTypeClassifier } from '../../../src/modules/jobs/classifier/workType.classifier.js';
import { DeterministicJobClassifier } from '../../../src/modules/jobs/classifier/job.classifier.js';
import { LABELLED_SENIORITY_WORKTYPE_FIXTURE } from '../../fixtures/seniorityWorkType.fixture.js';

describe('TASK-61 (RED/GREEN): SeniorityClassifier INTERN vs JUNIOR Separation', () => {
  const seniorityClassifier = new SeniorityClassifier();
  const jobClassifier = new DeterministicJobClassifier();

  describe('English Intern & Trainee Title Tokens -> ExperienceLevel.INTERN', () => {
    it.each([
      'Software Engineering Intern',
      'Backend Developer Internship',
      'QA Automation Trainee',
      'Cloud Apprentice Engineer',
      'Frontend Co-op Student',
      'Summer Training - Full Stack Developer',
      'Mobile Engineering Co-Op',
    ])('classifies "%s" as INTERN (separate from JUNIOR)', (title) => {
      expect(seniorityClassifier.classify({ title })).toBe(ExperienceLevel.INTERN);
    });
  });

  describe('Arabic Intern & Training Title Tokens -> ExperienceLevel.INTERN', () => {
    it.each([
      'متدرب أمن سيبراني',
      'تدريب صيفي تطوير برمجيات',
      'تدريب ميداني هندسة برمجيات',
      'فرصة تدريب مطور ويب',
      'تدريب تعاوني في تطوير التطبيقات',
    ])('classifies Arabic title "%s" as INTERN', (title) => {
      expect(seniorityClassifier.classify({ title })).toBe(ExperienceLevel.INTERN);
    });
  });

  describe('Junior Title Tokens remain ExperienceLevel.JUNIOR', () => {
    it.each([
      'Junior Backend Developer',
      'Jr. Frontend Engineer',
      'Entry-Level Data Analyst',
      'Associate Software Engineer',
      'Fresh Graduate DevOps Engineer',
      'مطور واجهات مبتدئ',
      'مهندس حاسوب حديث التخرج',
      'مطور جونيور',
    ])('keeps "%s" classified as JUNIOR', (title) => {
      expect(seniorityClassifier.classify({ title })).toBe(ExperienceLevel.JUNIOR);
    });
  });

  describe('Structured field mapping & contradiction guard', () => {
    it('maps structured INTERN / INTERNSHIP / TRAINEE / CO_OP values to INTERN', () => {
      expect(
        seniorityClassifier.classify({ title: 'Backend Developer', experienceLevel: 'INTERN' }),
      ).toBe(ExperienceLevel.INTERN);
      expect(
        seniorityClassifier.classify({ title: 'Backend Developer', experienceLevel: 'INTERNSHIP' }),
      ).toBe(ExperienceLevel.INTERN);
      expect(
        seniorityClassifier.classify({ title: 'Backend Developer', experienceLevel: 'CO_OP' }),
      ).toBe(ExperienceLevel.INTERN);
    });

    it('treats contradictory Senior + Intern titles as UNKNOWN', () => {
      expect(seniorityClassifier.classify({ title: 'Senior Backend Intern' })).toBe(
        ExperienceLevel.UNKNOWN,
      );
    });

    it('classifies end-to-end internship posting in DeterministicJobClassifier as INTERN', () => {
      const result = jobClassifier.classify({
        title: 'Remote Backend Engineering Intern (Node.js)',
        description: 'Paid summer training internship for university students.',
      });
      expect(result.isExcluded).toBe(false);
      expect(result.experienceLevel).toBe(ExperienceLevel.INTERN);
    });
  });

  describe('TASK-74.3: Evidence-Driven Seniority & WorkType Fixture Accuracy (#316)', () => {
    const workTypeClassifier = new WorkTypeClassifier();

    it('measures >= 90% accuracy on the labelled seniority & workType fixture with workType UNKNOWN < 20% and SENIOR not the majority', () => {
      let seniorityCorrect = 0;
      let workTypeCorrect = 0;
      const expCounts = new Map<ExperienceLevel, number>();
      const workCounts = new Map<WorkType, number>();

      for (const sample of LABELLED_SENIORITY_WORKTYPE_FIXTURE) {
        const predictedExp = seniorityClassifier.classify({
          title: sample.title,
          description: sample.description,
          experienceLevel: sample.sourceExperienceLevel,
        });
        const predictedWork = workTypeClassifier.classify({
          title: sample.title,
          description: sample.description,
          workType: sample.sourceWorkType,
        });

        expCounts.set(predictedExp, (expCounts.get(predictedExp) ?? 0) + 1);
        workCounts.set(predictedWork, (workCounts.get(predictedWork) ?? 0) + 1);

        if (predictedExp === sample.expectedExperienceLevel) seniorityCorrect++;
        if (predictedWork === sample.expectedWorkType) workTypeCorrect++;
      }

      const total = LABELLED_SENIORITY_WORKTYPE_FIXTURE.length;
      const seniorityAccuracy = seniorityCorrect / total;
      const workTypeAccuracy = workTypeCorrect / total;
      const workTypeUnknownRate = (workCounts.get(WorkType.UNKNOWN) ?? 0) / total;
      const seniorRate = (expCounts.get(ExperienceLevel.SENIOR) ?? 0) / total;

      expect(seniorityAccuracy).toBeGreaterThanOrEqual(0.9);
      expect(workTypeAccuracy).toBeGreaterThanOrEqual(0.9);
      expect(workTypeUnknownRate).toBeLessThan(0.2);
      expect(seniorRate).toBeLessThan(0.5);
    });

    it('exports extractYearsOfExperienceEvidence and handles new grad / 3+ years / Arabic experience evidence without SENIOR bias', () => {
      expect(
        extractYearsOfExperienceEvidence('Requires 3+ years of experience in Node.js')?.minYears,
      ).toBe(3);
      expect(
        extractYearsOfExperienceEvidence('خبرة لا تقل عن 3 سنوات في تطوير الويب')?.minYears,
      ).toBe(3);
      expect(
        extractYearsOfExperienceEvidence('Minimum 2 years of backend development')?.minYears,
      ).toBe(2);

      expect(
        seniorityClassifier.classify({
          title: 'New Grad Software Engineer',
          description: 'Designed for recent university graduates.',
        }),
      ).toBe(ExperienceLevel.JUNIOR);

      // Must NOT default to SENIOR merely because description mentions engineering manager / senior staff
      expect(
        seniorityClassifier.classify({
          title: 'Software Developer',
          description:
            'Collaborate with engineering manager leadership and senior engineers across backend services.',
        }),
      ).toBe(ExperienceLevel.UNKNOWN);
    });
  });
});
