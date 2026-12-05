import type { SupportedLanguage } from '../session.js';

export function getRegionPromptMessage(lang: SupportedLanguage): string {
  if (lang === 'en') {
    return (
      `📍 *Step 2:* Pick your target market scope:\n\n` +
      `Choose whether you want roles from the Arab/MENA region, global Remote gigs, or both.\n` +
      `*(Tap your choice to mark it with a green checkmark ✅, then tap Next)*`
    );
  }

  return (
    `📍 *الخطوة 2:* حدد نطاق السوق اللي بتستهدفه:\n\n` +
    `اختار إذا حابب توصلك فرص السوق العربي، أو فرص الـ Remote العالمية، أو الاثنين مع بعض.\n` +
    `*(اضغط على خيارك لتحديده بعلامة الصح الأخضر ✅ ثم اضغط التالي)*`
  );
}

export function getExperienceStepPromptMessage(lang: SupportedLanguage = 'ar'): string {
  if (lang === 'en') {
    return (
      `📊 *Step 3:* Pick your experience level:\n\n` +
      `Select your seniority level to filter and receive opportunities best matched for you.\n` +
      `*(Tap your choice to mark it with a green checkmark ✅, then tap Next)*`
    );
  }

  return (
    `📊 *الخطوة 3:* حدد مستوى خبرتك المهنية:\n\n` +
    `اختار مستواك لتصفية واستلام الوظائف الأنسب لخبرتك في السوق.\n` +
    `*(اضغط على مستواك لتحديده بعلامة الصح الأخضر ✅ ثم اضغط التالي)*`
  );
}
