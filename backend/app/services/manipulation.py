"""Wykrywanie prób manipulacji tekstem oraz normalizacja.

Obsługiwane techniki obejścia systemów antyplagiatowych:
- homoglify: podmiana liter łacińskich na wizualnie identyczne znaki
  z innych alfabetów (cyrylica, greka),
- znaki o zerowej szerokości (zero-width space/joiner/non-joiner, BOM),
- mikrospacje i nietypowe białe znaki (np. \\u00A0, \\u2009, \\u200A),
- miękkie łączniki (soft hyphen) wstawiane wewnątrz wyrazów.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

# Podzbiór najczęściej wykorzystywanych homoglifów: znak -> odpowiednik łaciński.
HOMOGLYPHS: dict[str, str] = {
    # cyrylica
    "а": "a", "е": "e", "о": "o", "с": "c", "р": "p", "х": "x", "у": "y",
    "к": "k", "м": "m", "н": "h", "т": "t", "в": "b", "і": "i", "ѕ": "s",
    "ј": "j", "ԁ": "d", "ɡ": "g",
    "А": "A", "Е": "E", "О": "O", "С": "C", "Р": "P", "Х": "X", "У": "Y",
    "К": "K", "М": "M", "Н": "H", "Т": "T", "В": "B",
    # greka
    "α": "a", "ο": "o", "ρ": "p", "ε": "e", "ν": "v", "τ": "t", "κ": "k",
    "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K",
}

ZERO_WIDTH = re.compile("[​‌‍⁠﻿]")
# Spacje inne niż zwykła U+0020: NBSP, cienkie/włoskowe, ideograficzna itd.
SUSPICIOUS_SPACES = re.compile("[  -   　]")
SOFT_HYPHEN = re.compile("­")


@dataclass
class ManipulationFinding:
    type: str
    severity: str  # "warn" | "bad"
    count: int
    detail: str


@dataclass
class ManipulationReport:
    findings: list[ManipulationFinding] = field(default_factory=list)

    @property
    def suspicious(self) -> bool:
        return any(f.severity == "bad" for f in self.findings)

    def to_dict(self) -> dict:
        return {
            "suspicious": self.suspicious,
            "findings": [f.__dict__ for f in self.findings],
        }


def detect_manipulation(raw: str) -> ManipulationReport:
    """Zwraca listę wykrytych prób manipulacji w surowym tekście."""
    report = ManipulationReport()

    homo: dict[str, int] = {}
    for ch in raw:
        if ch in HOMOGLYPHS:
            homo[ch] = homo.get(ch, 0) + 1
    if homo:
        total = sum(homo.values())
        detail = ", ".join(f"„{c}”×{n}" for c, n in sorted(homo.items()))
        report.findings.append(ManipulationFinding(
            "Homoglify (obce alfabety)", "bad", total,
            f"Podmienione znaki: {detail}"))

    zw = len(ZERO_WIDTH.findall(raw))
    if zw:
        report.findings.append(ManipulationFinding(
            "Znaki o zerowej szerokości", "bad", zw,
            "Niewidoczne znaki sterujące wstawione w treść."))

    ss = len(SUSPICIOUS_SPACES.findall(raw))
    if ss:
        report.findings.append(ManipulationFinding(
            "Mikrospacje / nietypowe odstępy", "warn", ss,
            "Spacje o niestandardowej szerokości."))

    sh = len(SOFT_HYPHEN.findall(raw))
    if sh:
        report.findings.append(ManipulationFinding(
            "Miękkie łączniki", "warn", sh,
            "Ukryte znaki podziału wyrazów wewnątrz słów."))

    return report


def normalize_text(raw: str) -> str:
    """Usuwa manipulacje i ujednolica tekst przed analizą podobieństwa."""
    text = unicodedata.normalize("NFKC", raw)
    text = ZERO_WIDTH.sub("", text)
    text = SOFT_HYPHEN.sub("", text)
    text = SUSPICIOUS_SPACES.sub(" ", text)
    text = "".join(HOMOGLYPHS.get(ch, ch) for ch in text)
    return text
