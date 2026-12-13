"""Text to phoneme symbols through scriptconv, for phoonnx.js.

phoonnx.js runs this module in Pyodide. It reads text with the text frontend
of scriptconv: text2spoken normalisation, the sentence cut, and the phonemizer
that a voice config names. JavaScript picks the phonemizer for a language and
turns the symbols into token ids, so this module never loads a voice, a model
or a vocabulary.
"""
import copy
import functools
import re
import unicodedata

import text2spoken
from linguatag import lang_distance, standardize_lang
from scriptconv.frontend import FrontendConfig, Stages, TextFrontend, spoken_normalizer
from scriptconv.graph import DEFAULT_GRAPH
from scriptconv.phonemizers import get_phonemizer
from scriptconv.phonemizers.enums import Alphabet
from scriptconv.scripts import normalize_script_tag

_CASINGS = {"ignore": None, "lower": str.lower, "upper": str.upper, "casefold": str.casefold}
_INLINE_BLOCK = re.compile(r"\[\[(.*?)\]\]")
_ARABIC_DISTANCE = 5


def normalize_lang(lang: str) -> str:
    """The language code in standard form, without a default region."""
    if lang in ("tgl", "tl"):
        return "tl"  # langcodes reads tl as fil
    parts = re.split(r"[-_]", lang.lower())
    if len(parts) > 1:
        script = next((normalize_script_tag(p) for p in parts[1:] if normalize_script_tag(p)), None)
        if script:
            lang = f"{parts[0]}-{script}"
        elif "dialect" in parts[1:]:
            tags = []
            for name in (p for p in parts[1:] if p != "dialect"):
                folded = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
                folded = re.sub(r"[^a-z0-9]", "", folded.lower())
                tags += [folded[i:i + 8] for i in range(0, len(folded), 8)]
            tags = [t for t in tags if t]
            lang = f"{parts[0]}-x-" + "-".join(tags) if tags else parts[0]
    return standardize_lang(lang)


@functools.lru_cache(maxsize=None)
def _frontend(backend, alphabet, model, keep_punctuation, casing, lang, phonemizer_lang):
    phonemizer = get_phonemizer(backend, Alphabet(alphabet), model or None)
    if "normalize" not in phonemizer.owned_stages:
        phonemizer.normalizer = text2spoken.normalize
    phonemizer.keep_punctuation = keep_punctuation
    normalizer = phonemizer.normalizer
    if normalizer is None and "normalize" in phonemizer.owned_stages:
        normalizer = spoken_normalizer()
    reader = phonemizer
    if phonemizer.normalizer is not None:
        reader = copy.copy(phonemizer)
        reader.normalizer = None
    return TextFrontend(
        FrontendConfig(lang=lang, normalizer=normalizer, keep_punctuation=keep_punctuation,
                       stages=Stages(casing=_CASINGS[casing]), phonemizer_lang=phonemizer_lang),
        backend=reader)


def _convert_blocks(text: str, alphabet: str, lang: str) -> str:
    """Inline ``[[ipa]]`` blocks in the alphabet of the voice, where scriptconv has a path."""
    if alphabet in ("ipa", "arpa") or not _INLINE_BLOCK.search(text):
        return text

    def convert(block):
        try:
            return f"[[{DEFAULT_GRAPH.convert(block[1], 'ipa', alphabet, lang=lang)}]]"
        except ValueError:
            return block[0]

    return _INLINE_BLOCK.sub(convert, text)


def phonemize(text, backend, alphabet="ipa", model=None, keep_punctuation=False, casing="ignore",
              voice_lang="und", lang=None, phonemizer_lang=None, stage_lang=None, diacritize=None,
              diacritizer_model=None):
    """The phoneme symbols of each sentence of ``text``, as a list of lists of strings.

    ``backend`` is a phoneme type of scriptconv. ``voice_lang`` is the language
    of the voice config. The frontend reads ``lang``, or the voice language when
    that is ``None``. ``stage_lang`` is the language of this text when it differs.
    ``diacritize`` of ``None`` follows the voice language: Arabic diacritizes.
    """
    voice_lang = normalize_lang(voice_lang or "und")
    frontend = _frontend(backend, alphabet, model, keep_punctuation, casing,
                         lang or voice_lang, phonemizer_lang)
    if diacritize is None:
        diacritize = lang_distance(voice_lang, "ar") <= _ARABIC_DISTANCE
    stages = Stages(diacritize=diacritize, diacritizer_model=diacritizer_model, lang=stage_lang)
    text = _convert_blocks(text, alphabet, voice_lang)
    return [list(segment.phonemes)
            for segment in frontend.segments(text, stages, join_sentences=True)
            if segment.phonemes]


def convert_alphabet(text, source, target, lang):
    """``text`` in alphabet ``source`` as alphabet ``target``, unchanged where scriptconv has no path."""
    try:
        return DEFAULT_GRAPH.convert(text, source, target, lang=normalize_lang(lang or "und"))
    except ValueError:
        return text
