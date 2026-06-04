"""Budowanie korpusu referencyjnego do analizy.

Korpus składa się z:
- wcześniej zgłoszonych prac z bazy wewnętrznej (status = done),
- statycznej bazy aktów prawnych,
- (opcjonalnie) wyników wyszukiwarki internetowej.

W środowisku produkcyjnym indeks tekstów trzymany jest w Elasticsearch /
bazie wektorowej; tutaj dla uproszczenia budujemy korpus z PostgreSQL.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Work, WorkStatus
from .services.similarity import ReferenceDoc

PALETTE = ["#ef4444", "#0ea5e9", "#a855f7", "#10b981", "#f97316", "#ec4899"]

LEGAL_CORPUS = [
    ReferenceDoc(
        id="legal-pswn", type="legal", color="#f59e0b",
        title="Ustawa Prawo o szkolnictwie wyższym i nauce",
        origin="Akt prawny (Dz.U. 2018 poz. 1668)",
        text=("Praca dyplomowa jest samodzielnym opracowaniem zagadnienia "
              "naukowego lub artystycznego albo dokonaniem artystycznym "
              "prezentującym ogólną wiedzę i umiejętności studenta związane "
              "ze studiami na danym kierunku, poziomie i profilu oraz "
              "umiejętności samodzielnego analizowania i wnioskowania.")),
]


def build_corpus(db: Session, exclude_work_id: str | None = None,
                 include_legal: bool = True) -> list[ReferenceDoc]:
    docs: list[ReferenceDoc] = []
    stmt = select(Work).where(Work.status == WorkStatus.done)
    for idx, work in enumerate(db.scalars(stmt)):
        if work.id == exclude_work_id or not work.extracted_text:
            continue
        docs.append(ReferenceDoc(
            id=work.id, type="internal",
            color=PALETTE[idx % len(PALETTE)],
            title=f"{work.title} ({work.reference_code})",
            author=work.author.full_name if work.author else "—",
            origin="Baza wewnętrzna uczelni",
            text=work.extracted_text))
    if include_legal:
        docs.extend(LEGAL_CORPUS)
    return docs
