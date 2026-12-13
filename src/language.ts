/**
 * The language of a text for a voice with a `lang_id_map`, as Python phoonnx's
 * `TTSVoice.prepare` reads it: the language id that the model takes, and the
 * phonemizer that reads the language.
 */
import type { VoiceConfig } from "./types.js";

/** How the tokenizer reads one text. */
export interface LanguagePlan {
  /** The `langid` input of the model, or null for a voice with no `lang_id_map`. */
  languageId: number | null;
  /** The text is IPA already (id 0 of a multi-language voice): no phonemizer reads it. */
  ipa: boolean;
  /** The phoneme type that reads the text, or null for the one of the voice. */
  backend: string | null;
  /** The language of the phonemizer's own entry in `phonemizer_identity_by_lang`. */
  phonemizerLang: string | null;
  /** The language of the text, or null for the language of the voice. */
  textLang: string | null;
}

/** The form in which two language codes of a `lang_id_map` compare. */
const langKey = (code: string) => code.replace(/_/g, "-").toLowerCase();

/** The id of `tag` in `map`: that of its code, or else that of its primary subtag. */
export function langIdFor(map: Record<string, number> | undefined, tag: string | undefined): number | null {
  if (!tag || !map) return null;
  const wanted = langKey(tag);
  for (const key of [wanted, wanted.split("-")[0]]) {
    for (const [name, id] of Object.entries(map)) if (langKey(name) === key) return id;
  }
  return null;
}

/**
 * Plan the reading of a text. `language` is a code of the `lang_id_map` or an id; without it the
 * text is in the language of the voice (`voiceLang`).
 *
 * @throws when `language` is a code that the map of a multi-language voice lacks.
 */
export function planLanguage(
  config: VoiceConfig,
  voiceLang: string,
  language?: string | number,
): LanguagePlan {
  const map = config.lang_id_map ?? {};
  let languageId: number | null = null;
  if (typeof language === "number") {
    languageId = language;
  } else if (typeof language === "string") {
    languageId = langIdFor(map, language);
    if (languageId === null && Object.keys(map).length > 0) {
      throw new Error(
        `the voice has no language "${language}". Its languages are: ${Object.keys(map).sort().join(", ")}`,
      );
    }
  }
  languageId ??= langIdFor(map, voiceLang);

  const plan: LanguagePlan = {
    languageId,
    ipa: false,
    backend: null,
    phonemizerLang: null,
    textLang: typeof language === "string" ? language : null,
  };
  const byLang = config.phonemizer_identity_by_lang ?? {};
  if (Object.keys(byLang).length === 0 || languageId === null) return plan;
  if (languageId === 0) return { ...plan, ipa: true };
  const name = Object.keys(map).find((key) => map[key] === languageId);
  const entry = name === undefined ? undefined : byLang[name];
  if (name === undefined || entry === undefined) return plan;
  return { ...plan, backend: entry.backend, phonemizerLang: entry.lang ?? null, textLang: name };
}
