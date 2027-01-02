import { describe, it, expect, vi } from 'vitest';
import {
  DeterministicJobClassifier,
  deterministicJobClassifier,
  NegativeExclusionMatcher,
  negativeExclusionMatcher,
  RemoteScopeClassifier,
  remoteScopeClassifier,
  SeniorityClassifier,
  type AmbiguityResolver,
  GeminiAmbiguityResolver,
  AIAmbiguityResolutionSchema,
} from '../../../src/modules/jobs/classifier/job.classifier.js';
import type { TextGenerator } from '../../../src/modules/jobs/classifier/geminiAmbiguity.resolver.js';
import { EXTENDED_NON_SOFTWARE_EXCLUSION_TABLE } from '../../../src/modules/jobs/classifier/negativeExclusion.matcher.js';
import { NegativeExclusionStage } from '../../../src/modules/jobs/classifier/stages/negativeExclusionStage.js';
import { SPECIALIZATION_TAXONOMY_RULES } from '../../../src/modules/jobs/classifier/specializationTaxonomy.js';
import logger from '../../../src/shared/utils/logger.js';
import {
  AUDITED_NON_TECH_TITLES,
  TASK79_1_LIVE_NON_SOFTWARE_CASES,
} from '../../fixtures/nonTechTitles.fixture.js';
import { Specialization, RemoteScope, ExperienceLevel, WorkType } from '@prisma/client';

describe('DeterministicJobClassifier - 10-Domain Specialization Classifier (TASK-26.1 / TASK-30)', () => {
  const classifier = deterministicJobClassifier;

  describe('Specialization Classification', () => {
    it('classifies AI / ML engineering jobs accurately', () => {
      const result = classifier.classify({
        title: 'Senior LLM & Machine Learning Engineer',
        skills: ['PyTorch', 'LangChain', 'Python'],
      });

      expect(result.primarySpecialization).toBe(Specialization.AI_ENGINEER);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies Data engineering and analytics jobs', () => {
      const result = classifier.classify({
        title: 'Lead Data Engineer (ETL & Big Data)',
        skills: ['Spark', 'Airflow', 'Snowflake'],
      });

      expect(result.primarySpecialization).toBe(Specialization.DATA);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies DevOps and Cloud platform jobs', () => {
      const result = classifier.classify({
        title: 'Senior Site Reliability Engineer (SRE)',
        skills: ['Kubernetes', 'Terraform', 'AWS'],
      });

      expect(result.primarySpecialization).toBe(Specialization.DEVOPS);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies Security and Cybersecurity jobs', () => {
      const result = classifier.classify({
        title: 'Application Security Engineer (AppSec)',
        skills: ['OWASP', 'Burp Suite'],
      });

      expect(result.primarySpecialization).toBe(Specialization.SECURITY);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies QA and Test Automation jobs', () => {
      const result = classifier.classify({
        title: 'Senior SDET / QA Automation Engineer',
        skills: ['Playwright', 'Cypress', 'Jest'],
      });

      expect(result.primarySpecialization).toBe(Specialization.QA);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies Mobile development jobs', () => {
      const result = classifier.classify({
        title: 'Senior Flutter & iOS Mobile Developer',
        skills: ['Flutter', 'Swift', 'Dart'],
      });

      expect(result.primarySpecialization).toBe(Specialization.MOBILE);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies UI/UX and Product Design jobs', () => {
      const result = classifier.classify({
        title: 'Product Designer (UI/UX)',
        skills: ['Figma', 'Prototyping'],
      });

      expect(result.primarySpecialization).toBe(Specialization.UIUX);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies Arabic website designer titles as UIUX rather than Backend or Frontend', () => {
      const result = classifier.classify({
        title: 'مصمم مواقع الكترونية لمكتب محاماة بالقاهرة',
        skills: ['Laravel', 'Postgresql', 'redis', 'php'],
      });

      expect(result.primarySpecialization).toBe(Specialization.UIUX);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies "مصمم ويب" as UIUX', () => {
      const result = classifier.classify({
        title: 'مطلوب مصمم ويب محترف',
        skills: ['Figma'],
      });

      expect(result.primarySpecialization).toBe(Specialization.UIUX);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies Frontend web development jobs', () => {
      const result = classifier.classify({
        title: 'Senior React / Frontend Developer',
        skills: ['React', 'Next.js', 'TypeScript', 'Tailwind'],
      });

      expect(result.primarySpecialization).toBe(Specialization.FRONTEND);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies Full-Stack development jobs', () => {
      const result = classifier.classify({
        title: 'Full Stack Engineer (MERN)',
        skills: ['React', 'Node.js', 'MongoDB'],
      });

      expect(result.primarySpecialization).toBe(Specialization.FULLSTACK);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies Backend engineering jobs as default technical baseline', () => {
      const result = classifier.classify({
        title: 'Senior Golang & Distributed Systems Engineer',
        skills: ['Go', 'PostgreSQL', 'Redis'],
      });

      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies Rust backend jobs specifically (TASK-30.1)', () => {
      const result = classifier.classify({
        title: 'Senior Rust Systems & Backend Developer',
      });

      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
      expect(result.matchedTokens).toContain('rust');
    });
  });

  describe('TASK-30.1: Title-First Tokenized Rule Engine (Trie / Map Keyword Sets)', () => {
    it('classifies directly from title with high confidence (0.95) and method RULE_TITLE', () => {
      const result = classifier.classifyTitle('Senior Backend Engineer (Node.js / Express)');

      expect(result).not.toBeNull();
      expect(result?.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result?.confidence).toBe(0.95);
      expect(result?.classificationMethod).toBe('RULE_TITLE');
      expect(result?.matchedTokens.length).toBeGreaterThan(0);
    });

    it('handles special programming tokens correctly (.net, c#, c++, ui/ux, ci/cd)', () => {
      const csharp = classifier.classifyTitle('Lead C# / .NET Web Developer');
      expect(csharp?.primarySpecialization).toBe(Specialization.BACKEND);

      const uiux = classifier.classifyTitle('Senior UI/UX Designer & Researcher');
      expect(uiux?.primarySpecialization).toBe(Specialization.UIUX);

      const devops = classifier.classifyTitle('DevOps & CI/CD Platform Engineer');
      expect(devops?.primarySpecialization).toBe(Specialization.DEVOPS);
    });

    it('supports Arabic titles natively across specializations', () => {
      const frontend = classifier.classifyTitle('مطور واجهات أمامية محترف');
      expect(frontend?.primarySpecialization).toBe(Specialization.FRONTEND);

      const backend = classifier.classifyTitle('مهندس خلفية النظم والبيانات');
      expect(backend?.primarySpecialization).toBe(Specialization.BACKEND);

      const ai = classifier.classifyTitle('مهندس ذكاء اصطناعي وتعلم الآلة');
      expect(ai?.primarySpecialization).toBe(Specialization.AI_ENGINEER);

      const security = classifier.classifyTitle('أخصائي أمن سيبراني ومعلومات');
      expect(security?.primarySpecialization).toBe(Specialization.SECURITY);
    });

    it('classifies Arabized frameworks and tech stacks (لارافيل, فلاتر, رياكت, شات بوت, فيجما)', () => {
      const laravel = classifier.classifyTitle('مطلوب مبرمج لارافيل لبناء لوحة تحكم');
      expect(laravel?.primarySpecialization).toBe(Specialization.BACKEND);

      const nodejs = classifier.classifyTitle('مطور نود جي اس وبناء خادم API');
      expect(nodejs?.primarySpecialization).toBe(Specialization.BACKEND);

      const react = classifier.classifyTitle('تطوير واجهات المستخدم باستخدام رياكت و فيو');
      expect(react?.primarySpecialization).toBe(Specialization.FRONTEND);

      const flutter = classifier.classifyTitle('برمجة تطبيق جوال باستخدام فلاتر');
      expect(flutter?.primarySpecialization).toBe(Specialization.MOBILE);

      const figma = classifier.classifyTitle('تصميم تطبيق وموقع باستخدام فيجما');
      expect(figma?.primarySpecialization).toBe(Specialization.UIUX);

      const chatbot = classifier.classifyTitle('بناء شات بوت ذكاء اصطناعي وأتمتة ذكية');
      expect(chatbot?.primarySpecialization).toBe(Specialization.AI_ENGINEER);
    });

    it('returns null for unclassifiable or ambiguous titles without throwing', () => {
      expect(classifier.classifyTitle('')).toBeNull();
      expect(classifier.classifyTitle('   ')).toBeNull();
      expect(classifier.classifyTitle('General Operational Lead')).toBeNull();
      expect(classifier.classifyTitle('Project Coordinator')).toBeNull();
    });

    it('satisfies execution speed requirement (<0.1ms per title)', () => {
      const sampleTitles = [
        'Senior Backend Developer (Node.js & Postgres)',
        'Frontend React Engineer (Next.js & Tailwind)',
        'Senior DevOps & SRE Specialist (Kubernetes)',
        'Full Stack Software Developer (MERN Stack)',
        'Lead Data Engineer (Spark & Airflow)',
      ];

      const iterations = 500;
      const start = performance.now();

      for (let i = 0; i < iterations; i++) {
        const title = sampleTitles[i % sampleTitles.length];
        classifier.classifyTitle(title);
      }

      const totalTimeMs = performance.now() - start;
      const avgTimePerTitleMs = totalTimeMs / iterations;

      expect(avgTimePerTitleMs).toBeLessThan(0.1);
    });
  });

  describe('TASK-30.2: Explicit Exclusion Negative Matcher (#92)', () => {
    const exclusionMatcher = negativeExclusionMatcher;

    it('evaluates exclusion directly via NegativeExclusionMatcher standalone', () => {
      const res = exclusionMatcher.evaluate('QA Recruitment Consultant');
      expect(res.isExcluded).toBe(true);
      expect(res.matchedPattern).toBe('recruiter');
    });

    it('rejects QA Recruitment Consultant as NON_TECHNICAL / excluded (Test Spec #92)', () => {
      const result = classifier.classify({
        title: 'QA Recruitment Consultant',
        skills: ['QA', 'Testing'],
      });

      expect(result.isExcluded).toBe(true);
      expect(result.primarySpecialization).toBeNull();
      expect(result.classificationMethod).toBe('NEGATIVE_EXCLUSION');
      expect(result.confidence).toBe(1.0);
    });

    it('rejects Software Sales Account Executive as NON_TECHNICAL / excluded (Test Spec #92)', () => {
      const result = classifier.classify({
        title: 'Software Sales Account Executive',
        skills: ['Sales', 'SaaS'],
      });

      expect(result.isExcluded).toBe(true);
      expect(result.primarySpecialization).toBeNull();
      expect(result.classificationMethod).toBe('NEGATIVE_EXCLUSION');
    });

    it('rejects DevOps Sales Manager despite containing DevOps keyword', () => {
      const result = classifier.classify({
        title: 'DevOps Sales Manager',
      });

      expect(result.isExcluded).toBe(true);
      expect(result.classificationMethod).toBe('NEGATIVE_EXCLUSION');
    });

    it('rejects Technical Recruiter and Headhunter roles', () => {
      const rec = classifier.classify({ title: 'Technical Recruiter (IT & Software)' });
      expect(rec.isExcluded).toBe(true);

      const talent = classifier.classify({ title: 'Talent Acquisition Specialist (Engineering)' });
      expect(talent.isExcluded).toBe(true);
    });

    it('rejects Customer Support and Executive Assistant roles', () => {
      const support = classifier.classify({
        title: 'Customer Support Specialist (Technical Tier 1)',
      });
      expect(support.isExcluded).toBe(true);

      const ea = classifier.classify({ title: 'Executive Assistant to VP of Engineering' });
      expect(ea.isExcluded).toBe(true);
    });

    it('rejects Content Writer and Copywriter roles', () => {
      const writer = classifier.classify({ title: 'Technical Content Writer & Copywriter' });
      expect(writer.isExcluded).toBe(true);
    });

    it('rejects Arabic non-technical roles', () => {
      const hr = classifier.classify({ title: 'مسؤول توظيف تقني وموارد بشرية' });
      expect(hr.isExcluded).toBe(true);

      const sales = classifier.classify({ title: 'مندوب مبيعات برمجيات سحابية' });
      expect(sales.isExcluded).toBe(true);

      const cs = classifier.classify({ title: 'أخصائي خدمة عملاء ودعم فني' });
      expect(cs.isExcluded).toBe(true);

      // Freelance non-technical roles (Mostaql patterns)
      const translation = classifier.classify({ title: 'مترجم نصوص وترجمة فورية' });
      expect(translation.isExcluded).toBe(true);

      const voiceover = classifier.classify({ title: 'تعليق صوتي إعلاني لقناة يوتيوب' });
      expect(voiceover.isExcluded).toBe(true);

      const transcription = classifier.classify({ title: 'تفريغ صوتي لمحاضرات صوتية' });
      expect(transcription.isExcluded).toBe(true);

      const article = classifier.classify({ title: 'كتابة مقال متوافق مع سيو' });
      expect(article.isExcluded).toBe(true);

      const dataEntry = classifier.classify({ title: 'إدخال بيانات في ملف إكسل' });
      expect(dataEntry.isExcluded).toBe(true);

      const logo = classifier.classify({ title: 'تصميم شعار احترافي لشركة' });
      expect(logo.isExcluded).toBe(true);

      const branding = classifier.classify({ title: 'تصميم هوية بصرية كاملة' });
      expect(branding.isExcluded).toBe(true);

      const montage = classifier.classify({ title: 'مونتاج فيديو ترويجي إبداعي' });
      expect(montage.isExcluded).toBe(true);

      const accounting = classifier.classify({ title: 'مطلوب محاسب لمراجعة الحسابات' });
      expect(accounting.isExcluded).toBe(true);

      const marketing = classifier.classify({ title: 'أخصائي تسويق إلكتروني وإعلانات ممولة' });
      expect(marketing.isExcluded).toBe(true);
    });

    it('prevents positive title classification from matching excluded roles', () => {
      expect(classifier.classifyTitle('QA Recruitment Consultant')).toBeNull();
      expect(classifier.classifyTitle('DevOps Sales Manager')).toBeNull();
      expect(classifier.classifyTitle('Technical Recruiter')).toBeNull();
    });

    it('rejects Trainee and course placement schemes (e.g. Trainee Data Analyst, Data Analyst Trainee)', () => {
      const trainee1 = classifier.classify({ title: 'Trainee Data Analyst' });
      expect(trainee1.isExcluded).toBe(true);
      expect(trainee1.classificationMethod).toBe('NEGATIVE_EXCLUSION');

      const trainee2 = classifier.classify({ title: 'Data Analyst Trainee' });
      expect(trainee2.isExcluded).toBe(true);
      expect(trainee2.classificationMethod).toBe('NEGATIVE_EXCLUSION');

      const prog = classifier.classify({ title: 'Software Developer Placement Programme' });
      expect(prog.isExcluded).toBe(true);
    });

    it('does NOT exclude legitimate engineering titles containing test/sales/support context', () => {
      const qa = classifier.classify({ title: 'QA Automation Engineer' });
      expect(qa.isExcluded).toBe(false);
      expect(qa.primarySpecialization).toBe(Specialization.QA);

      const devops = classifier.classify({ title: 'Senior DevOps Engineer' });
      expect(devops.isExcluded).toBe(false);
      expect(devops.primarySpecialization).toBe(Specialization.DEVOPS);

      const backend = classifier.classify({ title: 'Backend Software Engineer' });
      expect(backend.isExcluded).toBe(false);
      expect(backend.primarySpecialization).toBe(Specialization.BACKEND);
    });

    it('rejects unambiguous non-tech root tokens anywhere in title (start, middle, end)', () => {
      const rejectedTitles = [
        'Sales Development Representative',
        'Senior Sales Lead',
        'DevOps Sales Manager',
        'Chief Customer Officer',
        'Chief Revenue Officer',
        'Global Marketing Lead',
        'Senior Accountant',
        'Legal Counsel',
        'HR Business Partner',
        'Product Manager',
        'Product Owner',
        'Product Lead',
      ];

      for (const title of rejectedTitles) {
        const direct = exclusionMatcher.evaluate(title);
        expect(direct.isExcluded, `Expected "${title}" to be excluded by matcher`).toBe(true);

        const classified = classifier.classify({ title });
        expect(classified.isExcluded, `Expected "${title}" to be excluded by classifier`).toBe(
          true,
        );
        expect(classified.classificationMethod).toBe('NEGATIVE_EXCLUSION');
        expect(classified.primarySpecialization).toBeNull();
      }
    });

    it('allows real tech roles without false positives and classifies SecOps / Infra / Data Analytics accurately', () => {
      const allowedCases: Array<{ title: string; expectedSpec?: Specialization }> = [
        { title: 'Cloud Platform Engineer' },
        { title: 'Product Designer', expectedSpec: Specialization.UIUX },
        { title: 'Senior Node.js Backend Engineer', expectedSpec: Specialization.BACKEND },
        { title: 'Senior SecOps Engineer', expectedSpec: Specialization.SECURITY },
        { title: 'Senior Infra Engineer: Observability', expectedSpec: Specialization.DEVOPS },
        {
          title: 'Principal Data Analytics & Insights Architect',
          expectedSpec: Specialization.DATA,
        },
      ];

      for (const { title, expectedSpec } of allowedCases) {
        const direct = exclusionMatcher.evaluate(title);
        expect(direct.isExcluded, `Expected "${title}" NOT to be excluded`).toBe(false);

        const classified = classifier.classify({ title });
        expect(classified.isExcluded, `Expected "${title}" NOT to be excluded`).toBe(false);
        if (expectedSpec) {
          expect(classified.primarySpecialization).toBe(expectedSpec);
        }
      }
    });
  });

  describe('TASK-30.3: Primary and Secondary Specialization Assignment (#93)', () => {
    it('classifies compound role "Data Scientist / Machine Learning Engineer" (Test Spec #93)', () => {
      const result = classifier.classify({
        title: 'Data Scientist / Machine Learning Engineer',
      });

      expect(result.primarySpecialization).toBe(Specialization.DATA);
      expect(result.secondarySpecialization).toBe(Specialization.AI_ENGINEER);
      expect(result.classificationMethod).toBe('RULE_TITLE');
      expect(result.confidence).toBe(0.95);
    });

    it('classifies multi-disciplinary Fullstack + DevOps role with correct secondary assignment', () => {
      const result = classifier.classify({
        title: 'Full Stack Engineer (React/Node) with AWS/DevOps',
      });

      expect(result.primarySpecialization).toBe(Specialization.FULLSTACK);
      expect(result.secondarySpecialization).toBe(Specialization.DEVOPS);
    });

    it('suppresses Frontend / Backend as secondary for pure Fullstack roles with component stacks', () => {
      const result = classifier.classify({
        title: 'Full Stack Developer (React / Node.js)',
      });

      expect(result.primarySpecialization).toBe(Specialization.FULLSTACK);
      expect(result.secondarySpecialization).toBeNull();
    });

    it('assigns null secondary specialization for single-domain roles', () => {
      const frontend = classifier.classify({
        title: 'Senior React / Frontend Developer',
      });
      expect(frontend.primarySpecialization).toBe(Specialization.FRONTEND);
      expect(frontend.secondarySpecialization).toBeNull();

      const backend = classifier.classify({
        title: 'Backend Golang Engineer',
      });
      expect(backend.primarySpecialization).toBe(Specialization.BACKEND);
      expect(backend.secondarySpecialization).toBeNull();

      const devops = classifier.classify({
        title: 'Site Reliability Engineer (Kubernetes)',
      });
      expect(devops.primarySpecialization).toBe(Specialization.DEVOPS);
      expect(devops.secondarySpecialization).toBeNull();
    });

    it('classifies compound Backend & DevOps role', () => {
      const result = classifier.classify({
        title: 'Backend Engineer & DevOps Specialist',
      });

      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.secondarySpecialization).toBe(Specialization.DEVOPS);
    });

    it('handles Arabic compound titles with primary and secondary assignment', () => {
      const result = classifier.classify({
        title: 'مهندس بيانات وذكاء اصطناعي',
      });

      expect(result.primarySpecialization).toBe(Specialization.DATA);
      expect(result.secondarySpecialization).toBe(Specialization.AI_ENGINEER);
    });

    it('assigns primary and secondary via description rule fallback when title is generic', () => {
      const result = classifier.classify({
        title: 'Software Engineer',
        description:
          'Looking for a senior developer proficient in Python, Django, PostgreSQL, and also managing AWS Kubernetes DevOps infrastructure.',
      });

      expect(result.classificationMethod).toBe('RULE_DESCRIPTION');
      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.secondarySpecialization).toBe(Specialization.DEVOPS);
    });
  });

  describe('TASK-31.1: Ambiguity Detection Trigger & Isolation (#94)', () => {
    it('processes 50 jobs with unambiguous titles and verifies mock AI provider was called 0 times (Test Spec #94)', async () => {
      const mockResolver: AmbiguityResolver = {
        resolve: vi.fn(),
      };

      const unambiguous50Titles: Array<{ title: string; expected: Specialization }> = [
        // 1. BACKEND (5)
        { title: 'Senior Backend Engineer', expected: Specialization.BACKEND },
        { title: 'Node.js Developer (Express / PostgreSQL)', expected: Specialization.BACKEND },
        { title: 'Lead Rust Systems Developer', expected: Specialization.BACKEND },
        { title: 'Golang Software Engineer', expected: Specialization.BACKEND },
        { title: 'Python Backend Developer', expected: Specialization.BACKEND },

        // 2. FRONTEND (5)
        { title: 'Senior Frontend Developer', expected: Specialization.FRONTEND },
        { title: 'React.js Web Engineer', expected: Specialization.FRONTEND },
        { title: 'Vue.js Application Developer', expected: Specialization.FRONTEND },
        { title: 'Angular Frontend Specialist', expected: Specialization.FRONTEND },
        { title: 'Lead Next.js Developer', expected: Specialization.FRONTEND },

        // 3. FULLSTACK (5)
        { title: 'Full Stack Engineer', expected: Specialization.FULLSTACK },
        { title: 'Full-Stack Developer (MERN)', expected: Specialization.FULLSTACK },
        { title: 'Senior Fullstack Software Developer', expected: Specialization.FULLSTACK },
        { title: 'Lead Full Stack Web Engineer', expected: Specialization.FULLSTACK },
        { title: 'Fullstack JavaScript Developer', expected: Specialization.FULLSTACK },

        // 4. MOBILE (5)
        { title: 'Senior iOS Developer (Swift)', expected: Specialization.MOBILE },
        { title: 'Android Mobile Engineer (Kotlin)', expected: Specialization.MOBILE },
        { title: 'Flutter Mobile Developer', expected: Specialization.MOBILE },
        { title: 'React Native Application Developer', expected: Specialization.MOBILE },
        { title: 'Lead Mobile Software Engineer', expected: Specialization.MOBILE },

        // 5. DEVOPS (5)
        { title: 'Senior DevOps Engineer', expected: Specialization.DEVOPS },
        { title: 'Site Reliability Engineer (SRE)', expected: Specialization.DEVOPS },
        { title: 'Cloud Infrastructure Engineer (AWS)', expected: Specialization.DEVOPS },
        { title: 'Platform Engineer (Kubernetes)', expected: Specialization.DEVOPS },
        { title: 'DevOps & CI/CD Specialist', expected: Specialization.DEVOPS },

        // 6. DATA (5)
        { title: 'Lead Data Engineer (Spark / Airflow)', expected: Specialization.DATA },
        { title: 'Senior Data Analyst (SQL / BI)', expected: Specialization.DATA },
        { title: 'Analytics Engineer', expected: Specialization.DATA },
        { title: 'Data Scientist (Machine Learning)', expected: Specialization.DATA },
        { title: 'Big Data & ETL Developer', expected: Specialization.DATA },

        // 7. AI_ENGINEER (5)
        { title: 'Machine Learning Engineer', expected: Specialization.AI_ENGINEER },
        { title: 'Senior AI Developer (PyTorch)', expected: Specialization.AI_ENGINEER },
        { title: 'Deep Learning Research Engineer', expected: Specialization.AI_ENGINEER },
        { title: 'LLM & NLP Specialist', expected: Specialization.AI_ENGINEER },
        { title: 'Computer Vision Engineer', expected: Specialization.AI_ENGINEER },

        // 8. SECURITY (5)
        { title: 'Application Security Engineer (AppSec)', expected: Specialization.SECURITY },
        { title: 'Senior Penetration Tester (Ethical Hacker)', expected: Specialization.SECURITY },
        { title: 'Cybersecurity Analyst (SOC)', expected: Specialization.SECURITY },
        { title: 'Lead Information Security Specialist', expected: Specialization.SECURITY },
        { title: 'Security Architect', expected: Specialization.SECURITY },

        // 9. QA (5)
        { title: 'Senior QA Automation Engineer', expected: Specialization.QA },
        { title: 'Lead SDET (Software Development Engineer in Test)', expected: Specialization.QA },
        { title: 'Test Automation Specialist (Cypress / Playwright)', expected: Specialization.QA },
        { title: 'QA Engineer (Manual & Automated)', expected: Specialization.QA },
        { title: 'Mobile QA Engineer (Appium)', expected: Specialization.QA },

        // 10. UIUX (5)
        { title: 'Senior UI/UX Designer', expected: Specialization.UIUX },
        { title: 'Lead Product Designer (Figma)', expected: Specialization.UIUX },
        { title: 'User Experience Researcher (UX)', expected: Specialization.UIUX },
        { title: 'UI Designer & Design Systems Specialist', expected: Specialization.UIUX },
        { title: 'Digital Product Designer', expected: Specialization.UIUX },
      ];

      expect(unambiguous50Titles).toHaveLength(50);

      for (const item of unambiguous50Titles) {
        const result = await classifier.classifyWithFallback({ title: item.title }, mockResolver);

        expect(result.primarySpecialization).toBe(item.expected);
        expect(result.confidence).toBe(0.95);
        expect(result.classificationMethod).toBe('RULE_TITLE');
        expect(classifier.isAmbiguous({ title: item.title }, result)).toBe(false);
      }

      // Acceptance criterion verification: mock AI provider was called exactly 0 times
      expect(mockResolver.resolve).toHaveBeenCalledTimes(0);
    });

    it('triggers AI resolution when deterministic rules return UNRESOLVED (Condition 1)', async () => {
      const mockResolver: AmbiguityResolver = {
        resolve: vi.fn().mockResolvedValue({
          specialization: Specialization.DATA,
          confidence: 0.88,
          reasoning: 'Job mentions enterprise data warehousing and analytics.',
        }),
      };

      const ambiguousJob = {
        title: 'Enterprise Technical Specialist Lead',
        description:
          'Coordinate enterprise platform architecture and pipeline integrations across teams.',
      };

      expect(classifier.isAmbiguous(ambiguousJob)).toBe(true);

      const result = await classifier.classifyWithFallback(ambiguousJob, mockResolver);

      expect(mockResolver.resolve).toHaveBeenCalledTimes(1);
      expect(mockResolver.resolve).toHaveBeenCalledWith({
        title: ambiguousJob.title,
        description: ambiguousJob.description,
        skills: undefined,
      });

      expect(result.primarySpecialization).toBe(Specialization.DATA);
      expect(result.confidence).toBe(0.88);
      expect(result.classificationMethod).toBe('AI_FALLBACK');
    });

    it('triggers AI resolution when severe title vs description conflict is detected (Condition 2)', async () => {
      const mockResolver: AmbiguityResolver = {
        resolve: vi.fn().mockResolvedValue({
          specialization: Specialization.FRONTEND,
          confidence: 0.9,
          reasoning:
            'Description is purely frontend React architecture despite mismatched DevOps title.',
        }),
      };

      const conflictingJob = {
        title: 'DevOps Platform Lead',
        description:
          'We are hiring a dedicated React frontend developer to build responsive UI components using Next.js, Redux, Tailwind CSS, and frontend design systems. No infrastructure work.',
      };

      // Conflict between title rule (DevOps) and description rule (Frontend)
      expect(classifier.isAmbiguous(conflictingJob)).toBe(true);

      const result = await classifier.classifyWithFallback(conflictingJob, mockResolver);

      expect(mockResolver.resolve).toHaveBeenCalledTimes(1);
      expect(result.primarySpecialization).toBe(Specialization.FRONTEND);
      expect(result.classificationMethod).toBe('AI_FALLBACK');
    });

    it('prohibits AI invocation for excluded non-technical positions', async () => {
      const mockResolver: AmbiguityResolver = {
        resolve: vi.fn(),
      };

      const excludedJobs = [
        { title: 'QA Recruitment Consultant' },
        { title: 'Software Sales Account Executive' },
        { title: 'DevOps Sales Manager' },
        { title: 'Technical Recruiter' },
      ];

      for (const job of excludedJobs) {
        expect(classifier.isAmbiguous(job)).toBe(false);
        const result = await classifier.classifyWithFallback(job, mockResolver);
        expect(result.isExcluded).toBe(true);
        expect(result.classificationMethod).toBe('NEGATIVE_EXCLUSION');
      }

      expect(mockResolver.resolve).toHaveBeenCalledTimes(0);
    });

    it('gracefully degrades on AI outage / resolver exception without throwing', async () => {
      const failingResolver: AmbiguityResolver = {
        resolve: vi.fn().mockRejectedValue(new Error('Gemini API 503: Service Unavailable')),
      };

      const ambiguousJob = {
        title: 'Strategic Project Lead',
        description: 'Drive high-impact initiatives.',
      };

      expect(classifier.isAmbiguous(ambiguousJob)).toBe(true);

      // Should complete safely with zero unhandled exceptions
      const result = await classifier.classifyWithFallback(ambiguousJob, failingResolver);

      expect(failingResolver.resolve).toHaveBeenCalledTimes(1);
      expect(result.classificationMethod).toBe('DEFAULT');
      expect(result.primarySpecialization).toBeNull();
    });

    it('prohibits AI invocation for calculating user-specific match scores', () => {
      // In accordance with TASK-31.1 specification, candidate match ranking must strictly
      // use deterministic heuristics (Primary specialization +50, Level +15, Region +15)
      // and never invoke AI providers.
      expect(classifier.isAmbiguous({ title: 'Senior Backend Engineer' })).toBe(false);
      expect(classifier.isAmbiguous({ title: 'Flutter Developer' })).toBe(false);
    });
  });

  describe('TASK-31.2: Gemini Provider Integration with Zod Schema Validation (#95)', () => {
    it('successfully parses and validates valid Gemini JSON response with Zod schema (Test Spec #95)', async () => {
      const mockGenerateText = vi.fn().mockResolvedValue(
        JSON.stringify({
          specialization: 'DEVOPS',
          confidence: 0.92,
          reasoning: 'Role requires managing Kubernetes clusters and CI/CD pipelines.',
        }),
      );

      const mockProvider: TextGenerator = {
        generateText: mockGenerateText,
      };

      const resolver = new GeminiAmbiguityResolver({ provider: mockProvider });

      const result = await resolver.resolve({
        title: 'Platform Infrastructure Lead',
        description: 'Lead our cloud platform operations with Terraform and Helm.',
      });

      expect(mockGenerateText).toHaveBeenCalledTimes(1);
      expect(result.specialization).toBe(Specialization.DEVOPS);
      expect(result.confidence).toBe(0.92);
      expect(result.reasoning).toBe(
        'Role requires managing Kubernetes clusters and CI/CD pipelines.',
      );
    });

    it('unwraps and parses JSON wrapped in markdown code fences', async () => {
      const mockGenerateText = vi
        .fn()
        .mockResolvedValue(
          '```json\n{\n  "specialization": "DATA",\n  "confidence": 0.89,\n  "reasoning": "Strong emphasis on Snowflake and dbt ETL workflows."\n}\n```',
        );

      const mockProvider: TextGenerator = {
        generateText: mockGenerateText,
      };

      const resolver = new GeminiAmbiguityResolver({ provider: mockProvider });

      const result = await resolver.resolve({
        title: 'Modern Data Stack Specialist',
        description: 'Build dbt models and Snowflake data warehouses.',
      });

      expect(result.specialization).toBe(Specialization.DATA);
      expect(result.confidence).toBe(0.89);
      expect(result.reasoning).toContain('Snowflake');
    });

    it('rejects invalid JSON safely without throwing and returns UNRESOLVED (Test Spec #95)', async () => {
      const mockGenerateText = vi
        .fn()
        .mockResolvedValue('Sorry, I could not classify this role because it is not technical.');

      const mockProvider: TextGenerator = {
        generateText: mockGenerateText,
      };

      const resolver = new GeminiAmbiguityResolver({ provider: mockProvider });

      const result = await resolver.resolve({
        title: 'General Coordinator',
        description: 'Coordinate office supplies.',
      });

      expect(result.specialization).toBeNull();
      expect(result.confidence).toBe(0);
      expect(result.reasoning).toBe('Malformed JSON from LLM');
    });

    it('rejects unknown or invalid specialization enums via Zod schema (Test Spec #95)', async () => {
      const mockGenerateText = vi.fn().mockResolvedValue(
        JSON.stringify({
          specialization: 'BLOCKCHAIN_CRYPTO_DEV', // Invalid enum value
          confidence: 0.95,
          reasoning: 'Solidity and smart contract development.',
        }),
      );

      const mockProvider: TextGenerator = {
        generateText: mockGenerateText,
      };

      const resolver = new GeminiAmbiguityResolver({ provider: mockProvider });

      const result = await resolver.resolve({
        title: 'Web3 Lead Engineer',
        description: 'Build smart contracts.',
      });

      expect(result.specialization).toBeNull();
      expect(result.confidence).toBe(0);
      expect(result.reasoning).toContain('Zod validation error');
    });

    it('enforces input constraints (clean title + first 500 chars of description)', async () => {
      const mockGenerateText = vi.fn().mockResolvedValue(
        JSON.stringify({
          specialization: 'BACKEND',
          confidence: 0.85,
          reasoning: 'Extracted backend signals.',
        }),
      );

      const mockProvider: TextGenerator = {
        generateText: mockGenerateText,
      };

      const resolver = new GeminiAmbiguityResolver({ provider: mockProvider });

      const veryLongDescription = 'a'.repeat(2000);
      await resolver.resolve({
        title: '   Senior Cloud Backend Engineer   ',
        description: veryLongDescription,
      });

      expect(mockGenerateText).toHaveBeenCalledTimes(1);
      const prompt = mockGenerateText.mock.calls[0][0];

      // Title should be trimmed
      expect(prompt).toContain('Job Title: Senior Cloud Backend Engineer');
      // Description should be truncated to first 500 characters
      expect(prompt).toContain('a'.repeat(500));
      expect(prompt).not.toContain('a'.repeat(501));

      // System instruction must match Issue #95 acceptance criteria
      expect(prompt).toContain(
        'SYSTEM: You are a job specialization classifier. Categorize the role into exactly one of the 10 allowed specializations.',
      );
    });

    it('gracefully handles empty response from Gemini', async () => {
      const mockGenerateText = vi.fn().mockResolvedValue('');

      const mockProvider: TextGenerator = {
        generateText: mockGenerateText,
      };

      const resolver = new GeminiAmbiguityResolver({ provider: mockProvider });

      const result = await resolver.resolve({ title: 'Lead Coordinator' });

      expect(result.specialization).toBeNull();
      expect(result.confidence).toBe(0);
      expect(result.reasoning).toBe('Empty LLM response');
    });

    it('integrates seamlessly with classifyWithFallback in DeterministicJobClassifier', async () => {
      const mockGenerateText = vi.fn().mockResolvedValue(
        JSON.stringify({
          specialization: 'AI_ENGINEER',
          confidence: 0.91,
          reasoning: 'Role involves training neural networks and deploying LLM agents.',
        }),
      );

      const mockProvider: TextGenerator = {
        generateText: mockGenerateText,
      };

      const resolver = new GeminiAmbiguityResolver({ provider: mockProvider });

      const ambiguousJob = {
        title: 'Applied Intelligence Specialist',
        description: 'Researching novel transformer architectures and fine-tuning models.',
      };

      const result = await classifier.classifyWithFallback(ambiguousJob, resolver);

      expect(result.primarySpecialization).toBe(Specialization.AI_ENGINEER);
      expect(result.confidence).toBe(0.91);
      expect(result.classificationMethod).toBe('AI_FALLBACK');
    });
  });

  describe('TASK-30.1: 100-Job Benchmark Fixture Suite (>= 90% Accuracy Acceptance Criterion)', () => {
    interface BenchmarkCase {
      title: string;
      expected: Specialization;
    }

    const BENCHMARK_100_TITLES: BenchmarkCase[] = [
      // 1. BACKEND (10)
      { title: 'Senior Node.js Backend Engineer', expected: Specialization.BACKEND },
      { title: 'Lead Rust Systems Engineer', expected: Specialization.BACKEND },
      { title: 'Golang Developer (Microservices)', expected: Specialization.BACKEND },
      { title: 'Senior Python & Django Developer', expected: Specialization.BACKEND },
      { title: 'C# / .NET Core Web API Engineer', expected: Specialization.BACKEND },
      { title: 'Java Spring Boot Software Engineer', expected: Specialization.BACKEND },
      { title: 'PHP / Laravel Backend Developer', expected: Specialization.BACKEND },
      { title: 'Ruby on Rails Developer', expected: Specialization.BACKEND },
      { title: 'مطور خلفي (Node.js & PostgreSQL)', expected: Specialization.BACKEND },
      { title: 'مهندس برمجيات باك اند (Go / Docker)', expected: Specialization.BACKEND },

      // 2. FRONTEND (10)
      { title: 'Senior React.js Frontend Engineer', expected: Specialization.FRONTEND },
      { title: 'Vue.js Web Application Developer', expected: Specialization.FRONTEND },
      { title: 'Angular 17 Frontend Developer', expected: Specialization.FRONTEND },
      { title: 'Next.js & TypeScript UI Developer', expected: Specialization.FRONTEND },
      { title: 'Lead Frontend Developer (Tailwind CSS)', expected: Specialization.FRONTEND },
      { title: 'Nuxt.js Web Developer', expected: Specialization.FRONTEND },
      { title: 'Svelte & SvelteKit Web Engineer', expected: Specialization.FRONTEND },
      { title: 'مطور واجهات أمامية (React / Redux)', expected: Specialization.FRONTEND },
      { title: 'مهندس واجهات مستخدم (Vue / Tailwind)', expected: Specialization.FRONTEND },
      { title: 'فرونت اند ديفلوبر (Angular)', expected: Specialization.FRONTEND },

      // 3. FULLSTACK (10)
      { title: 'Senior Full Stack Developer (React / Node)', expected: Specialization.FULLSTACK },
      { title: 'Lead Full-Stack Engineer (Next.js & NestJS)', expected: Specialization.FULLSTACK },
      { title: 'Fullstack Web Developer (MERN Stack)', expected: Specialization.FULLSTACK },
      { title: 'MEAN Stack Engineer', expected: Specialization.FULLSTACK },
      { title: 'Staff Full Stack Software Engineer', expected: Specialization.FULLSTACK },
      { title: 'Junior Full-Stack Developer', expected: Specialization.FULLSTACK },
      { title: 'Full Stack JavaScript Developer', expected: Specialization.FULLSTACK },
      { title: 'مطور شامل (Full Stack Developer)', expected: Specialization.FULLSTACK },
      { title: 'مهندس برمجيات فول ستاك', expected: Specialization.FULLSTACK },
      { title: 'مطور ويب شامل (MERN)', expected: Specialization.FULLSTACK },

      // 4. MOBILE (10)
      { title: 'Senior Flutter Mobile Developer', expected: Specialization.MOBILE },
      { title: 'Lead React Native Engineer', expected: Specialization.MOBILE },
      { title: 'Native iOS Developer (Swift & SwiftUI)', expected: Specialization.MOBILE },
      { title: 'Android Application Engineer (Kotlin)', expected: Specialization.MOBILE },
      { title: 'Cross-Platform Mobile Engineer (Flutter)', expected: Specialization.MOBILE },
      { title: 'Staff iOS Mobile Engineer', expected: Specialization.MOBILE },
      { title: 'Junior Android Developer', expected: Specialization.MOBILE },
      { title: 'مطور تطبيقات جوال (Flutter)', expected: Specialization.MOBILE },
      { title: 'مهندس تطبيقات ايفون (iOS / Swift)', expected: Specialization.MOBILE },
      { title: 'مطور تطبيقات موبايل (React Native)', expected: Specialization.MOBILE },

      // 5. DEVOPS (10)
      { title: 'Senior DevOps Engineer (AWS & Kubernetes)', expected: Specialization.DEVOPS },
      { title: 'Lead Site Reliability Engineer (SRE)', expected: Specialization.DEVOPS },
      { title: 'Cloud Infrastructure Engineer (Terraform)', expected: Specialization.DEVOPS },
      { title: 'Platform Engineer (Docker & K8s)', expected: Specialization.DEVOPS },
      { title: 'DevOps & CI/CD Automation Specialist', expected: Specialization.DEVOPS },
      { title: 'Senior Systems Administrator (SysAdmin)', expected: Specialization.DEVOPS },
      { title: 'Cloud Architect & DevOps Consultant', expected: Specialization.DEVOPS },
      { title: 'مهندس سحابي (Cloud & DevOps)', expected: Specialization.DEVOPS },
      { title: 'مهندس بنية تحتية سحابية (Kubernetes)', expected: Specialization.DEVOPS },
      { title: 'ديف اوبس انجنير (AWS / Terraform)', expected: Specialization.DEVOPS },

      // 6. UIUX (10)
      { title: 'Senior UI/UX Designer', expected: Specialization.UIUX },
      { title: 'Lead Product Designer (Figma)', expected: Specialization.UIUX },
      { title: 'UX/UI Designer & Prototyper', expected: Specialization.UIUX },
      { title: 'User Experience Researcher & Designer', expected: Specialization.UIUX },
      { title: 'Visual UI Designer (Design Systems)', expected: Specialization.UIUX },
      { title: 'Interaction Designer (Web & Mobile)', expected: Specialization.UIUX },
      { title: 'Staff Product Designer (UX/UI)', expected: Specialization.UIUX },
      { title: 'مصمم واجهات وتجربة المستخدم (UI/UX)', expected: Specialization.UIUX },
      { title: 'مصمم منتجات رقمية (Figma / UI)', expected: Specialization.UIUX },
      { title: 'أخصائي تجربة المستخدم (UX Designer)', expected: Specialization.UIUX },

      // 7. DATA (10)
      { title: 'Senior Data Engineer (Spark & Airflow)', expected: Specialization.DATA },
      { title: 'Lead Data Analyst (Tableau & Power BI)', expected: Specialization.DATA },
      { title: 'Data Scientist (Predictive Analytics)', expected: Specialization.DATA },
      { title: 'Business Intelligence (BI) Engineer', expected: Specialization.DATA },
      { title: 'Analytics Engineer (dbt & Snowflake)', expected: Specialization.DATA },
      { title: 'Senior SQL Database Developer', expected: Specialization.DATA },
      { title: 'ETL Data Pipeline Engineer', expected: Specialization.DATA },
      { title: 'مهندس بيانات ضخمة (Big Data)', expected: Specialization.DATA },
      { title: 'محلل بيانات أول (Data Analyst)', expected: Specialization.DATA },
      { title: 'أخصائي علم البيانات والذكاء التجاري', expected: Specialization.DATA },

      // 8. QA (10)
      { title: 'Senior QA Automation Engineer (Playwright)', expected: Specialization.QA },
      { title: 'Lead Software Development Engineer in Test (SDET)', expected: Specialization.QA },
      { title: 'Quality Assurance Specialist (Cypress)', expected: Specialization.QA },
      { title: 'Manual & Automation Test Engineer', expected: Specialization.QA },
      { title: 'Senior Selenium Automation Tester', expected: Specialization.QA },
      { title: 'Mobile QA Engineer (Appium)', expected: Specialization.QA },
      { title: 'Performance & QC Test Engineer', expected: Specialization.QA },
      { title: 'مهندس فحص جودة البرمجيات (QA Engineer)', expected: Specialization.QA },
      { title: 'فاحص برمجيات آلي (Test Automation)', expected: Specialization.QA },
      { title: 'أخصائي ضمان الجودة (Software Testing)', expected: Specialization.QA },

      // 9. SECURITY (10)
      { title: 'Senior Cybersecurity Engineer', expected: Specialization.SECURITY },
      { title: 'Lead Information Security Analyst (InfoSec)', expected: Specialization.SECURITY },
      { title: 'Application Security Engineer (AppSec)', expected: Specialization.SECURITY },
      { title: 'Penetration Tester (Ethical Hacker)', expected: Specialization.SECURITY },
      { title: 'SOC Analyst (Level 2)', expected: Specialization.SECURITY },
      { title: 'Cloud Security Engineer (SIEM / OWASP)', expected: Specialization.SECURITY },
      { title: 'Vulnerability Assessment & Pentester', expected: Specialization.SECURITY },
      { title: 'مهندس أمن سيبراني (Cybersecurity)', expected: Specialization.SECURITY },
      { title: 'محلل أمن معلومات (InfoSec Analyst)', expected: Specialization.SECURITY },
      { title: 'مختبر اختراق أمني (Penetration Tester)', expected: Specialization.SECURITY },

      // 10. AI_ENGINEER (10)
      { title: 'Senior AI Engineer (LLMs & Generative AI)', expected: Specialization.AI_ENGINEER },
      { title: 'Lead Machine Learning Engineer (MLOps)', expected: Specialization.AI_ENGINEER },
      { title: 'Deep Learning & Computer Vision Scientist', expected: Specialization.AI_ENGINEER },
      { title: 'Natural Language Processing (NLP) Engineer', expected: Specialization.AI_ENGINEER },
      { title: 'AI Developer (LangChain & PyTorch)', expected: Specialization.AI_ENGINEER },
      { title: 'Prompt Engineer & LLM Specialist', expected: Specialization.AI_ENGINEER },
      { title: 'Artificial Intelligence Research Engineer', expected: Specialization.AI_ENGINEER },
      { title: 'مهندس ذكاء اصطناعي (AI Engineer)', expected: Specialization.AI_ENGINEER },
      { title: 'مهندس تعلم الآلة (Machine Learning)', expected: Specialization.AI_ENGINEER },
      { title: 'مطور نماذج لغوية (LLM & GenAI Developer)', expected: Specialization.AI_ENGINEER },
    ];

    it('verifies exact benchmark suite contains 100 job titles', () => {
      expect(BENCHMARK_100_TITLES.length).toBe(100);
    });

    it('achieves >= 90% accuracy on the 100 benchmark job titles', () => {
      let correctMatches = 0;
      const failedMatches: Array<{
        title: string;
        expected: Specialization;
        actual: Specialization | null;
      }> = [];

      for (const item of BENCHMARK_100_TITLES) {
        const result = classifier.classifyTitle(item.title);
        const actual = result?.primarySpecialization ?? null;

        if (actual === item.expected) {
          correctMatches++;
        } else {
          failedMatches.push({ title: item.title, expected: item.expected, actual });
        }
      }

      const accuracyPercentage = (correctMatches / BENCHMARK_100_TITLES.length) * 100;

      if (failedMatches.length > 0) {
        console.warn(`Failed benchmark cases (${failedMatches.length}):`, failedMatches);
      }

      expect(accuracyPercentage).toBeGreaterThanOrEqual(90);
      expect(accuracyPercentage).toBe(100);
    });
  });

  describe('TASK-33.1: 4-Tier Scope Categorization (WORLDWIDE, REGION, COUNTRY, UNKNOWN) (#99)', () => {
    // Acceptance Test Specs from Issue #99
    it('classifies "Remote Frontend Engineer (Must reside in Germany)" as COUNTRY (DE) (Test Spec #99)', () => {
      const result = classifier.classify({
        title: 'Remote Frontend Engineer (Must reside in Germany)',
      });

      expect(result.remoteScope).toBe(RemoteScope.COUNTRY);
      expect(result.country).toBe('DE');
      expect(result.remoteScopeEvidence).toContain('DE');
    });

    it('classifies "Remote Node.js Developer (Worldwide / Work from anywhere)" as WORLDWIDE (Test Spec #99)', () => {
      const result = classifier.classify({
        title: 'Remote Node.js Developer (Worldwide / Work from anywhere)',
      });

      expect(result.remoteScope).toBe(RemoteScope.WORLDWIDE);
      expect(result.country).toBeNull();
      expect(result.remoteScopeEvidence).toContain('Worldwide');
    });

    describe('Country Restriction Parsing (ISO-2 Mappings)', () => {
      it.each([
        ['Remote Fullstack Engineer - USA only', RemoteScope.COUNTRY, 'US'],
        ['Senior Backend Developer (Must be based in Egypt)', RemoteScope.COUNTRY, 'EG'],
        ['DevOps Engineer (UK residents only)', RemoteScope.COUNTRY, 'GB'],
        ['QA Engineer (Based in Canada)', RemoteScope.COUNTRY, 'CA'],
        ['Cloud Engineer (Must reside in France)', RemoteScope.COUNTRY, 'FR'],
        ['Fullstack Developer (Based in Netherlands)', RemoteScope.COUNTRY, 'NL'],
        ['مطور واجهات عن بعد - السعودية فقط', RemoteScope.COUNTRY, 'SA'],
        ['مهندس برمجيات (يشترط الإقامة في الإمارات)', RemoteScope.COUNTRY, 'AE'],
        ['مبرمج بايثون (للمقيمين في الأردن)', RemoteScope.COUNTRY, 'JO'],
        ['فاحص جودة برمجيات (داخل مصر فقط)', RemoteScope.COUNTRY, 'EG'],
      ])('classifies "%s" as scope %s with country %s', (title, expectedScope, expectedCountry) => {
        const result = classifier.classify({ title });
        expect(result.remoteScope).toBe(expectedScope);
        expect(result.country).toBe(expectedCountry);
      });
    });

    describe('Regional Scope Parsing', () => {
      it.each([
        ['Mobile Developer (MENA Region)', RemoteScope.REGION],
        ['Data Analyst (Europe / EU remote)', RemoteScope.REGION],
        ['Cloud Architect (LATAM remote)', RemoteScope.REGION],
        ['Site Reliability Engineer (GCC Remote)', RemoteScope.REGION],
        ['مطور تطبيقات (الشرق الأوسط والخليج)', RemoteScope.REGION],
        ['مهندس بيانات (شمال إفريقيا)', RemoteScope.REGION],
      ])('classifies "%s" as %s', (title, expectedScope) => {
        const result = classifier.classify({ title });
        expect(result.remoteScope).toBe(expectedScope);
      });
    });

    describe('Worldwide Scope & The Golden Rule', () => {
      it.each([
        ['Senior Software Engineer (Work from anywhere)', RemoteScope.WORLDWIDE],
        ['Node.js Developer (Anywhere in the world)', RemoteScope.WORLDWIDE],
        ['Rust Systems Engineer (Global Remote)', RemoteScope.WORLDWIDE],
        ['مبرمج بايثون عن بعد (من أي مكان في العالم)', RemoteScope.WORLDWIDE],
      ])('classifies "%s" as %s with affirmative evidence', (title, expectedScope) => {
        const result = classifier.classify({ title });
        expect(result.remoteScope).toBe(expectedScope);
        expect(result.country).toBeNull();
      });

      it('classifies location "Anywhere" as WORLDWIDE', () => {
        const result = classifier.classify({
          title: 'Fullstack Engineer',
          location: 'Anywhere',
        });
        expect(result.remoteScope).toBe(RemoteScope.WORLDWIDE);
      });

      it('leaves unconstrained remote positions as UNKNOWN without explicit worldwide affirmative evidence', () => {
        const titleRemote = classifier.classify({
          title: 'Senior Backend Developer (Remote)',
        });
        expect(titleRemote.remoteScope).toBe(RemoteScope.UNKNOWN);
        expect(titleRemote.country).toBeNull();

        const locRemote = classifier.classify({
          title: 'Fullstack Engineer',
          location: 'Remote',
        });
        expect(locRemote.remoteScope).toBe(RemoteScope.UNKNOWN);
        expect(locRemote.country).toBeNull();
      });
    });

    describe('Precedence & Contradiction Resolution', () => {
      it('resolves contradiction in favor of geographic restriction over generic remote claim', () => {
        const result = classifier.classify({
          title: 'Remote Software Engineer',
          description:
            'This is a remote position. Candidates must reside in Germany and possess valid EU work permits.',
        });

        // Golden Rule: Geographic restriction strictly overrides generic remote claim
        expect(result.remoteScope).toBe(RemoteScope.COUNTRY);
        expect(result.country).toBe('DE');
        expect(result.remoteScopeEvidence).toContain('DE');
      });

      it('leaves postings without remote evidence or location as UNKNOWN', () => {
        const result = classifier.classify({
          title: 'Senior Software Engineer',
          description: 'Build backend APIs and collaborate with team members on feature roadmaps.',
        });

        expect(result.remoteScope).toBe(RemoteScope.UNKNOWN);
        expect(result.country).toBeNull();
      });
    });
  });

  describe('TASK-33.2: Evidence-Based Confidence Scoring & Contradiction Detection (#100)', () => {
    describe('Confidence Scoring Calibration', () => {
      it('assigns high confidence (0.95) for explicit country in title', () => {
        const result = classifier.classify({
          title: 'Backend Engineer (Remote - USA only)',
        });
        expect(result.remoteScope).toBe(RemoteScope.COUNTRY);
        expect(result.country).toBe('US');
        expect(result.remoteConfidence).toBe(0.95);
      });

      it('assigns high confidence (0.95) for structured country metadata', () => {
        const result = classifier.classify({
          title: 'Fullstack Engineer',
          country: 'EG',
        });
        expect(result.remoteScope).toBe(RemoteScope.COUNTRY);
        expect(result.country).toBe('EG');
        expect(result.remoteConfidence).toBe(0.95);
      });

      it('assigns 0.85 confidence for country restriction in description only', () => {
        const result = classifier.classify({
          title: 'Senior DevOps Specialist',
          description: 'Great team and culture. Candidates must reside in Germany.',
        });
        expect(result.remoteScope).toBe(RemoteScope.COUNTRY);
        expect(result.country).toBe('DE');
        expect(result.remoteConfidence).toBe(0.85);
      });

      it('assigns 0.95 confidence for affirmative worldwide in title', () => {
        const result = classifier.classify({
          title: 'Site Reliability Engineer (Work from anywhere)',
        });
        expect(result.remoteScope).toBe(RemoteScope.WORLDWIDE);
        expect(result.remoteConfidence).toBe(0.95);
      });

      it('assigns 0.85 confidence for affirmative worldwide in description', () => {
        const result = classifier.classify({
          title: 'Senior Cloud Engineer',
          description: 'Our company is 100% remote. You can work anywhere in the world.',
        });
        expect(result.remoteScope).toBe(RemoteScope.WORLDWIDE);
        expect(result.remoteConfidence).toBe(0.85);
      });

      it('assigns 0.0 confidence when remote scope is UNKNOWN', () => {
        const result = classifier.classify({
          title: 'Java Developer',
          description: 'Responsible for backend services and spring boot components.',
        });
        expect(result.remoteScope).toBe(RemoteScope.UNKNOWN);
        expect(result.remoteConfidence).toBe(0.0);
      });
    });

    describe('Contradiction Detection & Arbitration', () => {
      it('detects contradiction and overrides generic "Remote" with Country constraint (Test Spec #100)', () => {
        const directResult = remoteScopeClassifier.classify({
          title: 'Remote Senior Python Developer',
          description:
            'This is a remote role. However, candidates must reside in Germany for payroll compliance.',
        });

        expect(directResult.scope).toBe(RemoteScope.COUNTRY);
        expect(directResult.country).toBe('DE');
        expect(directResult.hasContradiction).toBe(true);
        expect(directResult.evidence).toContain('Contradiction resolved');
      });

      it('detects contradiction when title says Worldwide but description restricts to MENA region', () => {
        const directResult = remoteScopeClassifier.classify({
          title: 'Worldwide Frontend Engineer',
          description: 'We are hiring across the MENA region only.',
        });

        expect(directResult.scope).toBe(RemoteScope.REGION);
        expect(directResult.hasContradiction).toBe(true);
        expect(directResult.evidence).toContain('Contradiction resolved');
      });

      it('detects contradiction when location is Anywhere but description specifies UK only', () => {
        const directResult = remoteScopeClassifier.classify({
          title: 'Security Analyst',
          location: 'Anywhere',
          description: 'Notice: Only for residents of United Kingdom.',
        });

        expect(directResult.scope).toBe(RemoteScope.COUNTRY);
        expect(directResult.country).toBe('GB');
        expect(directResult.hasContradiction).toBe(true);
      });

      it('marks hasContradiction false when title and constraints are aligned', () => {
        const directResult = remoteScopeClassifier.classify({
          title: 'Frontend Engineer (Work from anywhere)',
          description: 'Join our fully global remote team!',
        });

        expect(directResult.scope).toBe(RemoteScope.WORLDWIDE);
        expect(directResult.hasContradiction).toBe(false);
      });
    });
  });

  describe('Remote Scope Resolution', () => {
    it('detects Worldwide remote scope from explicit keywords', () => {
      const result = classifier.classify({
        title: 'Software Engineer (Worldwide Remote)',
        location: 'Anywhere',
      });

      expect(result.remoteScope).toBe(RemoteScope.WORLDWIDE);
    });

    it('detects Region remote scope for MENA / GCC / Arab regions', () => {
      const result = classifier.classify({
        title: 'Backend Engineer',
        location: 'MENA Region (Remote)',
      });

      expect(result.remoteScope).toBe(RemoteScope.REGION);
    });

    it('detects Country remote scope when country or city is specified', () => {
      const result = classifier.classify({
        title: 'Frontend Developer',
        country: 'Egypt',
        location: 'Cairo, Egypt',
      });

      expect(result.remoteScope).toBe(RemoteScope.COUNTRY);
    });

    it('leaves remote positions without geographic restrictions or affirmative evidence as UNKNOWN', () => {
      const result = classifier.classify({
        title: 'Fullstack Developer',
        remote: true,
      });

      expect(result.remoteScope).toBe(RemoteScope.UNKNOWN);
    });
  });

  describe('TASK-32.1: Seniority Heuristic Engine (Junior, Mid, Senior, Unknown) (#97)', () => {
    // Acceptance Test Specs from Issue #97
    it('classifies "Lead Software Architect" as SENIOR (Test Spec #97)', () => {
      const result = classifier.classify({
        title: 'Lead Software Architect',
      });
      expect(result.experienceLevel).toBe(ExperienceLevel.SENIOR);
    });

    it('classifies "Entry Level Python Developer" as JUNIOR (Test Spec #97)', () => {
      const result = classifier.classify({
        title: 'Entry Level Python Developer',
      });
      expect(result.experienceLevel).toBe(ExperienceLevel.JUNIOR);
    });

    describe('English Seniority Title Tokens', () => {
      it.each([
        ['Senior Backend Engineer', ExperienceLevel.SENIOR],
        ['Sr. Fullstack Developer', ExperienceLevel.SENIOR],
        ['Staff Site Reliability Engineer', ExperienceLevel.SENIOR],
        ['Principal Cloud Architect', ExperienceLevel.SENIOR],
        ['Lead Backend Engineer', ExperienceLevel.SENIOR],
        ['Tech Lead - Mobile Apps', ExperienceLevel.SENIOR],
        ['Team Lead / Senior QA Engineer', ExperienceLevel.SENIOR],
        ['Expert Data Scientist', ExperienceLevel.SENIOR],
        ['Junior Frontend Developer', ExperienceLevel.JUNIOR],
        ['Jr. Software Engineer', ExperienceLevel.JUNIOR],
        ['Associate Product Designer', ExperienceLevel.JUNIOR],
        ['Fresh Graduate AI Engineer', ExperienceLevel.JUNIOR],
        ['Software Engineering Intern', ExperienceLevel.INTERN],
        ['QA Automation Trainee', ExperienceLevel.INTERN],
        ['Mid-Level Node.js Developer', ExperienceLevel.MID],
        ['Intermediate Python Engineer', ExperienceLevel.MID],
        ['Medior DevOps Engineer', ExperienceLevel.MID],
      ])('classifies title "%s" as %s', (title, expectedLevel) => {
        const result = classifier.classify({ title });
        expect(result.experienceLevel).toBe(expectedLevel);
      });
    });

    describe('Arabic Seniority Title Tokens', () => {
      it.each([
        ['مطور برمجيات خبير', ExperienceLevel.SENIOR],
        ['مهندس خلفيات أول', ExperienceLevel.SENIOR],
        ['سينيور فرونت إند', ExperienceLevel.SENIOR],
        ['قائد فريق البيانات', ExperienceLevel.SENIOR],
        ['معماري حلول سحابية', ExperienceLevel.SENIOR],
        ['مطور واجهات مبتدئ', ExperienceLevel.JUNIOR],
        ['مهندس حاسوب حديث التخرج', ExperienceLevel.JUNIOR],
        ['متدرب أمن سيبراني', ExperienceLevel.INTERN],
        ['مساعد فاحص جودة برمجيات', ExperienceLevel.JUNIOR],
        ['مطور تطبيقات متوسط الخبرة', ExperienceLevel.MID],
        ['مصمم واجهات متوسط', ExperienceLevel.MID],
      ])('classifies Arabic title "%s" as %s', (title, expectedLevel) => {
        const result = classifier.classify({ title });
        expect(result.experienceLevel).toBe(expectedLevel);
      });
    });

    describe('Years of Experience Extraction Cues', () => {
      it('classifies 5+ years in description as SENIOR when title is generic', () => {
        const result = classifier.classify({
          title: 'Software Engineer',
          description:
            'Looking for an experienced engineer with 5+ years of experience in distributed systems.',
        });
        expect(result.experienceLevel).toBe(ExperienceLevel.SENIOR);
      });

      it('classifies Arabic 5+ years cue as SENIOR', () => {
        const result = classifier.classify({
          title: 'مطور برمجيات',
          description: 'يشترط وجود خبرة +5 سنوات في تطوير تطبيقات الويب.',
        });
        expect(result.experienceLevel).toBe(ExperienceLevel.SENIOR);
      });

      it('classifies 3-5 years range as MID when title is generic', () => {
        const result = classifier.classify({
          title: 'Web Developer',
          description: 'Requires 3-5 years of experience with React and TypeScript.',
        });
        expect(result.experienceLevel).toBe(ExperienceLevel.MID);
      });

      it('classifies 0-2 years range as JUNIOR when title is generic', () => {
        const result = classifier.classify({
          title: 'Node.js Developer',
          description: 'Great opportunity for candidates with 0-2 years experience.',
        });
        expect(result.experienceLevel).toBe(ExperienceLevel.JUNIOR);
      });

      it('classifies "under 2 years" cue as JUNIOR', () => {
        const result = classifier.classify({
          title: 'Fullstack Developer',
          description: 'Suitable for developers with less than 2 years of professional background.',
        });
        expect(result.experienceLevel).toBe(ExperienceLevel.JUNIOR);
      });
    });

    describe('Precedence, Contradiction, and Conservative Fallback', () => {
      it('prioritizes structured experienceLevel from source when provided', () => {
        const result = classifier.classify({
          title: 'Software Engineer',
          experienceLevel: 'SENIOR',
        });
        expect(result.experienceLevel).toBe(ExperienceLevel.SENIOR);
      });

      it('returns UNKNOWN when contradictory seniority tokens are present in title', () => {
        const result = classifier.classify({
          title: 'Junior / Senior Software Engineer',
        });
        expect(result.experienceLevel).toBe(ExperienceLevel.UNKNOWN);
      });

      it('leaves generic titles without seniority cues as UNKNOWN (do not invent certainty)', () => {
        const result = classifier.classify({
          title: 'Python Developer',
          description: 'Build backend APIs and collaborate with team members on feature roadmaps.',
        });
        expect(result.experienceLevel).toBe(ExperienceLevel.UNKNOWN);
      });
    });
  });

  describe('TASK-32.2: Contract & Employment Type Heuristic Engine (#98)', () => {
    // Acceptance Test Spec from Issue #98
    it('classifies "Freelance React Developer - 3 months contract" as CONTRACT (Test Spec #98)', () => {
      const result = classifier.classify({
        title: 'Freelance React Developer - 3 months contract',
      });
      expect(result.workType).toBe(WorkType.CONTRACT);
    });

    describe('English Work Type Title Tokens', () => {
      it.each([
        ['Fullstack Engineer (Contract)', WorkType.CONTRACT],
        ['Freelance Node.js Developer', WorkType.CONTRACT],
        ['Cloud Infrastructure Consultant', WorkType.CONTRACT],
        ['Temporary Python Engineer', WorkType.CONTRACT],
        ['Frontend Developer (6 months contract)', WorkType.CONTRACT],
        ['Project-Based SRE Specialist', WorkType.CONTRACT],
        ['Backend Developer (Part-Time)', WorkType.PART_TIME],
        ['Part-Time UI/UX Designer', WorkType.PART_TIME],
        ['Parttime Mobile Developer', WorkType.PART_TIME],
        ['Software Engineering Intern', WorkType.INTERNSHIP],
        ['AI / Machine Learning Trainee', WorkType.INTERNSHIP],
        ['QA Automation Co-op Student', WorkType.INTERNSHIP],
        ['Senior DevOps Engineer (Full-Time)', WorkType.FULL_TIME],
        ['Permanent Java Developer', WorkType.FULL_TIME],
        ['Direct-Hire Security Engineer', WorkType.FULL_TIME],
      ])('classifies title "%s" as %s', (title, expectedType) => {
        const result = classifier.classify({ title });
        expect(result.workType).toBe(expectedType);
      });
    });

    describe('Arabic Work Type Title Tokens', () => {
      it.each([
        ['مطور برمجيات (عقد مؤقت)', WorkType.CONTRACT],
        ['مبرمج بايثون مستقل', WorkType.CONTRACT],
        ['مهندس سحابي عمل حر', WorkType.CONTRACT],
        ['مطور واجهات فريلانسر', WorkType.CONTRACT],
        ['مطور واجهات دوام جزئي', WorkType.PART_TIME],
        ['فاحص برمجيات عمل جزئي', WorkType.PART_TIME],
        ['متدرب ذكاء اصطناعي', WorkType.INTERNSHIP],
        ['تدريب تعاوني هندسة برمجيات', WorkType.INTERNSHIP],
        ['مهندس نظم دوام كامل', WorkType.FULL_TIME],
        ['مطور خلفيات وظيفة دائمة', WorkType.FULL_TIME],
        ['تفرغ تام مطور تطبيقات', WorkType.FULL_TIME],
      ])('classifies Arabic title "%s" as %s', (title, expectedType) => {
        const result = classifier.classify({ title });
        expect(result.workType).toBe(expectedType);
      });
    });

    describe('Description Work Type Heuristics', () => {
      it('classifies CONTRACT from description when title is generic', () => {
        const result = classifier.classify({
          title: 'React Developer',
          description: 'This is a 6 months contract with potential for extension.',
        });
        expect(result.workType).toBe(WorkType.CONTRACT);
      });

      it('classifies FULL_TIME from description when title is generic', () => {
        const result = classifier.classify({
          title: 'Backend Engineer',
          description: 'Full-time position with comprehensive healthcare and 401k benefits.',
        });
        expect(result.workType).toBe(WorkType.FULL_TIME);
      });

      it('classifies PART_TIME from Arabic description when title is generic', () => {
        const result = classifier.classify({
          title: 'مطور واجهات',
          description: 'الفرصة عبارة عن عمل جزئي بمعدل 20 ساعة أسبوعياً.',
        });
        expect(result.workType).toBe(WorkType.PART_TIME);
      });

      it('classifies INTERNSHIP from description when title is generic', () => {
        const result = classifier.classify({
          title: 'Data Analyst',
          description: 'Summer internship program for university students.',
        });
        expect(result.workType).toBe(WorkType.INTERNSHIP);
      });
    });

    describe('Precedence, Contradiction, and Conservative Fallback', () => {
      it('prioritizes structured workType from source metadata when provided', () => {
        const result = classifier.classify({
          title: 'Software Engineer',
          workType: 'CONTRACT',
        });
        expect(result.workType).toBe(WorkType.CONTRACT);
      });

      it('normalizes source variations (e.g. FREELANCE -> CONTRACT, PERMANENT -> FULL_TIME)', () => {
        expect(classifier.classify({ title: 'Engineer', workType: 'FREELANCE' }).workType).toBe(
          WorkType.CONTRACT,
        );
        expect(classifier.classify({ title: 'Engineer', workType: 'PERMANENT' }).workType).toBe(
          WorkType.FULL_TIME,
        );
      });

      it('returns UNKNOWN when contradictory work type tokens are in title', () => {
        const result = classifier.classify({
          title: 'Full-time / Part-time Software Engineer',
        });
        expect(result.workType).toBe(WorkType.UNKNOWN);
      });

      it('leaves generic titles without work type cues as UNKNOWN (do not invent certainty)', () => {
        const result = classifier.classify({
          title: 'Backend Developer',
          description: 'Build microservices and contribute to architectural decisions.',
        });
        expect(result.workType).toBe(WorkType.UNKNOWN);
      });
    });
  });

  describe('Experience Level and Work Type Resolution', () => {
    it('detects Senior level from title', () => {
      const result = classifier.classify({
        title: 'Senior Software Engineer',
      });

      expect(result.experienceLevel).toBe(ExperienceLevel.SENIOR);
    });

    it('detects Junior / Entry level from title', () => {
      const result = classifier.classify({
        title: 'Junior Web Developer (Fresh Graduate)',
      });

      expect(result.experienceLevel).toBe(ExperienceLevel.JUNIOR);
    });

    it('detects Contract work type from keywords', () => {
      const result = classifier.classify({
        title: 'Backend Developer (Freelance / Contract)',
      });

      expect(result.workType).toBe(WorkType.CONTRACT);
    });

    it('detects Full Time work type as standard default', () => {
      const result = classifier.classify({
        title: 'Backend Developer (Full-Time)',
      });

      expect(result.workType).toBe(WorkType.FULL_TIME);
    });
  });

  describe('TASK-31.3: Graceful Degradation on AI Outage (#96)', () => {
    it('aborts with timeout and returns UNRESOLVED when AI provider exceeds timeoutMs', async () => {
      // Mock provider that hangs/delays
      const hangingProvider = {
        generateText: vi
          .fn()
          .mockImplementation(
            () =>
              new Promise((resolve) =>
                setTimeout(() => resolve('{"specialization":"BACKEND"}'), 100),
              ),
          ),
      };

      const resolver = new GeminiAmbiguityResolver({
        provider: hangingProvider,
        timeoutMs: 25, // 25ms timeout for fast test execution
      });

      const outcome = await resolver.resolve({
        title: 'Technical Solutions Architect Lead',
        description: 'Lead enterprise architecture solutions.',
      });

      expect(outcome.specialization).toBeNull();
      expect(outcome.confidence).toBe(0);
      expect(outcome.reasoning).toContain('timed out');
    });

    it('returns UNRESOLVED on AI provider network errors or invalid keys without throwing', async () => {
      const failingProvider = {
        generateText: vi.fn().mockRejectedValue(new Error('GoogleGenAI: API_KEY_INVALID')),
      };

      const resolver = new GeminiAmbiguityResolver({ provider: failingProvider });

      const outcome = await resolver.resolve({
        title: 'Enterprise Technical Specialist',
      });

      expect(outcome.specialization).toBeNull();
      expect(outcome.confidence).toBe(0);
      expect(outcome.reasoning).toContain('API_KEY_INVALID');
    });

    it('leaves ambiguous jobs as UNRESOLVED when AI fails in classifyWithFallback', async () => {
      const failingResolver: AmbiguityResolver = {
        resolve: vi.fn().mockRejectedValue(new Error('AI Outage 503')),
      };

      const ambiguousJob = {
        title: 'General Technical Coordinator',
        description: 'Coordinate across general business teams.',
      };

      const result = await classifier.classifyWithFallback(ambiguousJob, failingResolver);

      expect(result.primarySpecialization).toBeNull();
      expect(result.confidence).toBe(0);
      expect(result.classificationMethod).toBe('DEFAULT');
    });

    it('keeps deterministic classification intact and unaffected during AI outage', async () => {
      const failingResolver: AmbiguityResolver = {
        resolve: vi.fn().mockRejectedValue(new Error('Total AI Outage')),
      };

      const deterministicJob = {
        title: 'Senior React Frontend Developer',
        skills: ['React', 'TypeScript'],
      };

      const result = await classifier.classifyWithFallback(deterministicJob, failingResolver);

      // AI resolver was NOT even called because title-first deterministic classification was high-confidence
      expect(failingResolver.resolve).toHaveBeenCalledTimes(0);
      expect(result.primarySpecialization).toBe(Specialization.FRONTEND);
      expect(result.confidence).toBe(0.95);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });
  });

  describe('Domain Misclassification Regression & Anti-Signal Traps (TDD RED)', () => {
    it('classifies "Remote Laravel PHP Dev" as BACKEND and never QA even with testing in description', () => {
      const job = {
        title: 'Remote Laravel PHP Dev',
        description:
          'We are seeking a Remote Laravel PHP Dev. You will collaborate with QA testers, write unit testing, ensure quality assurance, and design database schemas with PostgreSQL and Redis.',
        skills: ['PHP', 'Laravel', 'Testing', 'QA'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.classificationMethod).toBe('RULE_TITLE');
      expect(result.confidence).toBeGreaterThanOrEqual(0.95);
      expect(classifier.isAmbiguous(job, result)).toBe(false);
    });

    it('classifies "PHP Developer (Laravel & Symfony)" as BACKEND even when description mentions automated testing and QA standards', () => {
      const job = {
        title: 'PHP Developer (Laravel & Symfony)',
        description:
          'Senior PHP Developer wanted. Maintain high QA standards and participate in automated testing procedures while building RESTful microservices.',
        skills: ['PHP', 'Laravel', 'Symfony'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.classificationMethod).toBe('RULE_TITLE');
      expect(classifier.isAmbiguous(job, result)).toBe(false);
    });

    it('locks role for "Backend Developer (m/w/d) – Vision AI Platform" as BACKEND without being hijacked by AI_ENGINEER', () => {
      const job = {
        title: 'Backend Developer (m/w/d) – Vision AI Platform',
        description:
          'Join our Vision AI team! Our platform utilizes computer vision and deep learning models. Your role is purely backend: designing high-throughput APIs, caching with Redis, and managing PostgreSQL data pipelines.',
        skills: ['Go', 'Python', 'PostgreSQL', 'Docker'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.classificationMethod).toBe('RULE_TITLE');
      expect(result.primarySpecialization).not.toBe(Specialization.AI_ENGINEER);
    });

    it('classifies "Backend Software Developer" as BACKEND despite Docker, Security, SQL, and QA in description', () => {
      const job = {
        title: 'Backend Software Developer',
        description:
          'We need a Backend Software Developer. Responsibilities: containerize with Docker, implement JWT and OAuth security, optimize SQL queries, and coordinate with QA on integration testing.',
        skills: ['Node.js', 'PostgreSQL', 'Docker'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.classificationMethod).toBe('RULE_TITLE');
      expect(result.primarySpecialization).not.toBe(Specialization.DEVOPS);
      expect(result.primarySpecialization).not.toBe(Specialization.SECURITY);
      expect(result.primarySpecialization).not.toBe(Specialization.DATA);
      expect(result.primarySpecialization).not.toBe(Specialization.QA);
    });

    it('classifies Arabic title "مبرمج متخصص في منصة Lovable لإعادة تهيئة موقع قائم" as FRONTEND or FULLSTACK and NEVER QA', () => {
      const job = {
        title: 'مبرمج متخصص في منصة Lovable لإعادة تهيئة موقع قائم',
        description:
          'مطلوب مبرمج ذو خبرة في منصة Lovable وتصميم المواقع التفاعلية لإعادة تهيئة موقع إلكتروني قائم وتحسين الواجهة.',
        skills: ['Lovable', 'JavaScript', 'Web Design'],
      };

      const result = classifier.classify(job);
      expect([Specialization.FRONTEND, Specialization.FULLSTACK]).toContain(
        result.primarySpecialization,
      );
      expect(result.primarySpecialization).not.toBe(Specialization.QA);
    });

    it('classifies "React Developer" as FRONTEND without being stolen by DEVOPS despite Docker & CI/CD in description', () => {
      const job = {
        title: 'React Developer',
        description:
          'Build responsive UI with React and Next.js. Deploy using Docker containers and Gitlab CI/CD pipelines. Work alongside QA for regression test runs.',
        skills: ['React', 'Next.js', 'TypeScript', 'Docker', 'CI/CD'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.FRONTEND);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies dedicated test engineer "Senior SDET / Playwright Automation Engineer" as QA', () => {
      const job = {
        title: 'Senior SDET / Playwright Automation Engineer',
        description:
          'Build robust test automation suites in TypeScript with Playwright and Cypress.',
        skills: ['Playwright', 'Cypress', 'TypeScript'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.QA);
      expect(result.classificationMethod).toBe('RULE_TITLE');
    });

    it('classifies generic "Software Engineer" with exclusive test automation tooling as QA via contextual description', () => {
      const job = {
        title: 'Software Engineer',
        description:
          'Focus purely on automated end-to-end testing with Selenium, Cypress, TestRail, and creating regression test suites across multiple web applications.',
        skills: ['Selenium', 'Cypress', 'TestRail'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.QA);
      expect(result.classificationMethod).toBe('RULE_DESCRIPTION');
    });

    it('classifies "Senior PHP Dev" as BACKEND and never QA even when title uses "Dev" and description mentions testing', () => {
      const job = {
        title: 'Senior PHP Dev',
        description:
          'Join our engineering team. We value automated testing and quality assurance across our deployment pipeline.',
        skills: ['PHP', 'MySQL'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.classificationMethod).toBe('RULE_TITLE');
      expect(result.primarySpecialization).not.toBe(Specialization.QA);
    });

    it('locks role for "Vision AI Platform - Backend Developer" and "AI Platform Backend Engineer" as BACKEND', () => {
      const job = {
        title: 'Vision AI Platform - Backend Developer',
        description: 'Design distributed backend systems for our AI product suite.',
        skills: ['Go', 'PostgreSQL'],
      };

      const result = classifier.classify(job);
      expect(result.primarySpecialization).toBe(Specialization.BACKEND);
      expect(result.classificationMethod).toBe('RULE_TITLE');
      expect(result.primarySpecialization).not.toBe(Specialization.AI_ENGINEER);
    });

    it('accurately distinguishes Kotlin Backend Engineer from Android Kotlin Developer', () => {
      const backendJob = {
        title: 'Kotlin Backend Engineer',
        description:
          'Develop high-performance Spring Boot microservices with Kotlin and PostgreSQL.',
        skills: ['Kotlin', 'Spring Boot'],
      };
      const mobileJob = {
        title: 'Android Kotlin Developer',
        description: 'Build native Android apps using Kotlin, Jetpack Compose, and Coroutines.',
        skills: ['Kotlin', 'Android', 'Jetpack Compose'],
      };

      const backendResult = classifier.classify(backendJob);
      const mobileResult = classifier.classify(mobileJob);

      expect(backendResult.primarySpecialization).toBe(Specialization.BACKEND);
      expect(mobileResult.primarySpecialization).toBe(Specialization.MOBILE);
    });

    it('arbitrates compound and conflicting titles between competing domain qualifiers and platform/infra roles', () => {
      // 1. Data Platform Engineer with data pipeline skills vs kubernetes
      const dataPlatformJob = {
        title: 'Data Platform Engineer',
        description:
          'Build robust data infrastructure, ETL pipelines, Kafka event streaming, Spark jobs, Airflow DAGs and manage deployments on Kubernetes.',
        skills: ['ETL', 'Spark', 'Airflow', 'Kafka', 'Kubernetes'],
      };
      const dataPlatformResult = classifier.classify(dataPlatformJob);
      expect(dataPlatformResult.primarySpecialization).toBe(Specialization.DATA);
      expect(dataPlatformResult.secondarySpecialization).toBe(Specialization.DEVOPS);

      // 2. AI Platform Engineer with LLM/PyTorch skills vs kubernetes
      const aiPlatformJob = {
        title: 'AI Platform Engineer',
        description:
          'Develop scalable infrastructure for model training, PyTorch pipelines, LLM fine-tuning, RAG services on Kubernetes clusters.',
        skills: ['PyTorch', 'LLM', 'RAG', 'Kubernetes'],
      };
      const aiPlatformResult = classifier.classify(aiPlatformJob);
      expect(aiPlatformResult.primarySpecialization).toBe(Specialization.AI_ENGINEER);
      expect(aiPlatformResult.secondarySpecialization).toBe(Specialization.DEVOPS);

      // 3. Security Platform Engineer with AppSec/SIEM vs terraform
      const secPlatformJob = {
        title: 'Security Platform Engineer',
        description:
          'Design secure cloud infrastructure, SIEM monitoring, AppSec automation, Burp Suite vulnerability scans and Terraform provisioning.',
        skills: ['SIEM', 'AppSec', 'Burp Suite', 'Terraform'],
      };
      const secPlatformResult = classifier.classify(secPlatformJob);
      expect(secPlatformResult.primarySpecialization).toBe(Specialization.SECURITY);
      expect(secPlatformResult.secondarySpecialization).toBe(Specialization.DEVOPS);

      // 4. Pure Senior Platform Engineer
      const purePlatformJob = {
        title: 'Senior Platform Engineer',
        description:
          'Maintain Kubernetes clusters, Terraform modules, Helm charts, and CI/CD automation pipelines.',
        skills: ['Kubernetes', 'Terraform', 'CI/CD'],
      };
      const purePlatformResult = classifier.classify(purePlatformJob);
      expect(purePlatformResult.primarySpecialization).toBe(Specialization.DEVOPS);
    });
  });

  describe('Regression: Strict Specialization, Seniority, and RemoteScope Constraints', () => {
    it('classifies Arabic data cleaning and visualization as DATA and does not attach BACKEND as secondary', () => {
      const result = classifier.classify({
        title: 'تنظيف و تحليل بيانات باستخدام بايثون (data cleaning and visualization)',
        description: 'المطلوب تنظيف وتحليل مجموعات بيانات ضخمة وعمل dashboards ورسوم بيانية.',
      });

      expect(result.primarySpecialization).toBe(Specialization.DATA);
      expect(result.secondarySpecialization).not.toBe(Specialization.BACKEND);
    });

    it('classifies Junior Inhouse Consultant Data Engineering as DATA without secondary BACKEND leak', () => {
      const result = classifier.classify({
        title: 'Junior Inhouse Consultant Data Engineering (all genders)',
        description:
          'Join our data platform team building data pipelines with Python, SQL, PostgreSQL, and REST APIs for enterprise reporting.',
      });

      expect(result.primarySpecialization).toBe(Specialization.DATA);
      expect(result.secondarySpecialization).not.toBe(Specialization.BACKEND);
    });

    it('prevents non-backend primary roles (AI_ENGINEER, QA, DEVOPS, SECURITY, UIUX) from leaking BACKEND as secondary merely due to Python/SQL/APIs', () => {
      const roles = [
        {
          title: 'Senior QA Automation Engineer',
          expectedPrimary: Specialization.QA,
          description:
            'Automate test suites using Python, SQL queries for DB validation, and API testing with Postman.',
        },
        {
          title: 'Cloud DevOps Engineer',
          expectedPrimary: Specialization.DEVOPS,
          description:
            'Deploy Kubernetes clusters and automate infrastructure using Python scripts, SQL database migrations, and cloud APIs.',
        },
        {
          title: 'Cybersecurity Threat Analyst',
          expectedPrimary: Specialization.SECURITY,
          description:
            'Analyze security logs, write Python automation scripts, inspect SQL injections, and query security APIs.',
        },
        {
          title: 'Product UI/UX Designer & Prototyper',
          expectedPrimary: Specialization.UIUX,
          description:
            'Design Figma interfaces, build interactive prototypes connecting to backend APIs using basic SQL and Python mock servers.',
        },
      ];

      for (const role of roles) {
        const res = classifier.classify(role);
        expect(res.primarySpecialization).toBe(role.expectedPrimary);
        expect(res.secondarySpecialization).not.toBe(Specialization.BACKEND);
      }
    });

    it('Seniority: evaluates title seniority tokens BEFORE trusting conflicting source field', () => {
      const seniorityClassifierInstance = new SeniorityClassifier();
      const classifiedLevel = seniorityClassifierInstance.classify({
        title: 'Senior Backend Developer',
        experienceLevel: ExperienceLevel.JUNIOR,
      });

      expect(classifiedLevel).toBe(ExperienceLevel.SENIOR);
    });

    it('RemoteScope: does NOT guess WORLDWIDE for generic remote titles with short/empty description and no worldwide keywords', () => {
      const remoteClassifierInstance = new RemoteScopeClassifier();
      const classifiedScope = remoteClassifierInstance.classify({
        title: 'Remote Backend Developer',
        description: '',
      });

      // Must not invent certainty or guess WORLDWIDE without affirmative evidence
      expect(classifiedScope.scope).not.toBe(RemoteScope.WORLDWIDE);
      expect(classifiedScope.scope).toBe(RemoteScope.UNKNOWN);
    });

    it('RemoteScope: maps Baeed regional Arabic label "عن بعد (الوطن العربي)" to REGION', () => {
      const remoteClassifierInstance = new RemoteScopeClassifier();
      const classifiedScope = remoteClassifierInstance.classify({
        title: 'مطور برمجيات',
        location: 'عن بعد (الوطن العربي)',
        description: 'وظيفة عن بعد مخصصة للمطورين في الوطن العربي.',
      });

      expect(classifiedScope.scope).toBe(RemoteScope.REGION);
    });

    it('excludes "Tier III Service Desk Engineer" as non-technical support / IT service desk (NEGATIVE_EXCLUSION)', () => {
      const result = classifier.classify({
        title: 'Tier III Service Desk Engineer',
        skills: ['Windows', 'Active Directory', 'Hardware'],
      });

      expect(result.isExcluded).toBe(true);
      expect(result.classificationMethod).toBe('NEGATIVE_EXCLUSION');
      expect(result.primarySpecialization).toBeNull();
    });
  });

  describe('TASK-58: Specialization Taxonomy Additions (magento & application developer)', () => {
    it('maps magento and Magento Developer titles to Specialization.BACKEND', () => {
      expect(DeterministicJobClassifier.TOKEN_MAP.get('magento')?.spec).toBe(
        Specialization.BACKEND,
      );

      const magentoDev = classifier.classify({ title: 'Senior Magento 2 Developer' });
      expect(magentoDev.primarySpecialization).toBe(Specialization.BACKEND);
      expect(magentoDev.classificationMethod).toBe('RULE_TITLE');

      const magentoSkillOnly = classifier.classify({
        title: 'E-Commerce Software Engineer',
        skills: ['Magento', 'PHP'],
        description:
          'Maintain and scale high-throughput Magento 2 e-commerce backend APIs, PHP server services, MySQL schemas, and checkout integrations.',
      });
      expect(magentoSkillOnly.primarySpecialization).toBe(Specialization.BACKEND);
    });

    it('maps standalone application developer to FULLSTACK while preserving framework specificity', () => {
      expect(DeterministicJobClassifier.TOKEN_MAP.get('application developer')?.spec).toBe(
        Specialization.FULLSTACK,
      );

      const standalone = classifier.classify({ title: 'Senior Application Developer' });
      expect(standalone.primarySpecialization).toBe(Specialization.FULLSTACK);
      expect(standalone.classificationMethod).toBe('RULE_TITLE');

      const vueAppDev = classifier.classify({ title: 'Vue.js Application Developer' });
      expect(vueAppDev.primarySpecialization).toBe(Specialization.FRONTEND);

      const rnAppDev = classifier.classify({ title: 'React Native Application Developer' });
      expect(rnAppDev.primarySpecialization).toBe(Specialization.MOBILE);
    });
  });

  describe('TASK-74.2: Non-Software Title Rejection, QA Software Signal & Boundaries (#315)', () => {
    it('rejects all 27 audited non-software titles from the fixture with explicit exclusionReason and never classifies them into previous wrong specializations', () => {
      expect(AUDITED_NON_TECH_TITLES).toHaveLength(27);

      for (const item of AUDITED_NON_TECH_TITLES) {
        const result = classifier.classify({
          title: item.title,
          company: item.company,
          description: 'Join our cross-functional engineering and software platform team.',
        });

        expect(
          result.isExcluded,
          `Expected "${item.title}" (previously ${item.previousWrongSpecialization}) to be excluded`,
        ).toBe(true);
        expect(result.primarySpecialization).toBeNull();
        expect(result.primarySpecialization).not.toBe(item.previousWrongSpecialization);
        expect(result.exclusionReason && result.exclusionReason.trim().length > 0).toBe(true);
        expect(classifier.isAmbiguous({ title: item.title, company: item.company }, result)).toBe(
          false,
        );
      }
    });

    it('rejects employer-only and fragment titles explicitly at classification', () => {
      const employerOnlyCases = [
        { title: 'GRAIL', company: 'GRAIL' },
        { title: 'Agile Defense', company: 'Agile Defense' },
        { title: 'Loft Orbital Solutions', company: 'Loft Orbital Solutions' },
        { title: 'SecurityCorp', company: 'SecurityCorp' },
        { title: 'AIHealth', company: 'AIHealth' },
        { title: 'Egen' },
        { title: 'Senior' },
      ];

      for (const jobCase of employerOnlyCases) {
        const result = classifier.classify(jobCase);
        expect(result.isExcluded, `Expected "${jobCase.title}" to be rejected`).toBe(true);
        expect(result.primarySpecialization).toBeNull();
        expect(result.exclusionReason && result.exclusionReason.length > 0).toBe(true);
      }
    });

    it('does not match QA on bare "test" or "quality assurance" without an explicit software signal', () => {
      const nonSoftwareQaTitles = [
        'Senior Mechanical Test Engineer',
        'Chemical QA Documentation Specialist',
        'Hardware Test Engineer',
        'Material Quality Assurance Coordinator',
        'Quality Assurance Documentation Lead',
        'Lab Test Specialist',
      ];

      for (const title of nonSoftwareQaTitles) {
        expect(classifier.classifyTitle(title)?.primarySpecialization).not.toBe(Specialization.QA);
        const res = classifier.classify({ title });
        expect(res.primarySpecialization).not.toBe(Specialization.QA);
        expect(res.isExcluded).toBe(true);
      }

      const softwareQaTitles = [
        'Lead SDET',
        'QA Automation Engineer (Playwright)',
        'Software Test Engineer (Selenium)',
        'API Test Automation Engineer',
        'QA Engineer (Manual & Automated)',
      ];

      for (const title of softwareQaTitles) {
        const res = classifier.classify({ title });
        expect(res.isExcluded).toBe(false);
        expect(res.primarySpecialization).toBe(Specialization.QA);
      }
    });

    it('preserves word-boundary safety for java vs javascript, go vs google, C#, C++, .NET, and Node.js', () => {
      const javaRes = classifier.classify({ title: 'Senior Java Backend Engineer' });
      expect(javaRes.primarySpecialization).toBe(Specialization.BACKEND);

      const jsTitleOnly = classifier.classifyTitle('JavaScript Developer');
      expect(jsTitleOnly?.primarySpecialization).not.toBe(Specialization.BACKEND);

      const jsFrontendRes = classifier.classify({
        title: 'Senior JavaScript Frontend Developer',
        skills: ['JavaScript', 'React'],
      });
      expect(jsFrontendRes.primarySpecialization).toBe(Specialization.FRONTEND);

      const goRes = classifier.classify({ title: 'Go Backend Engineer' });
      expect(goRes.primarySpecialization).toBe(Specialization.BACKEND);

      const googleAds = classifier.classify({ title: 'Google Ads Specialist' });
      expect(googleAds.primarySpecialization).not.toBe(Specialization.BACKEND);
      expect(googleAds.isExcluded).toBe(true);

      const dotnetRes = classifier.classify({ title: 'Senior C# / .NET Backend Developer' });
      expect(dotnetRes.primarySpecialization).toBe(Specialization.BACKEND);

      const nodeRes = classifier.classify({ title: 'Node.js Backend Engineer' });
      expect(nodeRes.primarySpecialization).toBe(Specialization.BACKEND);

      const cppSignal = classifier.classify({
        title: 'Senior C++ Developer',
        description: 'Build high-throughput low-latency C++ backend trading engines.',
        skills: ['C++'],
      });
      expect(cppSignal.isExcluded).toBe(false);
    });

    it('routes genuinely ambiguous technical/gray-zone titles to Gemini ambiguity resolver instead of fallback or rejection', async () => {
      const mockResolver: AmbiguityResolver = {
        resolve: vi.fn().mockResolvedValue({
          specialization: Specialization.DEVOPS,
          confidence: 0.89,
          reasoning: 'Platform initiative coordination maps to DevOps engineering.',
        }),
      };

      const ambiguousJob = {
        title: 'Technical Platform Initiative Lead',
        description: 'Drive engineering reliability and deployment governance across squads.',
      };

      const deterministic = classifier.classify(ambiguousJob);
      expect(deterministic.isExcluded).toBe(false);
      expect(classifier.isAmbiguous(ambiguousJob, deterministic)).toBe(true);

      const resolved = await classifier.classifyWithFallback(ambiguousJob, mockResolver);
      expect(mockResolver.resolve).toHaveBeenCalledTimes(1);
      expect(resolved.primarySpecialization).toBe(Specialization.DEVOPS);
      expect(resolved.classificationMethod).toBe('AI_FALLBACK');
    });
  });

  describe('TASK-79.1: AI Title Veto & Extended Non-Software Exclusions (#354)', () => {
    it('adds the real false-positive company blurb phrases to AI_ENGINEER antiSignals', () => {
      const aiRule = SPECIALIZATION_TAXONOMY_RULES.find(
        (rule) => rule.spec === Specialization.AI_ENGINEER,
      );
      expect(aiRule).toBeDefined();
      for (const phrase of [
        'ai-powered company',
        'we use ai',
        'ai-first consultancy',
        'our ai platform',
        'ai research lab',
      ]) {
        expect(aiRule!.antiSignals).toContain(phrase);
      }
    });

    it('vetoes AI_ENGINEER on all 7 audited false positives and falls through cleanly', () => {
      const aiVetoCases = [
        {
          title: 'Cloud Services Software Engineer',
          company: 'NVIDIA',
          skills: ['Go', 'Kubernetes', 'Terraform', 'AWS'],
          description:
            'About NVIDIA: NVIDIA leads AI platform computing and deep learning infrastructure. ' +
            'About the role: Build multi-tenant Kubernetes control planes and Terraform modules.',
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Senior Software Engineer',
          company: 'Defense Systems Corp',
          skills: ['Java', 'Spring Boot', 'PostgreSQL', 'Kafka'],
          description:
            'Company Description: We are an AI-powered company transforming defense with our AI platform. ' +
            'Responsibilities: Design Java and Spring Boot backend APIs and PostgreSQL schemas.',
          expected: Specialization.BACKEND,
        },
        {
          title: 'Senior Software Engineer',
          company: 'GoodShip',
          skills: ['TypeScript', 'Node.js', 'PostgreSQL', 'GraphQL'],
          description:
            'Who we are: GoodShip brings machine learning and LLM insights to freight procurement. ' +
            'What you will do: Architect Node.js backend services and GraphQL APIs.',
          expected: Specialization.BACKEND,
        },
        {
          title: 'Software Engineer I',
          company: 'Smartsheet',
          skills: ['React', 'TypeScript', 'Java', 'REST APIs'],
          description:
            'About Smartsheet: We use AI across our collaborative work management platform. ' +
            'The role: Build interactive React and TypeScript UI components.',
          expected: Specialization.FRONTEND,
        },
        {
          title: 'Sr. Product Engineer Internal Tools',
          company: 'Scale AI',
          skills: ['React', 'Node.js', 'TypeScript', 'PostgreSQL'],
          description:
            'About us: Our AI research lab powers frontier LLM and computer vision evaluations. ' +
            'What you will do: Build internal web apps with React, Node.js, and PostgreSQL.',
          expected: Specialization.FULLSTACK,
        },
        {
          title: 'Staff Developer Authentication Enablement',
          company: '1Password',
          skills: ['OAuth', 'SSO', 'SAML', 'Go', 'Cryptography'],
          description:
            'About 1Password: We are an AI-first consultancy and security leader building an AI platform. ' +
            'Responsibilities: Architect OAuth2, OIDC, SAML authentication workflows and zero-trust security SDKs.',
          expected: Specialization.SECURITY,
        },
        {
          title: 'System Software Engineer',
          company: 'NVIDIA',
          skills: ['C++', 'Rust', 'Linux', 'Distributed Systems'],
          description:
            'About NVIDIA: Join the AI company powering generative AI, NLP, and deep learning. ' +
            'What you will do: Design low-latency Linux kernel drivers, C++ allocators, and backend services.',
          expected: Specialization.BACKEND,
        },
      ];

      for (const tc of aiVetoCases) {
        const res = classifier.classify(tc);
        expect(res.isExcluded).toBe(false);
        expect(res.primarySpecialization).toBe(tc.expected);
      }
    });

    it('never assigns AI_ENGINEER from company-section text even with action verbs, but allows genuine AI responsibility sentences', () => {
      const companyOnly = classifier.classify({
        title: 'Senior Software Engineer',
        company: 'VisionCorp',
        skills: ['TypeScript', 'PostgreSQL', 'Node.js'],
        description:
          'About us: At VisionCorp we build, train, deploy, fine-tune, and ship LLM, PyTorch, and TensorFlow models. ' +
          'Responsibilities: Design TypeScript and Node.js backend REST APIs.',
      });
      expect(companyOnly.primarySpecialization).toBe(Specialization.BACKEND);

      const genuineAi = classifier.classify({
        title: 'Senior Software Engineer',
        company: 'ProductCo',
        skills: ['Python', 'PyTorch', 'LangChain'],
        description:
          'About the role: You will build, fine-tune, evaluate, and deploy LLM pipelines and machine learning inference services with PyTorch.',
      });
      expect(genuineAi.primarySpecialization).toBe(Specialization.AI_ENGINEER);
    });

    it('covers all 15 non-software classes in EXTENDED_NON_SOFTWARE_EXCLUSION_TABLE and excludes all 23 live audit rows', () => {
      const classes = new Set(EXTENDED_NON_SOFTWARE_EXCLUSION_TABLE.map((entry) => entry.class));
      for (const cls of [
        'hse_safety',
        'civil_structural_mechanical_electrical',
        'teaching_instructing',
        'data_annotation_ai_training',
        'helpdesk_desktop_sysadmin',
        'commercial',
        'games_publishing',
        'functional_consulting',
        'marketing',
        'non_software_qa',
        'physical_security',
        'non_engineering_research',
        'enablement_training_leads',
        'hardware_design',
        'vendor_support',
      ]) {
        expect(classes.has(cls), `Missing class ${cls}`).toBe(true);
      }

      expect(TASK79_1_LIVE_NON_SOFTWARE_CASES).toHaveLength(23);
      for (const item of TASK79_1_LIVE_NON_SOFTWARE_CASES) {
        const res = classifier.classify({
          title: item.title,
          company: item.company,
          description: 'Join our growing team.',
        });
        expect(res.isExcluded, `Expected ${item.id} ("${item.title}") to be excluded`).toBe(true);
        expect(res.primarySpecialization).toBeNull();
        expect(res.classificationMethod).toBe('NEGATIVE_EXCLUSION');
      }

      for (const title of [
        'AI Training Specialist (Healthcare)',
        "Children's Coding School Instructor",
        'System Administrator',
        'Helpdesk Engineer',
      ]) {
        const res = classifier.classify({ title });
        expect(res.isExcluded).toBe(true);
        expect(res.primarySpecialization).toBeNull();
      }
    });

    it('enforces word boundaries (qa != Qatar), logs matched term/class, and keeps 30 must-survive software roles classified', () => {
      expect(negativeExclusionMatcher.evaluate('Senior Software Engineer — Qatar').isExcluded).toBe(
        false,
      );
      const qatarRes = classifier.classify({
        title: 'Backend Engineer in Qatar',
        skills: ['Node.js'],
      });
      expect(qatarRes.isExcluded).toBe(false);
      expect(qatarRes.primarySpecialization).toBe(Specialization.BACKEND);

      const infoSpy = vi.spyOn(logger, 'info').mockImplementation(() => logger);
      try {
        const stage = new NegativeExclusionStage();
        const res = stage.execute({
          job: { company: 'Syarah' },
          title: 'IT Helpdesk Specialist',
          normalizedTitle: 'it helpdesk specialist',
        });
        expect(res?.isExcluded).toBe(true);
        expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining('helpdesk_desktop_sysadmin'));
        expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining('helpdesk'));
      } finally {
        infoSpy.mockRestore();
      }

      const mustSurvive: Array<{ title: string; skills?: string[]; expected: Specialization }> = [
        {
          title: 'Partner Engineer, Platform',
          skills: ['Go', 'Kubernetes'],
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Support Engineer, Backend APIs',
          skills: ['Node.js', 'REST APIs'],
          expected: Specialization.BACKEND,
        },
        {
          title: 'Research Engineer, ML',
          skills: ['PyTorch', 'Python'],
          expected: Specialization.AI_ENGINEER,
        },
        {
          title: 'Producer Tools Engineer',
          skills: ['C++', 'Python'],
          description:
            'Build internal C++ and Python asset pipeline tools, backend services, and editor integrations for game production teams.',
          expected: Specialization.BACKEND,
        },
        { title: 'QA Automation Engineer', skills: ['Playwright'], expected: Specialization.QA },
        {
          title: 'Security Engineer, Loss Prevention Platform',
          skills: ['Go', 'AppSec'],
          expected: Specialization.SECURITY,
        },
        {
          title: 'System Administrator / DevOps Engineer',
          skills: ['Terraform'],
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Site Reliability Engineer (System Administrator)',
          skills: ['SRE', 'Linux'],
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Support Engineer, Platform Infrastructure',
          skills: ['Kubernetes'],
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Success Engineer, DevOps & Cloud',
          skills: ['Terraform'],
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Support Engineer, SRE & Observability',
          skills: ['Prometheus'],
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Backend Engineer, Qatar Payment Gateway',
          skills: ['Node.js'],
          expected: Specialization.BACKEND,
        },
        {
          title: 'Senior Fullstack Developer (Qatar Fintech)',
          skills: ['React', 'Node.js'],
          expected: Specialization.FULLSTACK,
        },
        {
          title: 'Salesforce Backend Developer (Apex & APIs)',
          skills: ['Java'],
          expected: Specialization.BACKEND,
        },
        {
          title: 'Marketing Tech Frontend Engineer (React)',
          skills: ['React'],
          expected: Specialization.FRONTEND,
        },
        {
          title: 'Sales Analytics Data Engineer',
          skills: ['dbt', 'Snowflake'],
          expected: Specialization.DATA,
        },
        {
          title: 'Community Platform Fullstack Engineer',
          skills: ['React', 'Node.js'],
          expected: Specialization.FULLSTACK,
        },
        {
          title: 'Publishing Platform Backend Engineer',
          skills: ['Python', 'Django'],
          expected: Specialization.BACKEND,
        },
        {
          title: 'AI Research Scientist (LLM & Deep Learning)',
          skills: ['PyTorch'],
          expected: Specialization.AI_ENGINEER,
        },
        {
          title: 'SDET / Software Test Automation Engineer',
          skills: ['Selenium'],
          expected: Specialization.QA,
        },
        {
          title: 'Mobile QA Automation Engineer (Appium)',
          skills: ['Appium'],
          expected: Specialization.QA,
        },
        {
          title: 'Software Security Engineer (AppSec)',
          skills: ['OWASP'],
          expected: Specialization.SECURITY,
        },
        {
          title: 'Platform Engineer, Developer Enablement',
          skills: ['Kubernetes'],
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Frontend Engineer, SEO & Web Performance',
          skills: ['Next.js'],
          expected: Specialization.FRONTEND,
        },
        {
          title: 'Senior Python Backend Engineer (Training Data Pipeline)',
          skills: ['Python'],
          expected: Specialization.BACKEND,
        },
        {
          title: 'iOS Mobile Developer (Tutoring App)',
          skills: ['Swift'],
          expected: Specialization.MOBILE,
        },
        {
          title: 'Data Platform Engineer (Healthcare Analytics)',
          skills: ['Spark'],
          expected: Specialization.DATA,
        },
        {
          title: 'UI/UX Designer (Design Systems & Figma)',
          skills: ['Figma'],
          expected: Specialization.UIUX,
        },
        {
          title: 'Backend Software Engineer (Customer Support Platform)',
          skills: ['Node.js'],
          expected: Specialization.BACKEND,
        },
        {
          title: 'DevOps & Cloud Security Engineer',
          skills: ['AWS', 'Terraform'],
          expected: Specialization.DEVOPS,
        },
      ];

      expect(mustSurvive).toHaveLength(30);
      for (const item of mustSurvive) {
        const res = classifier.classify({
          title: item.title,
          skills: item.skills,
          description: (item as { description?: string }).description,
        });
        expect(res.isExcluded, `Falsely excluded "${item.title}": ${res.exclusionReason}`).toBe(
          false,
        );
        expect(res.primarySpecialization).toBe(item.expected);
      }
    });
  });

  describe('TASK-79.2: Role vs Company Scoring, Stub Policy, FULLSTACK Real Signal & No-Signal Null Track (#355)', () => {
    it('scores plain descriptions identically when no company block exists, while down-weighting company sections to 0.25x', () => {
      const plainDesc =
        'Build React, TypeScript, Next.js frontend interfaces and reusable component libraries.';
      const baseline = classifier.scoreDescription(plainDesc, 'React TypeScript');
      expect(baseline.get(Specialization.FRONTEND)).toBe(8 * 2 * 3 + 8 * 3 + 8 * 1);

      const withCompanyBlurbs =
        'About us: Our AI platform powers machine learning, deep learning, PyTorch, TensorFlow, LLM, and NLP workflows. ' +
        'About the role: ' +
        plainDesc;
      const splitScores = classifier.scoreDescription(withCompanyBlurbs, 'React TypeScript');

      // Company block contributes 0.25x while role block contributes 1.0x
      const aiScore = splitScores.get(Specialization.AI_ENGINEER) ?? 0;
      const frontendScore = splitScores.get(Specialization.FRONTEND) ?? 0;
      expect(frontendScore).toBe(baseline.get(Specialization.FRONTEND));
      expect(aiScore).toBeLessThan(frontendScore);
      expect(aiScore).toBeGreaterThan(0);

      // Unheaded ~300-char company intro followed by role body
      const unheaded =
        'Acme AI is a global artificial intelligence startup building enterprise machine learning infrastructure and generative AI pipelines for Fortune 500 financial enterprises across Europe and North America today. ' +
        'We pride ourselves on strong engineering culture and deep technical excellence globally. ' +
        plainDesc;
      const unheadedScores = classifier.scoreDescription(unheaded, 'React TypeScript');
      expect(unheadedScores.get(Specialization.FRONTEND)).toBeGreaterThan(
        unheadedScores.get(Specialization.AI_ENGINEER) ?? 0,
      );
    });

    it('keeps correct tracks across 7 company-blurb postings and Arabic section headings', () => {
      const cases = [
        {
          title: 'Cloud Infrastructure Software Engineer',
          skills: ['Terraform', 'Kubernetes', 'AWS'],
          description:
            'About the company: We build cutting-edge generative AI, LLM, and PyTorch research tools. ' +
            'The role: Manage AWS Kubernetes clusters, Terraform modules, and CI/CD infrastructure.',
          expected: Specialization.DEVOPS,
        },
        {
          title: 'Senior Software Engineer',
          skills: ['Java', 'Spring Boot', 'PostgreSQL'],
          description:
            'Company Description: Leading AI and deep learning SaaS platform using NLP and LLMs. ' +
            'Responsibilities: Build resilient Java Spring Boot backend APIs and optimize PostgreSQL.',
          expected: Specialization.BACKEND,
        },
        {
          title: 'Product Software Engineer',
          skills: ['React', 'Next.js', 'TypeScript'],
          description:
            'Who we are: We use machine learning and AI agents to automate sales teams globally. ' +
            'What you will do: Build accessible React, Next.js, and TypeScript web applications.',
          expected: Specialization.FRONTEND,
        },
        {
          title: 'Analytics Platform Software Engineer',
          skills: ['Snowflake', 'dbt', 'Airflow'],
          description:
            'About us: We train LLMs, TensorFlow models, and computer vision systems at scale. ' +
            'What you will do: Architect Snowflake warehouses, dbt models, and Airflow ETL pipelines.',
          expected: Specialization.DATA,
        },
        {
          title: 'Application Security Software Engineer',
          skills: ['OWASP', 'OAuth', 'AppSec'],
          description:
            'Our company: An AI research powerhouse advancing deep learning and transformers. ' +
            'Responsibilities: Lead AppSec threat modeling, OWASP audits, and zero-trust IAM services.',
          expected: Specialization.SECURITY,
        },
        {
          title: 'Client Software Engineer',
          skills: ['Swift', 'iOS', 'Flutter'],
          description:
            'من نحن: شركة تقنية متخصصة في الذكاء الاصطناعي وتعلم الآلة وبناء الشات بوت للمؤسسات. ' +
            'المهام: تطوير تطبيقات iOS و Flutter عالية الأداء للعملاء.',
          expected: Specialization.MOBILE,
        },
        {
          title: 'Release Quality Software Engineer',
          skills: ['Playwright', 'Cypress', 'Selenium'],
          description:
            'عن الشركة: نطور نماذج ذكاء اصطناعي وتعلم عميق لتحليل النصوص. ' +
            'المسؤوليات: بناء منظومة اختبار برمجيات آلي باستخدام Playwright و Cypress و Selenium.',
          expected: Specialization.QA,
        },
      ];

      for (const tc of cases) {
        const res = classifier.classify(tc);
        expect(res.primarySpecialization).toBe(tc.expected);
        expect(res.isExcluded).toBe(false);
      }
    });

    it('enforces <120 char stub policy: qualifier-free stubs return null while explicit domain-qualifier titles classify', () => {
      const qualifierFreeStubs = [
        { title: 'Software Engineer', description: 'Join our fast-growing engineering team.' },
        {
          title: 'Senior Software Developer',
          description: 'React, TypeScript, CSS.',
          skills: ['React', 'TypeScript'],
        },
        {
          title: 'Developer',
          description: 'Build great products with Node.js and SQL.',
          skills: ['Node.js', 'SQL'],
        },
        {
          title: 'Staff Engineer',
          description: 'Short stub under 120 chars.',
          skills: ['Python', 'Django'],
        },
        {
          title: 'QA Engineer',
          description: 'Work closely with product managers on weekly releases.',
        },
      ];

      let classifiedStubs = 0;
      for (const stub of qualifierFreeStubs) {
        const res = classifier.classify(stub);
        expect(
          res.primarySpecialization,
          `Stub "${stub.title}" must stay null under 120-char guard`,
        ).toBeNull();
        expect(res.isExcluded).toBe(false);
        if (res.primarySpecialization) classifiedStubs += 1;
      }
      expect(classifiedStubs).toBe(0);

      const qualifiedStubs: Array<{
        title: string;
        description: string;
        expected: Specialization;
      }> = [
        {
          title: 'Senior Backend Engineer',
          description: 'Short description.',
          expected: Specialization.BACKEND,
        },
        {
          title: 'Frontend Engineer',
          description: 'Short description.',
          expected: Specialization.FRONTEND,
        },
        {
          title: 'Full-Stack Developer',
          description: 'Short description.',
          expected: Specialization.FULLSTACK,
        },
        {
          title: 'Senior Data Engineer',
          description: 'Short description.',
          expected: Specialization.DATA,
        },
        {
          title: 'Security Engineer',
          description: 'Short description.',
          expected: Specialization.SECURITY,
        },
        {
          title: 'iOS Mobile Developer',
          description: 'Short description.',
          expected: Specialization.MOBILE,
        },
        {
          title: 'Flutter Engineer',
          description: 'Short description.',
          expected: Specialization.MOBILE,
        },
        {
          title: 'QA Automation Engineer',
          description: 'Short description.',
          expected: Specialization.QA,
        },
        {
          title: 'Product UI/UX Designer',
          description: 'Short description.',
          expected: Specialization.UIUX,
        },
        {
          title: 'DevOps / SRE Engineer',
          description: 'Short description.',
          expected: Specialization.DEVOPS,
        },
      ];

      for (const stub of qualifiedStubs) {
        const res = classifier.classify(stub);
        expect(res.primarySpecialization).toBe(stub.expected);
        expect(res.isExcluded).toBe(false);
      }

      const mixedTotal = qualifierFreeStubs.length + qualifiedStubs.length;
      const coverage = qualifiedStubs.length / mixedTotal;
      expect(coverage).toBeCloseTo(10 / 15, 4);
    });

    it('requires real signal for FULLSTACK (40 genuine fullstack titles + dual frontend/backend) and returns null for no-signal roles', () => {
      const genuineFullstack40 = [
        'Full Stack Engineer',
        'Senior Fullstack Developer',
        'Full-Stack Software Engineer',
        'Staff Full Stack Web Developer',
        'Junior Fullstack Engineer',
        'Lead Full-Stack Engineer (TypeScript)',
        'MERN Stack Developer',
        'MEAN Stack Software Engineer',
        'Full Stack JavaScript Developer',
        'Full Stack Python & React Engineer',
        'Fullstack TypeScript Engineer',
        'Full Stack Node.js / React Developer',
        'Mid-Level Full Stack Developer',
        'Principal Full-Stack Architect',
        'Founding Full Stack Engineer',
        'Product Full-Stack Engineer',
        'Remote Fullstack Engineer (MERN)',
        'Full Stack Next.js Developer',
        'Full-Stack C# & Angular Developer',
        'Full Stack Ruby on Rails & React Engineer',
        'Fullstack Laravel & Vue.js Developer',
        'Full Stack Java & React Engineer',
        'Full-Stack Go & TypeScript Developer',
        'Full Stack Django & React Developer',
        'Senior Full Stack Cloud Developer',
        'Fullstack Web Application Engineer',
        'Associate Full Stack Developer',
        'Full Stack Ecommerce Developer',
        'Full-Stack Fintech Engineer',
        'Full Stack SaaS Engineer',
        'Lead MERN Stack Engineer',
        'MEAN Stack Web Developer',
        'Fullstack Engineer (Remote)',
        'Full Stack Software Developer (MENA)',
        'مطور فول ستاك',
        'مطور ويب شامل (Full Stack)',
        'مهندس برمجيات فول ستاك',
        'مطور شامل (MERN Stack)',
        'Full-Stack Engineer II',
        'Full Stack Founding Developer',
      ];

      expect(genuineFullstack40).toHaveLength(40);
      for (const title of genuineFullstack40) {
        const res = classifier.classify({
          title,
          description:
            'Design and build end-to-end product features across web UI, backend APIs, and relational databases.',
        });
        expect(res.primarySpecialization, `Expected "${title}" to be FULLSTACK`).toBe(
          Specialization.FULLSTACK,
        );
      }

      // Dual frontend + backend above threshold -> FULLSTACK
      const dualSignal = classifier.classify({
        title: 'Software Engineer',
        skills: ['React', 'Next.js', 'TypeScript', 'Node.js', 'PostgreSQL', 'Express'],
        description:
          'Build interactive React and Next.js TypeScript user interfaces while architecting scalable Node.js, Express, and PostgreSQL backend APIs.',
      });
      expect(dualSignal.primarySpecialization).toBe(Specialization.FULLSTACK);

      // No signal cases -> must stay null, never BACKEND and never FULLSTACK
      const noSignalCases = [
        {
          title: 'QA Engineer',
          description:
            'Collaborate across agile product squads to review upcoming releases, coordinate acceptance milestones, and improve shipping cadence.',
        },
        {
          title: 'Quality Assurance Specialist',
          description:
            'Review software release checklists, partner with engineering leads on staging readiness, and verify sprint tickets.',
        },
        {
          title: 'Software Engineer',
          description:
            'Join our cross-functional product squad to deliver high-impact customer features and collaborate across timezones.',
        },
        {
          title: 'Technical Product Support Specialist',
          description:
            'Work with engineering squads to triage incoming platform questions and document product workflows.',
        },
      ];

      for (const item of noSignalCases) {
        const res = classifier.classify(item);
        expect(res.primarySpecialization).toBeNull();
        expect(res.primarySpecialization).not.toBe(Specialization.BACKEND);
        expect(res.primarySpecialization).not.toBe(Specialization.FULLSTACK);
        expect(res.isExcluded).toBe(false);
      }
    });
  });
});
