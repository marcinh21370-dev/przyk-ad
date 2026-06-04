"""Wykrywanie parafraz w oparciu o embeddingi semantyczne (opcjonalne).

Domyślnie korzysta z `sentence-transformers` (model wielojęzyczny). Jeśli
biblioteka nie jest dostępna, moduł zwraca pusty wynik, a system działa
wyłącznie na dokładnych dopasowaniach n-gramowych (similarity.py).

Idea: dzielimy pracę i źródła na zdania, liczymy embeddingi i wyszukujemy
pary zdań o wysokim podobieństwie kosinusowym — kandydaci na parafrazy.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

SENT_RE = re.compile(r"[^.!?]+[.!?]")
PARAPHRASE_THRESHOLD = 0.78


@dataclass
class ParaphraseMatch:
    source_id: str
    doc_sentence: str
    source_sentence: str
    similarity: float


def split_sentences(text: str) -> list[str]:
    return [s.strip() for s in SENT_RE.findall(text) if len(s.split()) >= 4]


def _load_model():
    try:
        from sentence_transformers import SentenceTransformer
    except ImportError:
        return None
    return SentenceTransformer("paraphrase-multilingual-MiniLM-L12-v2")


def detect_paraphrases(text: str, corpus, threshold: float = PARAPHRASE_THRESHOLD):
    """Zwraca listę ParaphraseMatch. Pusta, gdy brak modelu embeddingowego."""
    model = _load_model()
    if model is None:
        return []

    import numpy as np

    doc_sents = split_sentences(text)
    if not doc_sents:
        return []
    doc_emb = model.encode(doc_sents, normalize_embeddings=True)

    matches: list[ParaphraseMatch] = []
    for src in corpus:
        src_sents = split_sentences(src.text)
        if not src_sents:
            continue
        src_emb = model.encode(src_sents, normalize_embeddings=True)
        sim = np.matmul(doc_emb, src_emb.T)  # podobieństwo kosinusowe (znormalizowane)
        for i, row in enumerate(sim):
            j = int(row.argmax())
            score = float(row[j])
            if score >= threshold:
                matches.append(ParaphraseMatch(
                    source_id=src.id, doc_sentence=doc_sents[i],
                    source_sentence=src_sents[j], similarity=round(score, 3)))
    matches.sort(key=lambda m: m.similarity, reverse=True)
    return matches
