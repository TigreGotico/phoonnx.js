/** Tests for the micropip requirement strings and the package lists of the Pyodide front end. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { BASE_PACKAGES, phonemeTypesOf, phonemizerPackages, requirements } from "../src/requirements.ts";
import type { VoiceConfig } from "../src/types.ts";

const config: VoiceConfig = JSON.parse(
  readFileSync(new URL("./fixtures/iberian_config.json", import.meta.url), "utf8"),
);

test("a package with no pin installs at its newest release", () => {
  assert.deepEqual(requirements(["scriptconv", "text2spoken"]), ["scriptconv", "text2spoken"]);
});

test("an exact pin gives that version and leaves other packages alone", () => {
  const pins = { "orthography2ipa": "9.1.15a2", "o2i-lexicons": "0.10.2a1" };
  assert.deepEqual(
    requirements(["scriptconv", "orthography2ipa", "o2i-lexicons"], pins),
    ["scriptconv", "orthography2ipa==9.1.15a2", "o2i-lexicons==0.10.2a1"],
  );
});

test("the front end installs no Python phoonnx", () => {
  assert.ok(!BASE_PACKAGES.includes("phoonnx"));
  assert.ok(!phonemizerPackages(config).includes("phoonnx"));
});

test("a multi-language voice installs the packages of every phonemizer its config names", () => {
  assert.deepEqual(phonemeTypesOf(config), ["tugaphone", "orthography2ipa"]);
  assert.deepEqual(phonemizerPackages(config).sort(), [
    "aportuguesador", "bifonia", "desacordo-ortografico", "o2i-lexicons", "orthography2ipa",
    "phonematcher", "silabificador", "tugalex", "tugaphone",
  ]);
});

test("a voice with a phoneme type and no identity installs the packages of the type", () => {
  assert.deepEqual(phonemizerPackages({ phoneme_id_map: {}, phoneme_type: "cotovia" }), [
    "pycotovia", "scriptconv-copyleft",
  ]);
  assert.deepEqual(phonemizerPackages({ phoneme_id_map: {} }), []);
});
