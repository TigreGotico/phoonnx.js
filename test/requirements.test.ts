/** Tests for the micropip requirement strings of the Pyodide front end. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { requirements } from "../src/requirements.ts";

test("phoonnx gets its floor and other packages stay unpinned", () => {
  assert.deepEqual(requirements(["phoonnx", "scriptconv"]), ["phoonnx>=13.2.0a1", "scriptconv"]);
});

test("an exact pin replaces the floor and leaves other packages alone", () => {
  const pins = { phoonnx: "13.2.0a1", "orthography2ipa": "9.1.15a2", "o2i-lexicons": "0.10.2a1" };
  assert.deepEqual(
    requirements(["phoonnx", "scriptconv", "orthography2ipa", "o2i-lexicons"], pins),
    ["phoonnx==13.2.0a1", "scriptconv", "orthography2ipa==9.1.15a2", "o2i-lexicons==0.10.2a1"],
  );
});
