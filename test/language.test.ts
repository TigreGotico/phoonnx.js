/**
 * Tests for the `language` option of synthesize().
 *
 * A stub session records the `langid` feed. A stub tokenizer plays the Python
 * front end: it returns the id that its own table gives for the code, as the
 * front end reads it from `lang_id_map`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as ort from "onnxruntime-web";

import { synthesize } from "../src/voice.ts";
import type { LoadedVoice, Tokenizer, VoiceConfig, VoiceEntry } from "../src/types.ts";

function stubVoice(tokenize: Tokenizer, inputNames: string[]) {
  const langids: bigint[] = [];
  const session = {
    inputNames,
    outputNames: ["output"],
    async run(feeds: Record<string, ort.Tensor>) {
      if (feeds.langid) langids.push((feeds.langid.data as BigInt64Array)[0]);
      return { output: new ort.Tensor("float32", Float32Array.from([0.5, -0.5]), [1, 1, 2]) };
    },
  };
  const voice: LoadedVoice = {
    entry: { id: "stub", phonemeType: "tugaphone", sampleRate: 16000 } as VoiceEntry,
    session: session as unknown as ort.InferenceSession,
    config: { phoneme_id_map: {} } as VoiceConfig,
    idMap: {},
    sampleRate: 16000,
    provider: "wasm",
    tokenize,
  };
  return { voice, langids };
}

const MAP: Record<string, number> = { "pt-PT": 1, gl: 3, eu: 10 };
const INPUTS = ["input", "input_lengths", "scales", "sid", "langid"];

test("the language option reaches the tokenizer and the id reaches langid", async () => {
  const seen: unknown[] = [];
  const tokenize: Tokenizer = (_text, _map, options) => {
    seen.push(options?.language);
    return { ids: [[1, 0, 2, 0, 3, 0, 4]], languageId: MAP[String(options?.language)] ?? 1 };
  };
  const { voice, langids } = stubVoice(tokenize, INPUTS);
  await synthesize(voice, "x", { language: "gl" });
  await synthesize(voice, "x", { language: "eu" });
  await synthesize(voice, "x");
  assert.deepEqual(seen, ["gl", "eu", undefined]);
  assert.deepEqual(langids, [3n, 10n, 1n]);
});

test("a language id of null feeds langid 0", async () => {
  const { voice, langids } = stubVoice(() => ({ ids: [[1, 0, 2, 0, 3, 0, 4]], languageId: null }), INPUTS);
  await synthesize(voice, "x");
  assert.deepEqual(langids, [0n]);
});

test("a tokenizer that returns plain ids keeps langid 0", async () => {
  const { voice, langids } = stubVoice(() => [[1, 0, 2, 0, 3, 0, 4]], INPUTS);
  await synthesize(voice, "x");
  assert.deepEqual(langids, [0n]);
});

test("a voice with no langid input takes a language id result", async () => {
  const { voice, langids } = stubVoice(
    () => ({ ids: [[1, 0, 2, 0, 3, 0, 4]], languageId: 3 }),
    ["input", "input_lengths", "scales"],
  );
  const result = await synthesize(voice, "x", { language: "gl" });
  assert.equal(result.samples.length, 2);
  assert.deepEqual(langids, []);
});

test("the language option fails for a tokenizer that gives no language id", async () => {
  const { voice } = stubVoice(() => [1, 0, 2, 0, 3, 0, 4], INPUTS);
  await assert.rejects(synthesize(voice, "x", { language: "gl" }), /language/);
});

test("the language option fails for a voice with no tokenizer of its own", async () => {
  const { voice } = stubVoice(undefined as unknown as Tokenizer, INPUTS);
  voice.tokenize = undefined;
  await assert.rejects(synthesize(voice, "x", { language: "gl" }), /phoonnx\/pyodide/);
});
