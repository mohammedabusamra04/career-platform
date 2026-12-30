import type { SupportedLanguage } from '../session.js';

export type OnboardingStepId = 'language' | 'specializations' | 'region' | 'experience' | 'summary';

export const ONBOARDING_STEP_SEQUENCE: readonly OnboardingStepId[] = [
  'language',
  'specializations',
  'region',
  'experience',
  'summary',
] as const;

/**
 * Resolves the 1-based display step number dynamically from the active step sequence,
 * keeping prompt numbers consistent when steps are skipped or navigated backward.
 */
export function resolveOnboardingStepNumber(
  step: OnboardingStepId,
  stepSequence: readonly OnboardingStepId[] = ONBOARDING_STEP_SEQUENCE,
): number {
  const activeIdx = stepSequence.indexOf(step);
  if (activeIdx >= 0) {
    return activeIdx + 1;
  }
  const defaultIdx = ONBOARDING_STEP_SEQUENCE.indexOf(step);
  return defaultIdx >= 0 ? defaultIdx + 1 : 1;
}

export function getRegionPromptMessage(
  lang: SupportedLanguage,
  stepSequence: readonly OnboardingStepId[] = ONBOARDING_STEP_SEQUENCE,
): string {
  const stepNumber = resolveOnboardingStepNumber('region', stepSequence);

  if (lang === 'en') {
    return (
      `📍 *Step ${stepNumber}:* Pick your target market scope (Multi-Select):\n\n` +
      `Toggle one or more work markets: Arab Remote, Global Remote (Worldwide/EMEA), and/or Local inside your country.\n` +
      `*(Tap to toggle with ✅, then tap Confirm)*`
    );
  }

  return (
    `📍 *الخطوة ${stepNumber}:* حدد نطاق السوق اللي بتستهدفه (اختيار متعدد):\n\n` +
    `تقدر تختار سوق واحد أو أكثر: عمل عن بُعد في السوق العربي، عمل عن بُعد دولياً/عالمياً، أو فرص محلية داخل بلدك.\n` +
    `*(اضغط للتبديل بعلامة ✅ ثم اضغط تأكيد النطاق)*`
  );
}

export function getCountryPromptMessage(lang: SupportedLanguage = 'ar'): string {
  if (lang === 'en') {
    return (
      `🏳️ *Select Your Target Country:*\n\n` +
      `Since you enabled *Local / Inside My Country*, choose your country below (or type its name / 2-letter ISO code like EG, SA, DE, US):`
    );
  }

  return (
    `🏳️ *اختار بلدك للفرص المحلية:*\n\n` +
    `لأنك اخترت *محلي / داخل بلدي*، حدد الدولة من الأزرار تحت (أو ابعت اسم الدولة / رمزها مثل EG أو SA أو DE):`
  );
}

export function getExperienceStepPromptMessage(
  lang: SupportedLanguage = 'ar',
  stepSequence: readonly OnboardingStepId[] = ONBOARDING_STEP_SEQUENCE,
): string {
  const stepNumber = resolveOnboardingStepNumber('experience', stepSequence);

  if (lang === 'en') {
    return (
      `📊 *Step ${stepNumber}:* Pick your experience level:\n\n` +
      `Select your seniority level to filter and receive opportunities best matched for you.\n` +
      `*(Tap your choice to mark it with a green checkmark ✅, then tap Next)*`
    );
  }

  return (
    `📊 *الخطوة ${stepNumber}:* حدد مستوى خبرتك المهنية:\n\n` +
    `اختار مستواك لتصفية واستلام الوظائف الأنسب لخبرتك في السوق.\n` +
    `*(اضغط على مستواك لتحديده بعلامة الصح الأخضر ✅ ثم اضغط التالي)*`
  );
}
