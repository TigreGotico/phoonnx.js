# API reference

<!-- agent-hint
covers: every name that the four entry points export, with its options and return type
source: src/index.ts, src/types.ts, src/voice.ts, src/tokenize.ts, src/audio.ts, src/cache.ts, src/voices.ts, src/espeak.ts, src/pyodide.ts, src/superres.ts
generated: no
verify: npm run build >/dev/null && ! grep -h '^export' dist/index.d.ts dist/voices.d.ts dist/espeak.d.ts dist/pyodide.d.ts | sed 's/^export \(type \)\?{//' | sed 's/}.*//' | tr ',' '\n' | sed 's/.* as //' | tr -d ' ' | grep -vxFf <(grep -o '[A-Za-z_][A-Za-z0-9_]*' docs/api.md | sort -u) | grep .
see: docs/browser.md, docs/node.md, docs/super-resolution.md
-->

This page lists what each entry point of the package exports. The how-to pages show the same functions in working examples.

The package has four entry points. Each one ships as ESM and CommonJS with type declarations:

| Import | Holds |
|---|---|
| `phoonnx` | Voice loading, synthesis, the unicode tokenizer, WAV encoding, super-resolution |
| `phoonnx/voices` | The built-in voice registry |
| `phoonnx/espeak` | The espeak-ng tokenizer. You supply the `espeak-ng` package |
| `phoonnx/pyodide` | The Python text front end and the voice index of Python phoonnx |

## phoonnx

### loadVoice(entry, options?)

`loadVoice` downloads the config and the ONNX model of a `VoiceEntry` from Hugging Face, and creates an onnxruntime-web session. It returns a `Promise<LoadedVoice>`.

```ts
interface LoadVoiceOptions {
  wasmPaths?: string;        // onnxruntime-web WASM base URL. Default: jsDelivr, for the loaded onnxruntime-web version
  numThreads?: number;       // WASM threads. Default 1, which needs no COOP/COEP headers
  onProgress?: (frac: number, label: string) => void;
  hfBase?: string;           // Hugging Face base URL. Default "https://huggingface.co"
  webgpu?: boolean;          // try WebGPU first. Default true
  normalizeAudio?: boolean;  // scale the audio of each model run to a peak of 1. Default true
}
```

With `webgpu: true`, `loadVoice` creates a WebGPU session and runs a short warm-up inference. If the creation or the warm-up fails, it uses the WASM backend. `LoadedVoice.provider` is `"webgpu"` or `"wasm"`.

The downloads go through `fetchCached`. When the runtime has Cache Storage, as a browser has, a second load of the same voice reads the files from the `phoonnx-voices` cache. Node has no Cache Storage, so each load downloads the files again.

### synthesize(voice, text, options?)

`synthesize` turns text into audio. It returns a `Promise<SynthesisResult>`:

```ts
interface SynthesisResult {
  samples: Float32Array;                  // mono PCM in [-1, 1]
  sampleRate: number;
  alignments: PhonemeAlignment[] | null;  // per-phoneme durations, or null
}
```

```ts
interface SynthesizeOptions {
  noiseScale?: number;          // default: the voice config, else 0.667
  lengthScale?: number;         // default: the voice config, else 1.0. A larger value speaks slower
  noiseW?: number;              // default: the voice config, else 0.8
  includeAlignments?: boolean;  // read per-phoneme durations from the second model output
  tokenize?: Tokenizer;         // text to token ids
  superResolution?: boolean;    // upscale to 48 kHz. Default false
  superResolutionModel?: "novasr" | "hifiganbwe" | "lavasr" | "apbwe";  // default "novasr"
  superResolutionOptions?: SuperResolutionOptions;
}
```

`synthesize` picks the tokenizer in this order:

1. `options.tokenize`.
2. `voice.tokenize`, which `loadIndexVoice` sets.
3. `tokenizeUnicode`, when `voice.entry.phonemeType` is `"unicode"`.

For any other voice with no tokenizer, `synthesize` throws an error that names the phoneme type. A tokenizer returns one flat id list, or one id list for each sentence. With a list for each sentence, the model runs once for each sentence, and `synthesize` joins the audio in order. With `normalizeAudio`, each run is scaled to a peak of 1 before the join. If the text gives no token ids, `synthesize` throws `Nothing to synthesize — text produced no phoneme tokens.`

[Audio super-resolution](super-resolution.md) describes the three `superResolution` options.

### synthesizeWav(voice, text, options?)

`synthesizeWav` calls `synthesize` and returns the audio as a WAV `Blob`. It takes the same options.

### encodeWav(samples, sampleRate)

`encodeWav` encodes mono `Float32Array` samples as a 16-bit PCM WAV `Blob` of type `audio/wav`. It clips each sample to [-1, 1].

### tokenizeUnicode(text, idMap, options?)

`tokenizeUnicode` is the tokenizer of the unicode voices. It returns a `Promise<number[][]>`, one id list for each sentence.

The text splits into paragraphs, sentences and clauses with the rules of Python phoonnx. Each clause loses its punctuation. With `options.keepPunctuation: true`, each clause keeps its clause symbol, one of `. ? ! , : ;`.

The sentence split is the split of quebra_frases `sentence_tokenize`. A sentence ends at a space after a sentence mark of any script, such as `.`, `?`, `!`, `।` or `؟`. A Chinese or Japanese mark (`。`, `？`, `！`) ends a sentence with no space after it. A `.` after an abbreviation (`Dr.`, `e.g.`) or after an ordinal before a lowercase word (`3. de maio`) does not end the sentence. Closing quotes and brackets after the mark stay with the sentence (`« Òc ! » E` splits after `»`).

Each NFD codepoint becomes an id from the `phoneme_id_map` of the voice. A character that the map does not hold takes the ids of its decomposition, or the id of its lowercase form. If neither is in the map, the character is dropped. A blank id goes between the ids, and the BOS and EOS ids wrap each list.

Python phoonnx expands numbers, dates and abbreviations into words before this step, and it applies the phonetic spellings of the language. `tokenizeUnicode` does neither, so a text with digits gives other ids than Python phoonnx gives. The voices of `phoonnx/pyodide` run the Python front end, which does both steps.

### keepsPunctuation(config) and flattenIdMap(map)

`keepsPunctuation` reads a voice config as Python phoonnx reads it, and returns whether the voice keeps clause punctuation. `loadVoice` stores the result in `LoadedVoice.keepPunctuation`.

`flattenIdMap` turns a `phoneme_id_map` into an `IdMap`. A Piper config holds `{ "a": [14] }` and a phoonnx config holds `{ "a": 14 }`. Both give `{ a: 14 }`. A list of more than one id stays a list, for example `{ "ç": [16, 140] }`.

### trainedByPiper(config) and voiceIdMap(config)

`trainedByPiper` returns whether Piper trained the voice, as Python phoonnx reads the config. `voiceIdMap` returns the `IdMap` of a voice, and `loadVoice` stores it in `LoadedVoice.idMap`. For a voice that Piper trained, a precomposed symbol takes the ids of its NFD parts that the map holds.

### Lower-level functions

| Function | What it does |
|---|---|
| `createSession(onnxUrl, options?)` | Downloads one ONNX model and creates its session, with the WebGPU and WASM steps of `loadVoice`. Returns `{ session, provider }` |
| `fetchCached(url, onProgress?)` | Fetches a URL into an `ArrayBuffer` through Cache Storage, when the runtime has it |
| `reconstructAlignments(ids, durations, hopLength, idxToChar, blankId, bosId, eosId)` | Folds the durations of the blank, BOS and EOS tokens into the real phonemes. `synthesize` calls it for `includeAlignments` |
| `loadSuperResolution(engine?, options?)` | Builds a `SuperResolution` engine, or returns `null` for an unknown name |
| `availableSuperResolutionEngines()` | Lists the super-resolution engines with their repository and size |

### Types

`phoonnx` also exports the types `VoiceEntry`, `VoiceConfig`, `LoadedVoice`, `LoadVoiceOptions`, `SynthesizeOptions`, `SynthesisResult`, `PhonemeAlignment`, `Tokenizer`, `TokenizerOptions`, `TokenizerResult`, `TokenizedText`, `IdMap`, `IndexVoiceEntry`, `TokenizeOptions`, `SuperResolutionOptions` and `SuperResolutionEngine`, and the class `SuperResolution`.

```ts
type IdMap = Record<string, number | number[]>;

type Tokenizer = (
  text: string,
  idMap: IdMap,
  options?: TokenizerOptions,
) => TokenizerResult | Promise<TokenizerResult>;

interface LoadedVoice {
  entry: VoiceEntry;
  session: ort.InferenceSession;
  config: VoiceConfig;
  idMap: IdMap;                    // the phoneme_id_map as voiceIdMap reads it
  sampleRate: number;
  provider: string;                // "webgpu" or "wasm"
  keepPunctuation?: boolean;
  tokenize?: Tokenizer;            // the voice's own tokenizer, if any
  normalizeAudio?: boolean;
}
```

## phoonnx/voices

`phoonnx/voices` holds the built-in voices as a `VoiceEntry[]`. These are the Miro and Dii voices that TigreGóticoLda trained, and the pt-PT espeak voices Voice 3 and Voice 4:

| Export | Returns |
|---|---|
| `voices` | All built-in voices |
| `getVoice(id)` | The voice with that `id`, or `undefined` |
| `getVoicesByLang(lang)` | The voices whose `lang` is exactly `lang`. The tags have a region where the voice has one, such as `eu-ES` |
| `getVoicesBySpeaker(speaker)` | The voices whose `voice` is `speaker`, such as `"Miro"` or `"Dii"` |
| `getHaCompatibleVoices()` | The voices with `haCompatible: true`, which Piper and Home Assistant load |

```ts
interface VoiceEntry {
  id: string;                  // e.g. "phoonnx_eu-ES_dii_espeak"
  repo: string;                // Hugging Face repository
  voice: string;               // "Miro", "Dii", "Voice 3" or "Voice 4"
  lang: string;                // BCP-47 tag
  langLabel: string;
  phonemeType: string;         // "unicode" or "espeak" for the built-in voices
  onnx: string;                // model file name in the repository
  config: string;              // phoonnx config file name
  piperConfig: string | null;
  espeakVoice: string | null;  // espeak-ng voice, e.g. "eu", or null for unicode voices
  sampleRate: number;
  sampleText: string;          // a sentence in the language of the voice
  haCompatible: boolean;
}
```

## phoonnx/espeak

`makeEspeakTokenizer(espeakFactory, wasmUrl)` binds the espeak-ng WebAssembly module and returns a function:

```ts
(text: string, idMap: IdMap, espeakVoice?: string, options?: TokenizeOptions)
  => Promise<number[][]>
```

`espeakFactory` is the default export of the `espeak-ng` package. `wasmUrl` is the location of `espeak-ng.wasm`: a URL in a browser, a file path in Node. Without `espeakVoice`, the function throws an error. The sentence, clause and punctuation rules are the rules of `tokenizeUnicode`. espeak-ng reads each clause alone and gives its IPA symbols. As with `tokenizeUnicode`, the text does not get the number expansion and phonetic spellings of Python phoonnx.

`tokenizeEspeak(text, espeakVoice, idMap, espeakFactory, wasmUrl, options?)` is the same tokenizer with all arguments in one call.

## phoonnx/pyodide

| Export | What it does |
|---|---|
| `fetchVoiceIndex(base?, files?)` | Downloads the voice index files of Python phoonnx and returns the single-graph VITS voices as a `Map` keyed by `voice_id` |
| `loadIndexVoice(entry, options?)` | Loads one index voice. Scriptconv in Pyodide reads the text into phonemes, and JavaScript turns them into token ids |
| `loadVoiceFromUrls(modelUrl, configUrl, options?)` | Loads a voice from the URL of its ONNX model and the URL of its config. The config names the phoneme type |
| `loadPyodideFrontend(options?)` | Loads Pyodide and the base packages of the text front end. Every call on the page shares the first instance |
| `isVitsEntry(entry)` | Whether phoonnx.js can run an index entry: a VITS engine with one graph |
| `PHONEME_TYPE_PACKAGES` | The phoneme types with a front end, and the extra PyPI packages each type installs: `graphemes`, `vosk`, `tugaphone`, `orthography2ipa`, `cotovia` and `ahotts` |
| `VITS_INDEX_FILES`, `VOICE_INDEX_BASE` | The index files that `fetchVoiceIndex` reads, and their base URL on the `dev` branch of phoonnx |
| `PYODIDE_VERSION` | The Pyodide release that the front end loads by default |

`loadIndexVoice` takes `LoadIndexVoiceOptions`: the `LoadVoiceOptions` and these options:

```ts
interface PyodideFrontendOptions {
  indexURL?: string;                  // Pyodide base. Default: jsDelivr, for PYODIDE_VERSION
  extraPackages?: string[];           // more PyPI requirements
  pins?: Record<string, string>;      // exact versions, e.g. { scriptconv: "0.0.4a85" }
  onProgress?: (frac: number, label: string) => void;
}
```

micropip installs each PyPI package without a pin at its newest release, prereleases included. micropip, numpy, regex, python-dateutil, pytz, packaging and six come from the Pyodide distribution of `PYODIDE_VERSION` instead. They install at the version of that distribution, and `pins` cannot change them. `loadPyodideFrontend` returns a `PyodideFrontend`. Its `phonemize` reads a text into the phoneme symbols of each sentence, `install` adds PyPI packages, and `versions` lists the installed distributions. The first call that loads Pyodide fixes `indexURL`, `extraPackages` and `pins`. Later calls ignore these three options.

The `pins` option gives each listed package an exact version, with `==` in the micropip requirement. A package with no pin installs at its newest release. The key is the package name as the front end installs it, such as `o2i-lexicons`. A voice config lists the versions that trained it under `phonemizer_identity`. The phonemizer packages change the token ids, so a voice reads as trained only with those versions. This is the stack of TigreGotico/IberianVITS_dii_o2i:

```ts
const voice = await loadVoiceFromUrls(base + "model.onnx", base + "config.json", {
  pins: {
    orthography2ipa: "9.1.15a2",
    "o2i-lexicons": "0.10.2a1",
    tugaphone: "4.1.7a6",
    scriptconv: "0.0.4a224",
    bifonia: "1.3.0a1",
    aportuguesador: "0.4.0a1",
    text2spoken: "0.0.2a313",
    tugalex: "3.10.2a3",
    "desacordo-ortografico": "1.0.0a1",
    phonematcher: "3.1.6a11",
    chronologia: "0.62.18a1",
    linguatag: "7.4.0a1",
    numtag: "4.20.1a1",
    "quebra-frases": "0.3.8a9",
  },
});
```

With these versions, the text front end gives the ids and the language id of the 195 holdout rows of that voice (`test/fixtures/check_holdout_ids.py`).

`loadIndexVoice` throws an error before any download when the entry is not a single-graph VITS voice, or when its phoneme type is not a key of `PHONEME_TYPE_PACKAGES`. It throws an error after the config download when a phoneme type in `phonemizer_identity_by_lang` is not a key. A voice reads its vocabulary and its token settings from its config, so an entry with no `config_url` throws an error.

## Multi-language voices

A voice whose config has a `lang_id_map` reads text in more than one language. Its model takes the language as the `langid` input. `synthesize` and `synthesizeWav` take a `language` option for a voice of `phoonnx/pyodide`: a code of the `lang_id_map`, such as `"gl"`, or an id.

```ts
import { synthesizeWav } from "phoonnx";
import { loadVoiceFromUrls } from "phoonnx/pyodide";

const base = "https://huggingface.co/TigreGotico/IberianVITS_dii_o2i/resolve/main/";
const voice = await loadVoiceFromUrls(base + "model.onnx", base + "config.json");
const blob = await synthesizeWav(voice, "O grupo recibiu boas críticas.", { language: "gl" });
```

JavaScript reads the language from the config of the voice:

1. A code maps to its id in `lang_id_map`. The match ignores case and reads `_` as `-`. A code that the map lacks falls back to its primary subtag, and a code that is still missing throws an error. An id goes to the model as it is.
2. Without `language`, the text is in the language of the voice (`lang_code` of the config), and the voice uses the id of that code.
3. Id 0 of a voice with `phonemizer_identity_by_lang` takes IPA text. No phonemizer reads it: JavaScript cuts the text into chunks, and each symbol is one character.
4. Another id picks the entry of `phonemizer_identity_by_lang` for its code. The entry names the phoneme type (`backend`) and the language of the phonemizer (`lang`). A code with no entry uses the phoneme type of the voice.

The tokenizer applies the phonetic spellings of the language of the voice, then scriptconv reads the text with the phonemizer that the plan names. JavaScript maps each sentence to ids with `phoneme_id_map`. It puts the blank token between the ids and at both ends, and BOS and EOS around them, as the flags of the config say (`add_blank_char`, `blank_at_start`, `blank_at_end`, `use_eos_bos`, `fold_compounds`; the names of the tokens are `blank`, `bos` and `eos`). A config that sets `add_blank_word` or `blank_after` has no tokenizer in phoonnx.js. A voice with no `lang_id_map` takes no language code, and without `language` its `langid` input stays 0. A numeric `language` goes to the graph as it is, also on a voice with no map. 

A tokenizer returns a `TokenizerResult`: plain ids, or a `TokenizedText` of the form `{ ids, languageId }`. A `TokenizedText` gives `synthesize` the `langid` value. `ids` holds one list for each sentence, and `languageId` is `null` for a voice with no `lang_id_map`. A tokenizer receives `TokenizerOptions`, `{ language }`, as its third argument. `synthesize` throws an error when `language` is set and the tokenizer returns plain ids, or when the voice has no tokenizer of its own, as the unicode and espeak tokenizers have none.

`loadVoiceFromUrls` takes `LoadVoiceFromUrlsOptions`: the options of `loadIndexVoice`, and `voiceId` and `lang`. The `tugaphone` phoneme type installs these packages: tugaphone, silabificador, tugalex, bifonia, orthography2ipa, o2i-lexicons, desacordo-ortografico, aportuguesador and phonematcher. The `orthography2ipa` type installs orthography2ipa, o2i-lexicons and phonematcher. Each distribution that `phonemizer_identity` or `phonemizer_identity_by_lang` names installs too. All voices install scriptconv, quebra-frases, linguatag, unicode-rbnf, chronologia, numtag and text2spoken.

## Phoneme alignments

A model exported with `python -m phoonnx_train.export_onnx model.ckpt --config config.json --add-phoneme-alignment` has a second output that holds the duration of each token. With `includeAlignments: true`, `synthesize` turns it into one `{ phoneme, numSamples }` entry for each phoneme:

```ts
const result = await synthesize(voice, "Hello!", { includeAlignments: true });
for (const { phoneme, numSamples } of result.alignments ?? []) {
  console.log(phoneme, Math.round(numSamples / result.sampleRate * 1000) + " ms");
}
```

A model with one output gives `alignments: null`. The model of `phoonnx_pt-PT_miro_unicode` has one output, `output`, so it gives `null`. Use alignments for lip sync, word highlights or subtitles.

---
[← Using a voice in Node](node.md) · [Home](index.md) · [Audio super-resolution →](super-resolution.md)
