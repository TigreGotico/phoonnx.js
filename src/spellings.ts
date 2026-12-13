/**
 * The phonetic spellings of Python phoonnx (`phoonnx/locale/<lang>/phonetic_spellings.txt`):
 * words that a voice reads better when they are respelled. phoonnx applies the file of
 * the voice's own language to every text, before it reads the text.
 */
const SPELLINGS: Record<string, Record<string, string>> = {
  ca: { OpenVoiceOS: "oupen vois ou es", mycroft: "maicroft" },
  en: { OpenVoiceOS: "Open Voice O S" },
  gl: { OpenVoiceOS: "oupen vois ou es", mycroft: "maicroft" },
  pt: { OpenVoiceOS: "oupen voice ou s", mycroft: "mái croft" },
};

const escapeRegExp = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `text` with the spellings of the primary language of `lang` applied, each
 * word in any case. A language with no spellings leaves the text as it is.
 */
export function applyPhoneticSpellings(text: string, lang: string): string {
  const table = SPELLINGS[lang.split(/[-_]/)[0].toLowerCase()];
  if (!table) return text;
  let out = text;
  for (const [word, spelling] of Object.entries(table)) {
    const edge = "[\\p{L}\\p{N}_]";
    out = out.replace(new RegExp(`(?<!${edge})${escapeRegExp(word)}(?!${edge})`, "giu"), () => spelling);
  }
  return out;
}
