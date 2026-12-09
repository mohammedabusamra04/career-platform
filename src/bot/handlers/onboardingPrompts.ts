import type { SupportedLanguage } from '../session.js';

export function getRegionPromptMessage(lang: SupportedLanguage): string {
  if (lang === 'en') {
    return (
      `📍 *Step 2:* Pick your target market scope (Multi-Select):\n\n` +
      `Toggle one or more work markets: Arab Remote, Global Remote (Worldwide/EMEA), and/or Local inside your country.\n` +
      `*(Tap to toggle with ✅, then tap Confirm)*`
    );
  }

  return (
    `📍 *الخطوة 2:* حدد نطاق السوق اللي بتستهدفه (اختيار متعدد):\n\n` +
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
