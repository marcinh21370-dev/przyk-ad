"""Ekstrakcja czystego tekstu z dokumentów (PDF, DOCX, ODT, TXT).

Zachowuje podział na akapity. Biblioteki parsujące są opcjonalne — jeśli nie
są zainstalowane, funkcja zgłasza czytelny błąd dla danego formatu.
"""
from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass

SUPPORTED = {".pdf", ".docx", ".odt", ".txt"}
MAX_BYTES = 50 * 1024 * 1024  # 50 MB


@dataclass
class ExtractedDocument:
    text: str
    paragraphs: list[str]
    char_count: int
    word_count: int

    @classmethod
    def from_text(cls, text: str) -> "ExtractedDocument":
        paras = [p.strip() for p in text.replace("\r\n", "\n").split("\n\n") if p.strip()]
        words = len([w for w in text.split() if w])
        return cls(text=text, paragraphs=paras, char_count=len(text), word_count=words)


def extract(filename: str, data: bytes) -> ExtractedDocument:
    if len(data) > MAX_BYTES:
        raise ValueError("Plik przekracza limit 50 MB.")
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in SUPPORTED:
        raise ValueError(f"Nieobsługiwany format: {ext or 'brak rozszerzenia'}.")

    if ext == ".txt":
        return ExtractedDocument.from_text(data.decode("utf-8", errors="replace"))
    if ext == ".docx":
        return ExtractedDocument.from_text(_extract_docx(data))
    if ext == ".odt":
        return ExtractedDocument.from_text(_extract_odt(data))
    if ext == ".pdf":
        return ExtractedDocument.from_text(_extract_pdf(data))
    raise ValueError(f"Nieobsługiwany format: {ext}")


def _extract_docx(data: bytes) -> str:
    """DOCX = ZIP z word/document.xml. Czytamy <w:p> jako akapity."""
    import xml.etree.ElementTree as ET
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        xml = z.read("word/document.xml")
    root = ET.fromstring(xml)
    paras = []
    for p in root.iter(f"{ns}p"):
        text = "".join(t.text or "" for t in p.iter(f"{ns}t"))
        if text.strip():
            paras.append(text)
    return "\n\n".join(paras)


def _extract_odt(data: bytes) -> str:
    """ODT = ZIP z content.xml. Czytamy elementy <text:p>."""
    import xml.etree.ElementTree as ET
    ns = "{urn:oasis:names:tc:opendocument:xmlns:text:1.0}"
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        xml = z.read("content.xml")
    root = ET.fromstring(xml)
    paras = []
    for p in root.iter(f"{ns}p"):
        text = "".join(p.itertext())
        if text.strip():
            paras.append(text)
    return "\n\n".join(paras)


def _extract_pdf(data: bytes) -> str:
    """Wymaga biblioteki pypdf (opcjonalna zależność)."""
    try:
        from pypdf import PdfReader
    except ImportError as exc:  # pragma: no cover
        raise ValueError(
            "Ekstrakcja PDF wymaga biblioteki 'pypdf' (pip install pypdf).") from exc
    reader = PdfReader(io.BytesIO(data))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n\n".join(p for p in pages if p.strip())
