"""Generowanie raportu PDF z wyniku analizy.

Wykorzystuje reportlab (opcjonalna zależność). Gdy biblioteka nie jest
dostępna, zwraca prosty raport tekstowy jako bajty.
"""
from __future__ import annotations

import io


def build_pdf(work_title: str, author: str, payload: dict) -> bytes:
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.units import cm
        from reportlab.pdfgen import canvas
    except ImportError:
        return _build_txt(work_title, author, payload)

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    width, height = A4
    y = height - 2 * cm

    def line(text: str, size: int = 11, dy: float = 0.6 * cm, bold: bool = False):
        nonlocal y
        c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
        c.drawString(2 * cm, y, text[:95])
        y -= dy

    line("Raport podobieństwa — System Antyplagiatowy", 16, 1 * cm, bold=True)
    line(f"Tytuł: {work_title}", 12, 0.6 * cm)
    line(f"Autor: {author}", 11)
    y -= 0.3 * cm
    line(f"PRP 1 (frazy >= 5 slow):  {payload.get('prp1', 0):.1f}%", 12, bold=True)
    line(f"PRP 2 (frazy >= 25 slow): {payload.get('prp2', 0):.1f}%", 12, bold=True)
    line(f"Akty prawne:              {payload.get('legal', 0):.1f}%", 12, bold=True)
    y -= 0.3 * cm
    line("Zrodla zapozyczen:", 12, bold=True)
    for s in payload.get("sources", [])[:12]:
        line(f"  - {s['percent']:.1f}%  {s['title'][:70]}", 10, 0.5 * cm)
    y -= 0.3 * cm
    line("Najdluzsze fragmenty:", 12, bold=True)
    for i, f in enumerate(payload.get("longest", [])[:8], 1):
        line(f"  #{i} ({f['word_count']} slow): {f['text'][:65]}", 9, 0.45 * cm)

    c.showPage()
    c.save()
    return buf.getvalue()


def _build_txt(work_title: str, author: str, payload: dict) -> bytes:
    lines = [
        "RAPORT PODOBIENSTWA — System Antyplagiatowy",
        f"Tytul: {work_title}",
        f"Autor: {author}",
        "",
        f"PRP 1: {payload.get('prp1', 0):.1f}%",
        f"PRP 2: {payload.get('prp2', 0):.1f}%",
        f"Akty prawne: {payload.get('legal', 0):.1f}%",
        "",
        "Zrodla:",
    ]
    for s in payload.get("sources", []):
        lines.append(f"  {s['percent']:.1f}%  {s['title']}")
    return "\n".join(lines).encode("utf-8")
