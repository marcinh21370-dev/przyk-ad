"""Algorytm porównywania tekstu i obliczania współczynników podobieństwa (PRP).

Metoda (wzorowana na JSA):
1. Normalizacja tekstu (usunięcie manipulacji, ujednolicenie homoglifów).
2. Tokenizacja na słowa z zachowaniem pozycji znakowych (do podświetlania).
3. Fingerprinting: rozbicie tekstu na n-gramy słowne (shingling, n=5).
4. Indeks odwrócony: shingle -> źródła, dzięki czemu jednym przejściem po
   pracy wyznaczamy właściciela każdego słowa (pierwsze pasujące źródło).
5. Sklejanie ciągłych trafień w fragmenty (matched spans).
6. Współczynniki:
   - PRP1: udział słów we frazach o długości >= 5 słów,
   - PRP2: udział słów we frazach o długości >= 25 słów,
   - współczynnik dla aktów prawnych (źródła typu "legal"),
   - lista najdłuższych wykrytych fragmentów.
7. Dodatkowe miary globalne: podobieństwo Jaccarda (zbiory shingli) oraz
   kosinusowe (bag-of-words).

Wykrywanie parafraz (embeddingi semantyczne) jest opcjonalne i wpięte przez
`semantic.py` — tutaj operujemy na dokładnych dopasowaniach n-gramowych.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field

from .manipulation import detect_manipulation, normalize_text

WORD_RE = re.compile(r"[^\W_]+", re.UNICODE)
DEFAULT_NGRAM = 5
PRP1_MIN_WORDS = 5
PRP2_MIN_WORDS = 25


@dataclass
class Token:
    word: str
    start: int
    end: int


@dataclass
class ReferenceDoc:
    id: str
    title: str
    text: str
    type: str = "internal"  # "internal" | "web" | "legal"
    author: str = "—"
    origin: str = ""
    color: str = "#ef4444"


@dataclass
class Fragment:
    source_id: str
    start_word: int
    end_word: int
    word_count: int
    char_start: int
    char_end: int
    text: str

    def to_dict(self) -> dict:
        return {
            "source_id": self.source_id,
            "word_count": self.word_count,
            "char_start": self.char_start,
            "char_end": self.char_end,
            "text": self.text,
        }


@dataclass
class SourceSummary:
    id: str
    title: str
    type: str
    author: str
    origin: str
    color: str
    matched_words: int
    percent: float
    jaccard: float
    cosine: float

    def to_dict(self) -> dict:
        return self.__dict__


@dataclass
class AnalysisResult:
    char_count: int
    word_count: int
    prp1: float
    prp2: float
    legal: float
    prp1_phrases: int
    prp2_phrases: int
    manipulation: dict
    sources: list[SourceSummary] = field(default_factory=list)
    fragments: list[Fragment] = field(default_factory=list)
    longest: list[Fragment] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "char_count": self.char_count,
            "word_count": self.word_count,
            "prp1": self.prp1,
            "prp2": self.prp2,
            "legal": self.legal,
            "prp1_phrases": self.prp1_phrases,
            "prp2_phrases": self.prp2_phrases,
            "manipulation": self.manipulation,
            "sources": [s.to_dict() for s in self.sources],
            "fragments": [f.to_dict() for f in self.fragments],
            "longest": [f.to_dict() for f in self.longest],
        }


def tokenize(text: str) -> list[Token]:
    return [Token(m.group(0).lower(), m.start(), m.end()) for m in WORD_RE.finditer(text)]


def shingles(words: list[str], n: int = DEFAULT_NGRAM) -> set[str]:
    return {" ".join(words[i:i + n]) for i in range(0, len(words) - n + 1)}


def jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    return inter / (len(a) + len(b) - inter)


def cosine(words_a: list[str], words_b: list[str]) -> float:
    va: dict[str, int] = {}
    vb: dict[str, int] = {}
    for w in words_a:
        va[w] = va.get(w, 0) + 1
    for w in words_b:
        vb[w] = vb.get(w, 0) + 1
    dot = sum(c * vb.get(w, 0) for w, c in va.items())
    na = math.sqrt(sum(c * c for c in va.values()))
    nb = math.sqrt(sum(c * c for c in vb.values()))
    return dot / (na * nb) if na and nb else 0.0


def analyze(raw_text: str, corpus: list[ReferenceDoc],
            ngram: int = DEFAULT_NGRAM) -> AnalysisResult:
    """Główna funkcja analizy pracy względem korpusu referencyjnego."""
    manipulation = detect_manipulation(raw_text)
    text = normalize_text(raw_text)
    tokens = tokenize(text)
    words = [t.word for t in tokens]
    total = max(len(words), 1)

    # Indeks odwrócony: shingle -> deterministycznie pierwsze źródło.
    shingle_owner: dict[str, str] = {}
    prepared: dict[str, dict] = {}
    for src in corpus:
        sw = [t.word for t in tokenize(normalize_text(src.text))]
        sset = shingles(sw, ngram)
        prepared[src.id] = {"src": src, "words": sw, "set": sset, "matched": 0}
        for sh in sset:
            shingle_owner.setdefault(sh, src.id)

    # Właściciel każdego słowa.
    owner_of: list[str | None] = [None] * len(words)
    for i in range(0, len(words) - ngram + 1):
        sh = " ".join(words[i:i + ngram])
        owner = shingle_owner.get(sh)
        if owner is not None:
            for k in range(i, i + ngram):
                if owner_of[k] is None:
                    owner_of[k] = owner

    # Sklejanie ciągłych trafień w fragmenty.
    fragments: list[Fragment] = []
    i = 0
    while i < len(words):
        owner = owner_of[i]
        if owner is not None:
            j = i
            while j < len(words) and owner_of[j] == owner:
                j += 1
            frag = Fragment(
                source_id=owner, start_word=i, end_word=j, word_count=j - i,
                char_start=tokens[i].start, char_end=tokens[j - 1].end,
                text=raw_text[tokens[i].start:tokens[j - 1].end])
            fragments.append(frag)
            prepared[owner]["matched"] += frag.word_count
            i = j
        else:
            i += 1

    prp1_words = sum(f.word_count for f in fragments if f.word_count >= PRP1_MIN_WORDS)
    prp2_words = sum(f.word_count for f in fragments if f.word_count >= PRP2_MIN_WORDS)
    legal_words = sum(f.word_count for f in fragments
                      if prepared[f.source_id]["src"].type == "legal")

    doc_set = shingles(words, ngram)
    summaries: list[SourceSummary] = []
    for sid, data in prepared.items():
        if data["matched"] == 0:
            continue
        src = data["src"]
        summaries.append(SourceSummary(
            id=src.id, title=src.title, type=src.type, author=src.author,
            origin=src.origin, color=src.color, matched_words=data["matched"],
            percent=round(100 * data["matched"] / total, 1),
            jaccard=round(jaccard(doc_set, data["set"]), 3),
            cosine=round(cosine(words, data["words"]), 3)))
    summaries.sort(key=lambda s: s.percent, reverse=True)

    longest = sorted([f for f in fragments if f.word_count >= PRP1_MIN_WORDS],
                     key=lambda f: f.word_count, reverse=True)[:10]

    return AnalysisResult(
        char_count=len(raw_text),
        word_count=len(words),
        prp1=round(100 * prp1_words / total, 1),
        prp2=round(100 * prp2_words / total, 1),
        legal=round(100 * legal_words / total, 1),
        prp1_phrases=sum(1 for f in fragments if f.word_count >= PRP1_MIN_WORDS),
        prp2_phrases=sum(1 for f in fragments if f.word_count >= PRP2_MIN_WORDS),
        manipulation=manipulation.to_dict(),
        sources=summaries, fragments=fragments, longest=longest)
