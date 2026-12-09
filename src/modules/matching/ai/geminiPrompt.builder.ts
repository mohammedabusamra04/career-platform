import type { Job } from '../../jobs/job.types.js';
import type { MatchingInput } from '../matching.types.js';

/**
 * Builds structured prompts for Gemini job matching and job posting analysis.
 */
export class GeminiPromptBuilder {
  /**
   * Builds the strict evidence-based scoring prompt for a single job and user preference pair.
   */
  public buildMatchingPrompt(input: MatchingInput): string {
    return `
You are a highly accurate job matching engine.

Your task is to evaluate how well ONE job posting matches ONE user's career preferences.

IMPORTANT:
- Be strict and evidence-based.
- Do NOT give a high score just because a few keywords match.
- Judge the actual role, required skills, experience level, work type, and remote/location requirements.
- Never invent information.
- If information is missing from the job posting, treat it as unknown, not as a match.
- A job should receive a high score only when its core requirements genuinely fit the user's preferences.

USER PREFERENCES:
${JSON.stringify(input.preferences)}

JOB POSTING:
${JSON.stringify(input.job)}

SCORING RULES:

1. CORE ROLE — most important factor
- Exact target role/domain: strong positive.
- Closely related role: moderate positive.
- Different technical domain: strong negative.
- Completely unrelated role: score should normally be below 30.

Examples:
- Backend Developer <-> Node.js Backend Developer = strong match.
- Backend Developer <-> Full Stack Developer with substantial backend work = possible strong/moderate match.
- Backend Developer <-> Frontend Developer = weak/low match.
- Backend Developer <-> QA Engineer = low match.
- Backend Developer <-> DevOps Engineer = low/moderate only if backend is genuinely part of the role.

2. TECHNICAL SKILLS
- Match the skills that are actually required, not merely mentioned.
- Required/core skills matter much more than optional/nice-to-have skills.
- Exact technologies are stronger matches than vaguely related technologies.
- Missing an important required skill should reduce the score.
- Do not treat two technologies as equivalent unless they are genuinely interchangeable for the role.

Examples:
- User: Node.js + TypeScript
  Job: Node.js + TypeScript + Express = strong match.
- User: Node.js
  Job: Python/Django backend = weak match even though both are backend.
- User: PostgreSQL
  Job: PostgreSQL required = positive.
  Job: PostgreSQL only mentioned as "nice to have" = small positive.

3. EXPERIENCE LEVEL
- Exact level match = strong positive.
- Adjacent level can be acceptable.
- Senior/Lead positions should NOT receive a high score for a Junior user unless the job explicitly accepts junior candidates.
- If the job requires significantly more experience than the user preference, reduce the score.
- Internship can match a user looking for internship/junior opportunities when the role is technically relevant.

4. REMOTE / LOCATION
- If the user requires Remote, the job must explicitly allow remote work.
- Do NOT assume remote because the company is international.
- Do NOT assume remote because the job description does not mention an office.
- If remote eligibility is unclear, treat it as unknown and reduce confidence.
- If the job explicitly excludes the user's location, treat this as a major mismatch.

5. WORK TYPE
- Match full-time, part-time, contract, internship, freelance according to user preferences.
- If the work type conflicts with the user's requirement, reduce the score.

6. LOCATION
- If the user's preference is Worldwide/Remote, a worldwide remote position can match.
- If the job is remote but restricted to countries/regions that exclude the user, this is a mismatch.
- Never assume that "Remote" means worldwide.

7. OVERALL SCORE
Use this interpretation:

90-100 = Excellent match:
Core role matches, important skills match, experience level is appropriate, and remote/location/work-type requirements are satisfied.

75-89 = Strong match:
Core role clearly matches with only minor gaps.

60-74 = Moderate match:
Relevant role but there are meaningful skill, experience, or requirement gaps.

40-59 = Weak/partial match:
Some relevance exists, but important requirements do not match.

20-39 = Poor match:
Major mismatch in role or requirements.

0-19 = Irrelevant:
The job is fundamentally unrelated to the user's target.

IMPORTANT SCORE CONSTRAINTS:
- Do not give 80+ unless the core role clearly matches.
- Do not give 70+ if a major required preference is clearly violated.
- Do not give 60+ to a fundamentally different technical role just because some skills overlap.
- If the job explicitly excludes the user's location, score must be below 30.
- If the job is not remote while the user explicitly requires remote, score must be below 40.
- If the experience requirement is significantly above the user's target level, score should normally be below 60.
- Missing information must never be treated as a positive match.

REASON:
Return a short, factual explanation mentioning the strongest matching factors and the most important mismatch, if any.

Return ONLY valid JSON:

{
  "score": number,
  "reason": "short factual explanation"
}
`;
  }

  /**
   * Builds the structured extraction prompt for analyzing a raw job posting.
   */
  public buildJobAnalysisPrompt(job: Job): string {
    return `
You are a job posting analysis assistant.

Analyze the following job posting and extract structured information.

Job posting:
${JSON.stringify(job)}

Return ONLY valid JSON in this exact format:

{
  "role": "backend",
  "skills": ["Node.js", "TypeScript", "Express.js"],
  "experienceLevel": "junior",
  "workType": "remote",
  "summary": "Short summary of the job"
}

Rules:
- role must be one of:
  "backend", "frontend", "fullstack", "mobile", "devops", "qa", "data", "other"

- experienceLevel must be one of:
  "intern", "junior", "mid", "senior", "lead", "unknown"

- workType must be one of:
  "remote", "hybrid", "on-site", "any"
  ("remote" if fully remote, "hybrid" if partially remote, "on-site" if in-office)

- Extract the important technical skills.

- Keep summary short.

- Do not invent information that is not present in the job posting.
`;
  }
}
