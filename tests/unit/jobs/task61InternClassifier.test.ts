import { describe, it, expect } from 'vitest';
import { ExperienceLevel } from '@prisma/client';
import { SeniorityClassifier } from '../../../src/modules/jobs/classifier/seniority.classifier.js';
import { DeterministicJobClassifier } from '../../../src/modules/jobs/classifier/job.classifier.js';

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
});
