"""Check the text front end of phoonnx.js against the holdout of a multi-language voice.

Each row of holdout.json holds a text, a language code `lang`, a language id
`lid` and the token ids `ids` that the voice trained on. The front end must
return those ids and that id for the text and the code.

The routing, the sentence ids and the language id come from the TypeScript of
`src/textfront.ts`, which runs in Node. The reading of a text into phoneme symbols
comes from `src/python/frontend.py`, which runs here, as it runs in Pyodide.
Python phoonnx is not installed and not imported.

    uv venv && uv pip install --prerelease=allow scriptconv quebra-frases linguatag \\
        text2spoken numtag chronologia tugaphone silabificador tugalex bifonia \\
        orthography2ipa o2i-lexicons desacordo-ortografico aportuguesador phonematcher
    python -I check_holdout_ids.py CONFIG.json HOLDOUT.json

The default voice is TigreGotico/IberianVITS_dii_o2i. CONFIG.json is its
config.json, and HOLDOUT.json is its holdout.json. The ids depend on the
phonemizer versions: a voice config lists the versions that trained it, and the
script needs those versions for an exact match.
"""
import collections
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("phoonnx_js_frontend", ROOT / "src" / "python" / "frontend.py")
frontend = importlib.util.module_from_spec(spec)
spec.loader.exec_module(frontend)

PARAMETERS = {
    "text": "text", "backend": "backend", "alphabet": "alphabet", "model": "model",
    "keepPunctuation": "keep_punctuation", "casing": "casing", "voiceLang": "voice_lang",
    "lang": "lang", "phonemizerLang": "phonemizer_lang", "stageLang": "stage_lang",
    "diacritize": "diacritize", "diacritizerModel": "diacritizer_model",
}

config_path, holdout_path = sys.argv[1:3]
config = json.load(open(config_path))
rows = json.load(open(holdout_path))

node = subprocess.Popen(
    ["node", "--import", "tsx", str(Path(__file__).with_name("holdout_bridge.ts"))],
    cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")


def send(message):
    node.stdin.write(json.dumps(message, ensure_ascii=False) + "\n")
    node.stdin.flush()


def receive():
    return json.loads(node.stdout.readline())


def tokenize(index, text, language):
    send({"id": index, "text": text, "language": language})
    while True:
        message = receive()
        if "phonemize" in message:
            kwargs = {PARAMETERS[key]: value for key, value in message["phonemize"].items()}
            send({"symbols": frontend.phonemize(**kwargs)})
        elif "convert" in message:
            send({"text": frontend.convert_alphabet(**message["convert"])})
        else:
            return message


send({"config": config, "lang": config["lang_code"]})
total = collections.Counter()
matched = collections.Counter()
for index, row in enumerate(rows):
    out = tokenize(index, row["text"], row["lang"])
    total[row["lang"]] += 1
    if out["ids"] == [row["ids"]] and out["languageId"] == row["lid"]:
        matched[row["lang"]] += 1
    else:
        print("MISMATCH", row["lang"], row["lid"], out["languageId"], repr(row["text"][:60]))
node.stdin.close()
node.wait()
for lang in total:
    print(f"{lang}: {matched[lang]} of {total[lang]}")
print(f"{sum(matched.values())} of {len(rows)} rows match")
sys.exit(0 if sum(matched.values()) == len(rows) else 1)
