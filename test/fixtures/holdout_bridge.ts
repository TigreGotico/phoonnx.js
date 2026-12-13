/**
 * Runs the JavaScript text front end of phoonnx.js for `check_holdout_ids.py`.
 *
 * It reads one JSON object per line from stdin. The first line is `{ config, lang, phonemizerLang, phonemizerModel }`. A line
 * `{ id, text, language }` asks for the ids of a text. The bridge answers with `{ phonemize }`
 * when it needs a phonemizer to read a text, and the caller answers `{ symbols }`. It ends
 * the request with `{ id, ids, languageId }`.
 */
import { createInterface } from "node:readline";

import { createTextTokenizer, type PhonemizeRequest } from "../../src/textfront.ts";

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const send = (message: object) => process.stdout.write(JSON.stringify(message) + "\n");
const receive = async () => JSON.parse((await lines.next()).value as string);

const init = await receive();
const tokenize = createTextTokenizer(
  init.config,
  {
    async phonemize(request: PhonemizeRequest) {
      send({ phonemize: request });
      return (await receive()).symbols;
    },
    async convertAlphabet(text: string, source: string, target: string, lang: string) {
      send({ convert: { text, source, target, lang } });
      return (await receive()).text;
    },
  },
  { lang: init.lang, phonemizerLang: init.phonemizerLang, phonemizerModel: init.phonemizerModel },
);

for (;;) {
  const next = await lines.next();
  if (next.done) break;
  const { id, text, language } = JSON.parse(next.value);
  const result = await tokenize(text, {}, { language });
  send({ id, ...(result as { ids: number[][]; languageId: number | null }) });
}
