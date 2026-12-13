/**
 * The text front end of a voice that a phonemizer reads: language, phonemizer, sentences,
 * and token ids. It does in JavaScript what `TTSVoice.prepare` of Python phoonnx does,
 * and leaves one step to the caller: reading a text into phoneme symbols. That step runs
 * in scriptconv (see `phoonnx/pyodide`).
 */
import { betweenLetters, sentenceTokenize } from "./frontend.js";
import { planLanguage } from "./language.js";
import { applyPhoneticSpellings } from "./spellings.js";
import { symbolsToIds, tokenizerSettings, voiceIdMap } from "./tokenize.js";
import type { TokenizedText, Tokenizer, VoiceConfig } from "./types.js";

/** One call to a phonemizer. Each field names an argument of `phonemize` in `src/python/frontend.py`. */
export interface PhonemizeRequest {
  text: string;
  backend: string;
  alphabet: string;
  model: string | null;
  keepPunctuation: boolean;
  casing: string;
  voiceLang: string;
  lang: string | null;
  phonemizerLang: string | null;
  stageLang: string | null;
  diacritize: boolean | null;
  diacritizerModel: string | null;
}

/** What a voice needs from the phonemizer runtime. */
export interface Phonemizers {
  /** The phoneme symbols of each sentence of `request.text`. */
  phonemize(request: PhonemizeRequest): string[][] | Promise<string[][]>;
  /** `text` in alphabet `source`, as alphabet `target`. */
  convertAlphabet(text: string, source: string, target: string, lang: string): string | Promise<string>;
}

/** Facts about a voice that its config does not hold. */
export interface TextVoiceOptions {
  /** The language of the voice. Defaults to `lang_code` of the config. */
  lang?: string;
  /** The language that the phonemizer reads, when it differs from `lang`. */
  phonemizerLang?: string | null;
  /** A model file of the phonemizer, such as a Vosk dictionary, when the config names none. */
  phonemizerModel?: string | null;
}

// scriptconv `BasePhonemizer.chunk_text` with its default delimiters: ":" and ";" cut before a space or the
// end, "..." and "|" cut unless a digit is beside them, and a ";" between two letters cuts too.
const SPLITTER = /((?:(?<!\d)\.\.\.|\.\.\.(?!\d))|(?:(?<!\d)\||\|(?!\d))|:(?=\s|$)|;(?=\s|$))/;

/** The symbols of each chunk of IPA text, as `_phonemic_chunks` cuts it: one symbol per character. */
export function ipaChunks(text: string): string[][] {
  const chunks: string[] = [];
  for (const sentence of sentenceTokenize(text)) {
    const chars = Array.from(sentence);
    const parts: string[] = [];
    let start = 0;
    chars.forEach((char, i) => {
      if (char === ";" && betweenLetters(chars, i)) {
        parts.push(...chars.slice(start, i).join("").split(SPLITTER), ";");
        start = i + 1;
      }
    });
    parts.push(...chars.slice(start).join("").split(SPLITTER));
    for (let i = 0; i < parts.length; i += 2) chunks.push(parts[i].trim());
  }
  return chunks.filter((chunk) => chunk).map((chunk) => Array.from(chunk));
}

/**
 * The tokenizer of a voice whose config names a phonemizer. It returns the ids of each
 * sentence and the language id, as `TTSVoice.prepare` does.
 *
 * A multi-language voice reads each language with the phonemizer of its
 * `phonemizer_identity_by_lang` entry. Its id 0 takes IPA text, which no phonemizer reads.
 */
export function createTextTokenizer(
  config: VoiceConfig,
  phonemizers: Phonemizers,
  options: TextVoiceOptions = {},
): Tokenizer {
  const voiceLang = options.lang ?? config.lang_code ?? "und";
  const idMap = voiceIdMap(config);
  const settings = tokenizerSettings(config, idMap);
  const alphabet = config.alphabet ?? "ipa";
  const backend = config.phoneme_type ?? "graphemes";

  return async (text, _idMap, tokenizeOptions): Promise<TokenizedText> => {
    const plan = planLanguage(config, voiceLang, tokenizeOptions?.language);
    const spoken = applyPhoneticSpellings(text, voiceLang);
    let sentences: string[][];
    if (plan.ipa) {
      const ipa = alphabet === "ipa" ? spoken : await phonemizers.convertAlphabet(spoken, "ipa", alphabet, voiceLang);
      sentences = ipaChunks(ipa);
    } else {
      sentences = await phonemizers.phonemize({
        text: spoken,
        backend: plan.backend ?? backend,
        alphabet,
        model: config.phonemizer_model || options.phonemizerModel || null,
        keepPunctuation: config.keep_punctuation ?? false,
        casing: config.text_casing ?? "ignore",
        voiceLang,
        lang: plan.backend ? plan.textLang : null,
        phonemizerLang: plan.backend ? plan.phonemizerLang : (options.phonemizerLang ?? config.phonemizer_lang ?? null),
        stageLang: plan.textLang,
        diacritize: config.inference?.add_diacritics ?? null,
        diacritizerModel: config.inference?.diacritizer_model ?? null,
      });
    }
    const ids = sentences.map((symbols) => symbolsToIds(symbols, idMap, settings));
    return { ids: ids.filter((one) => one.length > 0), languageId: plan.languageId };
  };
}
