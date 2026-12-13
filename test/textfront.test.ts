/**
 * Tests for the text front end that runs in JavaScript: the language id, the phonemizer of each
 * language, IPA input, sentence cuts, and the ids with their blanks.
 *
 * The expected ids come from outside this code. `iberian_rows.json` holds rows of the
 * holdout of TigreGotico/IberianVITS_dii_o2i (revision 98bbadce): the text, the language,
 * the language id, the phonemes of the trainer and the ids the model trained on.
 * The ids of IPA text and of the tokenizer flags come from Python phoonnx 13.2.1a1
 * (`TTSVoice.prepare` and `TTSTokenizer.tokenize`).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { planLanguage } from "../src/language.ts";
import { applyPhoneticSpellings } from "../src/spellings.ts";
import { createTextTokenizer, ipaChunks, type PhonemizeRequest, type Phonemizers } from "../src/textfront.ts";
import { symbolsToIds, tokenizerSettings } from "../src/tokenize.ts";
import type { IdMap, VoiceConfig } from "../src/types.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const config: VoiceConfig = read("iberian_config.json");
const rows: Array<{ lang: string; lid: number; text: string; phonemes: string; ids: number[] }> =
  read("iberian_rows.json");

/** A phonemizer that records its requests and gives the trainer's phonemes of the row it is asked for. */
function stubPhonemizers() {
  const requests: PhonemizeRequest[] = [];
  const phonemizers: Phonemizers = {
    phonemize(request) {
      requests.push(request);
      const row = rows.find((r) => request.text.startsWith(r.text.slice(0, 12)))!;
      return [Array.from(row.phonemes)];
    },
    convertAlphabet: () => { throw new Error("no conversion expected"); },
  };
  return { requests, phonemizers };
}

for (const row of rows) {
  test(`${row.lang}: the ids and the language id of the holdout row`, async () => {
    const { requests, phonemizers } = stubPhonemizers();
    const tokenize = createTextTokenizer(config, phonemizers);
    const result = await tokenize(row.text, {}, { language: row.lang });
    assert.deepEqual(result, { ids: [row.ids], languageId: row.lid });
    assert.equal(requests.length, 1);
  });
}

test("each language reads with the phonemizer of its own entry", async () => {
  const { requests, phonemizers } = stubPhonemizers();
  const tokenize = createTextTokenizer(config, phonemizers);
  for (const row of rows) await tokenize(row.text, {}, { language: row.lang });
  assert.deepEqual(
    requests.map((r) => [r.backend, r.lang, r.phonemizerLang, r.stageLang]),
    [
      ["tugaphone", "pt-PT", "pt-PT", "pt-PT"],
      ["orthography2ipa", "gl", "gl-ES", "gl"],
      ["orthography2ipa", "eu", "eu", "eu"],
      ["orthography2ipa", "es-CO", "es-419", "es-CO"],
      ["orthography2ipa", "ca-x-valencia", "ca-x-valencia", "ca-x-valencia"],
      ["orthography2ipa", "mwl", "mwl", "mwl"],
    ],
  );
  assert.ok(requests.every((r) => r.alphabet === "ipa" && r.keepPunctuation && r.voiceLang === "pt-PT"));
});

test("no language reads the text in the language of the voice, with its id", async () => {
  const { requests, phonemizers } = stubPhonemizers();
  const row = rows[0];
  const result = await createTextTokenizer(config, phonemizers)(row.text, {});
  assert.deepEqual(result, { ids: [row.ids], languageId: 1 });
  assert.equal(requests[0].backend, "tugaphone");
  assert.equal(requests[0].lang, "pt-PT");
});

test("a language id reads like its code", () => {
  const byCode = planLanguage(config, "pt-PT", "gl");
  assert.deepEqual(planLanguage(config, "pt-PT", 3), byCode);
  assert.equal(byCode.languageId, 3);
  assert.equal(planLanguage(config, "pt-PT", "ES_co").languageId, 5);
  assert.equal(planLanguage(config, "pt-PT", "gl-ES").languageId, 3);
});

test("a code that the map lacks throws, and a code on a voice with no map gives no id", () => {
  assert.throws(() => planLanguage(config, "pt-PT", "xx"), /no language "xx"/);
  const single = { ...config, lang_id_map: undefined, phonemizer_identity_by_lang: undefined };
  assert.deepEqual(planLanguage(single, "pt-PT", "en"), {
    languageId: null, ipa: false, backend: null, phonemizerLang: null, textLang: "en",
  });
  assert.equal(planLanguage(single, "pt-PT", 7).languageId, 7);
});

test("an id with no entry in phonemizer_identity_by_lang uses the phonemizer of the voice", () => {
  const partial = { ...config, phonemizer_identity_by_lang: { gl: config.phonemizer_identity_by_lang!.gl } };
  assert.equal(planLanguage(partial, "pt-PT", "gl").backend, "orthography2ipa");
  assert.equal(planLanguage(partial, "pt-PT", "eu").backend, null);
  assert.equal(planLanguage(partial, "pt-PT", "eu").languageId, 10);
});

const IPA_TEXT = "ˈo ɡɾupo ˈboas. ˈkɾitikas; ˈsew ˈalβum, ˈte";
const IPA_IDS = [
  [1, 0, 120, 0, 27, 0, 3, 0, 66, 0, 92, 0, 33, 0, 28, 0, 27, 0, 3, 0, 120, 0, 15, 0, 27, 0, 14, 0, 31, 0, 10, 0, 2],
  [1, 0, 120, 0, 23, 0, 92, 0, 21, 0, 32, 0, 21, 0, 23, 0, 14, 0, 31, 0, 2],
  [1, 0, 120, 0, 31, 0, 18, 0, 35, 0, 3, 0, 120, 0, 14, 0, 24, 0, 125, 0, 33, 0, 25, 0, 8, 0, 3, 0, 120, 0, 32, 0, 18, 0, 2],
];

for (const language of ["und", 0]) {
  test(`language ${JSON.stringify(language)} takes IPA text and calls no phonemizer`, async () => {
    const phonemizers: Phonemizers = {
      phonemize: () => { throw new Error("no phonemizer expected"); },
      convertAlphabet: () => { throw new Error("no conversion expected"); },
    };
    const result = await createTextTokenizer(config, phonemizers)(IPA_TEXT, {}, { language });
    assert.deepEqual(result, { ids: IPA_IDS, languageId: 0 });
  });
}

test("IPA text cuts at sentence ends, ':' before a space, '...', '|' and ';' between letters", async () => {
  const text = "ˈfoj pjoˈnejɾo no desembolβeˈmento: ˈduŋ... esˈtilo | musiˈkal ke;keˈðow ʃ";
  assert.deepEqual(ipaChunks(text).map((chunk) => chunk.join("")), [
    "ˈfoj pjoˈnejɾo no desembolβeˈmento",
    "ˈduŋ",
    "esˈtilo",
    "musiˈkal ke",
    "keˈðow ʃ",
  ]);
  const phonemizers: Phonemizers = { phonemize: () => [], convertAlphabet: () => text };
  const { ids } = await createTextTokenizer(config, phonemizers)(text, {}, { language: 0 });
  assert.deepEqual(ids, [
    [1, 0, 120, 0, 19, 0, 27, 0, 22, 0, 3, 0, 28, 0, 22, 0, 27, 0, 120, 0, 26, 0, 18, 0, 22, 0, 92, 0, 27, 0, 3, 0, 26, 0, 27, 0, 3,
      0, 17, 0, 18, 0, 31, 0, 18, 0, 25, 0, 15, 0, 27, 0, 24, 0, 125, 0, 18, 0, 120, 0, 25, 0, 18, 0, 26, 0, 32, 0, 27, 0, 2],
    [1, 0, 120, 0, 17, 0, 33, 0, 44, 0, 2],
    [1, 0, 18, 0, 31, 0, 120, 0, 32, 0, 21, 0, 24, 0, 27, 0, 2],
    [1, 0, 25, 0, 33, 0, 31, 0, 21, 0, 120, 0, 23, 0, 14, 0, 24, 0, 3, 0, 23, 0, 18, 0, 2],
    [1, 0, 23, 0, 18, 0, 120, 0, 41, 0, 27, 0, 35, 0, 3, 0, 96, 0, 2],
  ]);
});

test("a digit beside '...' or '|' keeps the text whole", () => {
  assert.deepEqual(ipaChunks("a 1...2 b").map((c) => c.join("")), ["a 1...2 b"]);
  assert.deepEqual(ipaChunks("").map((c) => c.join("")), []);
});

test("a voice whose alphabet is not IPA converts IPA input before it reads it", async () => {
  const calls: unknown[][] = [];
  const phonemizers: Phonemizers = {
    phonemize: () => [],
    convertAlphabet: (text, source, target, lang) => (calls.push([text, source, target, lang]), "ab"),
  };
  const arpa = { ...config, alphabet: "arpa" };
  const { ids } = await createTextTokenizer(arpa, phonemizers)("ˈo", {}, { language: "und" });
  assert.deepEqual(calls, [["ˈo", "ipa", "arpa", "pt-PT"]]);
  assert.equal(ids.length, 1);
});

test("the phonetic spellings of the voice language reach the phonemizer", async () => {
  const seen: string[] = [];
  const phonemizers: Phonemizers = {
    phonemize: (request) => (seen.push(request.text), []),
    convertAlphabet: () => "",
  };
  await createTextTokenizer(config, phonemizers)("O OpenVoiceOS e o mycroft.", {});
  assert.deepEqual(seen, ["O oupen voice ou s e o mái croft."]);
  assert.equal(applyPhoneticSpellings("openvoiceos2 OPENVOICEOS", "pt-BR"), "openvoiceos2 oupen voice ou s");
  assert.equal(applyPhoneticSpellings("OpenVoiceOS", "en-US"), "Open Voice O S");
  assert.equal(applyPhoneticSpellings("OpenVoiceOS", "eu"), "OpenVoiceOS");
});

test("symbols that the map lacks still give the framed ids", async () => {
  const phonemizers: Phonemizers = { phonemize: () => [["☃"]], convertAlphabet: () => "" };
  const { ids } = await createTextTokenizer(config, phonemizers)("a", {});
  assert.deepEqual(ids, [[1, 0, 2]]);
});

// Python phoonnx 13.2.1a1, TTSTokenizer.from_phoonnx_config(...).tokenize(SYMBOLS)
const MAP: IdMap = { _: 0, "^": 1, $: 2, a: 3, b: 4, c: 5, ab: 6, é: [7, 8], e: 9, "́": 10, " ": 11, X: [] };
const SYMBOLS = ["a", " ", "b", "a", "b", "é", "X", "Z", "E", "ĉ"];
const FLAG_CASES: Array<[string, Partial<VoiceConfig>, number[]]> = [
  ["defaults", {}, [1, 0, 3, 0, 11, 0, 4, 0, 6, 0, 7, 0, 8, 0, 9, 0, 2]],
  ["no blank between ids", { add_blank_char: false }, [1, 0, 3, 11, 4, 6, 7, 8, 9, 2]],
  ["no blank at the start", { blank_at_start: false }, [1, 3, 0, 11, 0, 4, 0, 6, 0, 7, 0, 8, 0, 9, 0, 2]],
  ["no blank at the end", { blank_at_end: false }, [1, 0, 3, 0, 11, 0, 4, 0, 6, 0, 7, 0, 8, 0, 9, 2]],
  ["no BOS and EOS", { use_eos_bos: false }, [0, 3, 0, 11, 0, 4, 0, 6, 0, 7, 0, 8, 0, 9, 0]],
  ["no compound folding", { fold_compounds: false }, [1, 0, 3, 0, 11, 0, 4, 0, 3, 0, 4, 0, 7, 0, 8, 0, 9, 0, 2]],
  ["nothing added", { add_blank_char: false, blank_at_start: false, use_eos_bos: false }, [3, 11, 4, 6, 7, 8, 9]],
  ["a start blank only", { add_blank_char: false, use_eos_bos: false }, [0, 3, 11, 4, 6, 7, 8, 9]],
  ["an MMS blank token", { blank: "a", bos: null, eos: null, use_eos_bos: false }, [3, 3, 3, 11, 3, 4, 3, 6, 3, 7, 3, 8, 3, 9, 3]],
];
for (const [name, flags, expected] of FLAG_CASES) {
  test(`the interleave of ${name}`, () => {
    const cfg = { phoneme_id_map: MAP, ...flags } as VoiceConfig;
    assert.deepEqual(symbolsToIds(SYMBOLS, MAP, tokenizerSettings(cfg, MAP)), expected);
  });
}

test("a config with a blank between words has no tokenizer", () => {
  assert.throws(() => tokenizerSettings({ phoneme_id_map: MAP, add_blank_word: true }, MAP), /add_blank_word/);
  assert.throws(() => tokenizerSettings({ phoneme_id_map: MAP, blank_after: ["1"] }, MAP), /blank_after/);
});
