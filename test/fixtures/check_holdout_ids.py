"""Check the Python front end of phoonnx.js against the holdout of a multi-language voice.

Each row of holdout.json holds a text, a language code `lang`, a language id
`lid` and the token ids `ids` that the voice trained on. The front end must
return those ids and that id for the text and the code.

    uv venv && uv pip install --prerelease=allow 'phoonnx>=13.2.0a1' scriptconv \\
        quebra-frases linguatag langcodes ovos-number-parser unicode-rbnf \\
        ovos-date-parser chronologia ovos-spec-tools ovos-utils dateparser tzlocal \\
        numtag text2spoken tugaphone silabificador tugalex bifonia orthography2ipa \\
        o2i-lexicons desacordo-ortografico aportuguesador
    python -I check_holdout_ids.py CONFIG.json HOLDOUT.json

The default voice is TigreGotico/IberianVITS_dii_o2i. CONFIG.json is its
config.json, and HOLDOUT.json is its holdout.json.
"""
import importlib.util
import json
import sys
from pathlib import Path

FRONTEND = Path(__file__).resolve().parents[2] / "src" / "python" / "frontend.py"
spec = importlib.util.spec_from_file_location("phoonnx_js_frontend", FRONTEND)
frontend = importlib.util.module_from_spec(spec)
spec.loader.exec_module(frontend)

config_path, holdout_path = sys.argv[1:3]
config = json.load(open(config_path))
entry = {
    "voice_id": "holdout",
    "lang": config["lang_code"],
    "model_url": "https://example.invalid/model.onnx",
    "config_url": "https://example.invalid/config.json",
    "phoneme_type": config["phoneme_type"],
    "engine": "phoonnx",
}
frontend.load_voice("holdout", entry, {entry["config_url"]: config_path})

rows = json.load(open(holdout_path))
matched = 0
for row in rows:
    out = frontend.text_to_ids("holdout", row["text"], row["lang"])
    if out["ids"] == [row["ids"]] and out["language_id"] == row["lid"]:
        matched += 1
    else:
        print("MISMATCH", row["lang"], row["lid"], out["language_id"], repr(row["text"][:60]))
print(f"{matched} of {len(rows)} rows match")
sys.exit(0 if matched == len(rows) else 1)
