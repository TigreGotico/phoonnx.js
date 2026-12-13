import type { PhonemizerIdentity, VoiceConfig } from "./types.js";

/**
 * Packages every text front end needs. They are pure-Python wheels from PyPI,
 * installed without their declared dependencies: the front end imports only
 * these. Pyodide builds numpy and regex itself.
 */
export const BASE_PACKAGES = [
  "scriptconv", "quebra-frases", "linguatag", "unicode-rbnf", "chronologia", "numtag", "text2spoken",
];

/** Packages that Pyodide ships, installed from its own distribution. */
export const PYODIDE_PACKAGES = ["numpy", "regex", "python-dateutil", "pytz", "packaging"];

const TUGAPHONE_PACKAGES = [
  "tugaphone", "silabificador", "tugalex", "bifonia", "orthography2ipa", "o2i-lexicons",
  "desacordo-ortografico", "aportuguesador", "phonematcher",
];

/**
 * Extra PyPI packages per phoneme type, installed when the first voice that
 * uses the type loads. A phoneme type that is not a key here has no browser
 * route in phoonnx.js. pycotovia (`cotovia`), ahotts-g2p (`ahotts`) and
 * scriptconv-copyleft are GPL-3.0-or-later.
 */
export const PHONEME_TYPE_PACKAGES: Record<string, string[]> = {
  graphemes: [],
  vosk: [],
  tugaphone: TUGAPHONE_PACKAGES,
  orthography2ipa: ["orthography2ipa", "o2i-lexicons", "phonematcher"],
  cotovia: ["pycotovia", "scriptconv-copyleft"],
  ahotts: ["ahotts-g2p", "scriptconv-copyleft"],
};

/** Whether phoonnx.js has a text front end for the phoneme type. */
export function hasFrontend(phonemeType: string): boolean {
  return Object.prototype.hasOwnProperty.call(PHONEME_TYPE_PACKAGES, phonemeType);
}

/**
 * The phoneme types a voice reads text with: its own, and the one of each
 * language in `phonemizer_identity_by_lang`.
 */
export function phonemeTypesOf(config: VoiceConfig): string[] {
  const types = new Set([config.phoneme_type ?? "graphemes"]);
  for (const entry of Object.values(config.phonemizer_identity_by_lang ?? {})) types.add(entry.backend);
  return [...types];
}

/**
 * The PyPI packages that a voice needs beyond {@link BASE_PACKAGES}: the packages of each
 * phoneme type that it reads text with, and the distribution that its config names for each
 * phonemizer.
 */
export function phonemizerPackages(config: VoiceConfig): string[] {
  const identities: Array<PhonemizerIdentity | null | undefined> = [
    config.phonemizer_identity,
    ...Object.values(config.phonemizer_identity_by_lang ?? {}),
  ];
  const names = new Set<string>();
  for (const type of phonemeTypesOf(config)) for (const name of PHONEME_TYPE_PACKAGES[type] ?? []) names.add(name);
  for (const identity of identities) if (identity?.distribution) names.add(identity.distribution);
  return [...names];
}

/**
 * The micropip requirement of each package. An exact pin gives that version; a
 * package with no pin installs at its newest release.
 */
export function requirements(packages: string[], pins: Record<string, string> = {}): string[] {
  return packages.map((name) => (pins[name] ? `${name}==${pins[name]}` : name));
}
