// Only these trusted names can appear in the system prompt. The free-text
// preference travels separately as user data, never as a system instruction.
export const languages = {
  en: "English", nl: "Dutch", de: "German", fr: "French",
  af: "Afrikaans", sq: "Albanian", am: "Amharic", ar: "Arabic", hy: "Armenian",
  az: "Azerbaijani", eu: "Basque", be: "Belarusian", bn: "Bengali", bs: "Bosnian",
  bg: "Bulgarian", ca: "Catalan", "zh-Hans": "Chinese (Simplified)",
  "zh-Hant": "Chinese (Traditional)", hr: "Croatian", cs: "Czech", da: "Danish",
  et: "Estonian", fi: "Finnish", fy: "Frisian", gl: "Galician", ka: "Georgian",
  el: "Greek", gu: "Gujarati", he: "Hebrew", hi: "Hindi", hu: "Hungarian",
  is: "Icelandic", id: "Indonesian", ga: "Irish", it: "Italian", ja: "Japanese",
  kn: "Kannada", kk: "Kazakh", km: "Khmer", ko: "Korean", lv: "Latvian",
  lt: "Lithuanian", mk: "Macedonian", ms: "Malay", ml: "Malayalam", mr: "Marathi",
  ne: "Nepali", no: "Norwegian", fa: "Persian", pl: "Polish", pt: "Portuguese",
  "pt-BR": "Portuguese (Brazil)", pa: "Punjabi", ro: "Romanian", ru: "Russian",
  sr: "Serbian", sk: "Slovak", sl: "Slovenian", so: "Somali", es: "Spanish",
  sw: "Swahili", sv: "Swedish", tl: "Tagalog", ta: "Tamil", te: "Telugu",
  th: "Thai", tr: "Turkish", uk: "Ukrainian", ur: "Urdu", vi: "Vietnamese",
  cy: "Welsh", zu: "Zulu",
} as const;

export const instructionLimit = 500;
export type Preferences = {
  language?: keyof typeof languages;
  personalInstructions?: string;
};

export function readPreferences(input: unknown): Preferences {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Invalid reading preferences.");
  }
  const { language, personalInstructions } = input as Record<string, unknown>;
  if (language !== undefined && (typeof language !== "string" ||
      (language !== "" && !Object.hasOwn(languages, language)))) {
    throw new Error("Select an available output language.");
  }
  if (personalInstructions !== undefined && (typeof personalInstructions !== "string" ||
      personalInstructions.length > instructionLimit)) {
    throw new Error(`Use at most ${instructionLimit} characters for personal instructions.`);
  }
  const instructions = personalInstructions?.trim();
  return {
    ...(language ? { language: language as keyof typeof languages } : {}),
    ...(instructions ? { personalInstructions: instructions } : {}),
  };
}

export function personalized(preferences: Preferences) {
  return Boolean(preferences.language || preferences.personalInstructions);
}
