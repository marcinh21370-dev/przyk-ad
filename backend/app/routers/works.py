"""Endpointy prac dyplomowych: wgrywanie, lista, raport, ocena."""
from __future__ import annotations

import random
from datetime import datetime

from fastapi import (APIRouter, Depends, File, Form, HTTPException, Request,
                     UploadFile, status)
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import (AuditLog, Decision, Report, Role, User, Work, WorkStatus)
from ..schemas import DecisionRequest, ReportOut, WorkOut
from ..services.extraction import extract
from ..services.report import build_pdf
from ..tasks import enqueue_analysis

router = APIRouter(prefix="/works", tags=["works"])


def _reference_code() -> str:
    return f"W-{datetime.now().year}-{random.randint(1, 9999):04d}"


def _audit(db: Session, user: User, action: str, detail: str, request: Request):
    db.add(AuditLog(user_id=user.id, action=action, detail=detail,
                    ip_address=request.client.host if request.client else None))


@router.post("", response_model=WorkOut, status_code=201)
async def upload_work(
    request: Request,
    file: UploadFile = File(...),
    title: str = Form(...),
    work_type: str = Form("magisterska"),
    gdpr_consent: bool = Form(False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Wgranie pracy: ekstrakcja tekstu + zakolejkowanie analizy."""
    if not gdpr_consent:
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "Wymagana zgoda RODO na przetwarzanie pracy.")
    data = await file.read()
    try:
        doc = extract(file.filename or "plik.txt", data)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))

    work = Work(
        reference_code=_reference_code(), title=title, work_type=work_type,
        author_id=user.id, unit_id=user.unit_id,
        original_filename=file.filename, extracted_text=doc.text,
        char_count=doc.char_count, word_count=doc.word_count,
        status=WorkStatus.queued)
    db.add(work)
    _audit(db, user, "work.upload", f"{work.reference_code}: {title}", request)
    db.commit()
    db.refresh(work)

    enqueue_analysis(work.id)
    db.refresh(work)
    return work


@router.get("", response_model=list[WorkOut])
def list_works(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    stmt = select(Work).order_by(Work.created_at.desc())
    if user.role == Role.student:
        stmt = stmt.where(Work.author_id == user.id)
    elif user.role == Role.promotor:
        stmt = stmt.where((Work.promotor_id == user.id) | (Work.unit_id == user.unit_id))
    return list(db.scalars(stmt))


def _get_work_or_403(work_id: str, user: User, db: Session) -> Work:
    work = db.get(Work, work_id)
    if work is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Praca nie istnieje.")
    if user.role == Role.student and work.author_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Brak dostępu do tej pracy.")
    return work


@router.get("/{work_id}", response_model=WorkOut)
def get_work(work_id: str, user: User = Depends(get_current_user),
             db: Session = Depends(get_db)):
    return _get_work_or_403(work_id, user, db)


@router.get("/{work_id}/report", response_model=ReportOut)
def get_report(work_id: str, user: User = Depends(get_current_user),
               db: Session = Depends(get_db)):
    work = _get_work_or_403(work_id, user, db)
    if work.report is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND,
                            "Raport jeszcze nie jest gotowy.")
    return work.report


@router.get("/{work_id}/report.pdf")
def get_report_pdf(work_id: str, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    work = _get_work_or_403(work_id, user, db)
    if work.report is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Raport niegotowy.")
    pdf = build_pdf(work.title, work.author.full_name, work.report.payload)
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition":
                             f'attachment; filename="raport-{work.reference_code}.pdf"'})


@router.post("/{work_id}/decision", response_model=WorkOut)
def set_decision(work_id: str, payload: DecisionRequest, request: Request,
                 user: User = Depends(require_roles(Role.promotor, Role.admin)),
                 db: Session = Depends(get_db)):
    """Ocena promotora: zaakceptuj / do poprawy / odrzuć + komentarz."""
    work = db.get(Work, work_id)
    if work is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Praca nie istnieje.")
    work.decision = payload.decision
    work.decision_comment = payload.comment
    work.promotor_id = user.id
    _audit(db, user, "work.decision",
           f"{work.reference_code}: {payload.decision.value}", request)
    db.commit()
    db.refresh(work)
    return work


@router.delete("/{work_id}", status_code=204)
def delete_work(work_id: str, request: Request,
                user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Usunięcie pracy i jej danych (RODO — prawo do bycia zapomnianym)."""
    work = _get_work_or_403(work_id, user, db)
    _audit(db, user, "work.delete", work.reference_code, request)
    db.delete(work)
    db.commit()
