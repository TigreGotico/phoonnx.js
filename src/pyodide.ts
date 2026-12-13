/**
 * Python text front end for phoonnx.js — optional entry point.
 *
 * Import from `phoonnx/pyodide`. Voices whose phoneme type has no JavaScript
 * tokenizer get their phonemes from scriptconv and the phonemizer packages that the
 * voice config names, run in Pyodide. JavaScript does the rest: it picks the phonemizer
 * of each language, reads the language id, and maps the phonemes to token ids. Python
 * phoonnx is not loaded. Pyodide and the Python packages download on first use, from the
 * Pyodide CDN and PyPI. The ONNX model still runs in onnxruntime-web.
 *
 * @example
 * ```ts
 * import { synthesizeWav } from "phoonnx";
 * import { fetchVoiceIndex, loadIndexVoice } from "phoonnx/pyodide";
 *
 * const index = await fetchVoiceIndex();
 * const voice = await loadIndexVoice(index.get("facebook/mms-tts-por-Portuguese")!);
 * const blob = await synthesizeWav(voice, "Olá! Esta voz fala no teu navegador.");
 * ```
 */
import type {
  IndexVoiceEntry,
  LoadedVoice,
  LoadVoiceOptions,
  VoiceConfig,
} from "./types.js";
import { fetchCached } from "./cache.js";
import { createSession } from "./voice.js";
import { voiceIdMap } from "./tokenize.js";
import {
  BASE_PACKAGES,
  PHONEME_TYPE_PACKAGES,
  PYODIDE_PACKAGES,
  hasFrontend,
  phonemeTypesOf,
  phonemizerPackages,
  requirements,
} from "./requirements.js";
import { createTextTokenizer, type PhonemizeRequest, type Phonemizers } from "./textfront.js";
import frontendSource from "./python/frontend.py";

export { PHONEME_TYPE_PACKAGES };

/** Pyodide release the front end is tested with. */
export const PYODIDE_VERSION = "314.0.8";

const DEFAULT_PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

/** Raw voice index files of Python phoonnx, on its `dev` branch. */
export const VOICE_INDEX_BASE =
  "https://raw.githubusercontent.com/TigreGotico/phoonnx/dev/phoonnx/voice_index/";

/** The voice index files that hold single-graph VITS voices. */
export const VITS_INDEX_FILES = [
  "OVOS.json", "MMS.json", "proxectonos.json", "piper.json", "phonikud.json",
  "neurlang.json", "mimic3.json", "transformers_community.json",
  "piper_community.json", "coqui_community.json", "vits2.json",
  "coqui_vits.json", "vosk.json", "ghananlp.json",
];

/** Index engines whose models are single-graph VITS: tokens in, waveform out. */
const VITS_ENGINES = new Set(["piper", "mimic3", "coqui", "phoonnx", "transformers", "vosk"]);

/** Options for {@link loadPyodideFrontend}. */
export interface PyodideFrontendOptions {
  /** Base URL of the Pyodide distribution. Defaults to the jsDelivr CDN. */
  indexURL?: string;
  /** More PyPI requirements to install. */
  extraPackages?: string[];
  /**
   * Exact versions for some packages, e.g. `{ scriptconv: "0.0.4a85" }`.
   * Every other package installs at its newest release, prereleases included.
   */
  pins?: Record<string, string>;
  /** Called with (fraction 0–1, status label) while Pyodide loads. */
  onProgress?: (frac: number, label: string) => void;
}

/** Minimal view of the Pyodide API that the front end uses. */
interface PyProxy {
  toJs(options?: { dict_converter?: typeof Object.fromEntries }): unknown;
  destroy(): void;
}
interface PyCallable extends PyProxy {
  callKwargs(...args: unknown[]): unknown;
}
interface Pyodide {
  loadPackage(names: string[]): Promise<void>;
  pyimport(name: string): { install: { callKwargs(...args: unknown[]): Promise<unknown> } };
  runPython(code: string): unknown;
  globals: { get(name: string): PyCallable };
  FS: {
    mkdirTree(path: string): void;
    writeFile(path: string, data: Uint8Array): void;
  };
}

/** The Python text front end, loaded in Pyodide. */
export interface PyodideFrontend extends Phonemizers {
  /** The Pyodide instance, for callers that need it. */
  pyodide: unknown;
  /** Install PyPI packages that are not installed yet. */
  install(packages: string[]): Promise<void>;
  /** Install the packages a phoneme type needs (once per type). */
  ensurePhonemeType(phonemeType: string): Promise<void>;
  /** Copy a downloaded file into the Pyodide file system. It returns the path. */
  writeFile(url: string, data: ArrayBuffer): string;
  /** The phoneme symbols of each sentence of the text, read by scriptconv. */
  phonemize(request: PhonemizeRequest): string[][];
  /** Version of every installed Python distribution, by lowercase dashed name. */
  versions(): Record<string, string>;
}

let shared: Promise<PyodideFrontend> | undefined;

/**
 * Load Pyodide and the base front-end packages. The front end is shared:
 * later calls return the same instance and ignore their options.
 */
export function loadPyodideFrontend(
  options: PyodideFrontendOptions = {},
): Promise<PyodideFrontend> {
  shared ??= createFrontend(options).catch((err) => {
    shared = undefined;
    throw err;
  });
  return shared;
}

/** The keyword arguments of `phonemize` in `src/python/frontend.py`. */
function phonemizeKwargs(request: PhonemizeRequest): Record<string, unknown> {
  return {
    text: request.text,
    backend: request.backend,
    alphabet: request.alphabet,
    model: request.model,
    keep_punctuation: request.keepPunctuation,
    casing: request.casing,
    voice_lang: request.voiceLang,
    lang: request.lang,
    phonemizer_lang: request.phonemizerLang,
    stage_lang: request.stageLang,
    diacritize: request.diacritize,
    diacritizer_model: request.diacritizerModel,
  };
}

async function createFrontend(options: PyodideFrontendOptions): Promise<PyodideFrontend> {
  const { indexURL = DEFAULT_PYODIDE_URL, extraPackages = [], pins = {}, onProgress } = options;

  onProgress?.(0, "loading Python");
  const { loadPyodide } = (await import(/* @vite-ignore */ `${indexURL}pyodide.mjs`)) as {
    loadPyodide: (opts: { indexURL: string }) => Promise<Pyodide>;
  };
  const py = await loadPyodide({ indexURL });
  await py.loadPackage(["micropip", ...PYODIDE_PACKAGES]);
  const micropip = py.pyimport("micropip");

  const requested = new Map<string, Promise<void>>();
  const install = (packages: string[]): Promise<void> => {
    const fresh = packages.filter((name) => !requested.has(name));
    if (fresh.length === 0) return Promise.all(packages.map((name) => requested.get(name))).then(() => {});
    const done = micropip.install
      .callKwargs(requirements(fresh, pins), { deps: false, pre: true })
      .then(() => {});
    for (const name of fresh) requested.set(name, done);
    done.catch(() => fresh.forEach((name) => requested.delete(name)));
    return done;
  };
  onProgress?.(0.5, "installing the text front end");
  await install([...BASE_PACKAGES, ...extraPackages]);

  py.runPython(frontendSource);
  const phonemizePy = py.globals.get("phonemize");
  const convertPy = py.globals.get("convert_alphabet");
  onProgress?.(1, "Python ready");

  const written = new Map<string, string>();

  return {
    pyodide: py,
    install,

    ensurePhonemeType(phonemeType) {
      if (!hasFrontend(phonemeType)) {
        return Promise.reject(new Error(
          `phoneme type "${phonemeType}" has no browser front end in phoonnx.js`,
        ));
      }
      return install(PHONEME_TYPE_PACKAGES[phonemeType]);
    },

    writeFile(url, data) {
      let path = written.get(url);
      if (!path) {
        py.FS.mkdirTree("/phoonnx-js/files");
        path = `/phoonnx-js/files/${written.size}-${url.split("/").pop()}`;
        py.FS.writeFile(path, new Uint8Array(data));
        written.set(url, path);
      }
      return path;
    },

    phonemize(request) {
      const result = phonemizePy.callKwargs(phonemizeKwargs(request)) as PyProxy;
      const sentences = result.toJs() as string[][];
      result.destroy();
      return sentences;
    },

    convertAlphabet(text, source, target, lang) {
      return convertPy.callKwargs(text, source, target, lang) as string;
    },

    versions() {
      const proxy = py.runPython(
        "import importlib.metadata as _m\n" +
        "{d.metadata['Name'].lower().replace('_', '-'): d.version for d in _m.distributions()}",
      ) as PyProxy;
      const out = proxy.toJs({ dict_converter: Object.fromEntries }) as Record<string, string>;
      proxy.destroy();
      return out;
    },
  };
}

/** Whether phoonnx.js can run `entry`: a single-graph VITS voice. */
export function isVitsEntry(entry: IndexVoiceEntry): boolean {
  return VITS_ENGINES.has(entry.engine ?? "") && !entry.aux_model_urls?.decode_path;
}

/**
 * Download Python phoonnx's voice index and keep the single-graph VITS voices,
 * keyed by `voice_id`.
 */
export async function fetchVoiceIndex(
  base: string = VOICE_INDEX_BASE,
  files: string[] = VITS_INDEX_FILES,
): Promise<Map<string, IndexVoiceEntry>> {
  const voices = new Map<string, IndexVoiceEntry>();
  for (const file of files) {
    const resp = await fetch(base + file);
    if (!resp.ok) throw new Error(`download failed (${resp.status}): ${base + file}`);
    const data = (await resp.json()) as
      | IndexVoiceEntry[]
      | Record<string, IndexVoiceEntry>;
    for (const entry of Array.isArray(data) ? data : Object.values(data)) {
      if (isVitsEntry(entry)) voices.set(entry.voice_id, entry);
    }
  }
  return voices;
}

/** Options for {@link loadIndexVoice}. */
export interface LoadIndexVoiceOptions extends LoadVoiceOptions, PyodideFrontendOptions {}

/** Options for {@link loadVoiceFromUrls}. */
export interface LoadVoiceFromUrlsOptions extends LoadIndexVoiceOptions {
  /** Voice id and cache key. Defaults to the model URL. */
  voiceId?: string;
  /** Language code of the voice. Defaults to `lang_code` of the config. */
  lang?: string;
}

/**
 * Load a voice from the URL of its ONNX model and the URL of its config, with
 * the Python text front end. The config names the phoneme type, and its
 * `lang_id_map` makes the voice multi-language (see `language` of
 * `synthesize`). Each phoneme type that the voice reads text with must be a key of
 * {@link PHONEME_TYPE_PACKAGES}.
 */
export async function loadVoiceFromUrls(
  modelUrl: string,
  configUrl: string,
  options: LoadVoiceFromUrlsOptions = {},
): Promise<LoadedVoice> {
  const config = JSON.parse(
    new TextDecoder().decode(await fetchCached(configUrl)),
  ) as VoiceConfig;
  return loadIndexVoice(
    {
      voice_id: options.voiceId ?? modelUrl,
      lang: options.lang ?? config.lang_code ?? "und",
      model_url: modelUrl,
      config_url: configUrl,
      phoneme_type: config.phoneme_type,
      alphabet: config.alphabet,
      engine: "phoonnx",
    },
    options,
  );
}

/**
 * Load a voice from Python phoonnx's voice index, with the Python text front end.
 *
 * Each phoneme type that the voice reads text with must be a key of
 * {@link PHONEME_TYPE_PACKAGES}. Synthesis splits the text into sentences as scriptconv does,
 * runs the model once per sentence and peak-normalizes each sentence.
 */
export async function loadIndexVoice(
  entry: IndexVoiceEntry,
  options: LoadIndexVoiceOptions = {},
): Promise<LoadedVoice> {
  if (!isVitsEntry(entry)) {
    throw new Error(`voice "${entry.voice_id}" is not a single-graph VITS voice`);
  }
  const entryType = entry.phoneme_type ?? "graphemes";
  if (!hasFrontend(entryType)) {
    throw new Error(`phoneme type "${entryType}" has no browser front end in phoonnx.js`);
  }
  if (!entry.config_url) {
    throw new Error(`voice "${entry.voice_id}" has no config: phoonnx.js reads the vocabulary from the config`);
  }
  const { onProgress } = options;

  const frontend = loadPyodideFrontend(options);
  // The caller sees a front-end failure at `await frontend`; this handler only
  // keeps the browser from reporting it as unhandled while the files download.
  frontend.catch(() => {});
  const files: Record<string, ArrayBuffer> = {};
  for (const [field, url] of Object.entries(entry)) {
    if (field.endsWith("_url") && field !== "model_url" && typeof url === "string") {
      files[url] = await fetchCached(url);
    }
  }
  const { session, provider } = await createSession(entry.model_url, options);

  const config = JSON.parse(new TextDecoder().decode(files[entry.config_url])) as VoiceConfig;
  for (const type of phonemeTypesOf(config)) {
    if (!hasFrontend(type)) throw new Error(`phoneme type "${type}" has no browser front end in phoonnx.js`);
  }

  onProgress?.(1, "loading the text front end");
  const py = await frontend;
  await py.install(phonemizerPackages(config));
  // A Vosk pronunciation dictionary is the model file of its phonemizer.
  const dictionaryUrl = typeof entry.dictionary_url === "string" ? entry.dictionary_url : null;
  const phonemizerModel = dictionaryUrl ? py.writeFile(dictionaryUrl, files[dictionaryUrl]) : null;

  const sampleRate = config.audio?.sample_rate ?? config.sample_rate ?? 16000;

  return {
    entry: {
      id: entry.voice_id,
      repo: "",
      voice: entry.display_name ?? entry.voice_id,
      lang: entry.lang,
      langLabel: entry.lang,
      phonemeType: entryType,
      onnx: entry.model_url,
      config: entry.config_url,
      piperConfig: null,
      espeakVoice: null,
      sampleRate,
      sampleText: "",
      haCompatible: false,
    },
    session,
    config,
    idMap: voiceIdMap(config),
    sampleRate,
    provider,
    tokenize: createTextTokenizer(config, py, {
      lang: entry.lang,
      phonemizerLang: entry.phonemizer_lang,
      phonemizerModel,
    }),
    normalizeAudio: options.normalizeAudio ?? true,
  };
}
