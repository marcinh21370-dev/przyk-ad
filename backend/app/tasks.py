"""Kolejkowanie analiz (Celery + Redis).

Duże dokumenty analizowane są asynchronicznie. Jeśli Celery nie jest
skonfigurowane/uruchomione, `enqueue_analysis` wykonuje analizę synchronicznie
(tryb deweloperski), dzięki czemu API działa bez brokera.
"""
from __future__ import annotations

from .config import settings

try:
    from celery import Celery
    celery_app = Celery("sap", broker=settings.REDIS_URL, backend=settings.REDIS_URL)
    celery_app.conf.task_track_started = True
except Exception:  # pragma: no cover
    celery_app = None


def _run_analysis(work_id: str) -> None:
    """Pobiera pracę, buduje korpus, wykonuje analyze() i zapisuje raport."""
    from .corpus import build_corpus
    from .database import SessionLocal
    from .models import Report, Work, WorkStatus
    from .services.similarity import analyze

    db = SessionLocal()
    try:
        work = db.get(Work, work_id)
        if work is None or not work.extracted_text:
            return
        work.status = WorkStatus.processing
        db.commit()

        corpus = build_corpus(db, exclude_work_id=work.id)
        result = analyze(work.extracted_text, corpus)

        report = work.report or Report(work_id=work.id)
        report.prp1 = result.prp1
        report.prp2 = result.prp2
        report.legal_coefficient = result.legal
        report.prp1_phrases = result.prp1_phrases
        report.prp2_phrases = result.prp2_phrases
        report.payload = result.to_dict()
        db.add(report)
        work.status = WorkStatus.done
        db.commit()
    except Exception:
        if work:
            work.status = WorkStatus.error
            db.commit()
        raise
    finally:
        db.close()


if celery_app is not None:
    run_analysis_task = celery_app.task(name="sap.run_analysis")(_run_analysis)
else:  # pragma: no cover
    run_analysis_task = None


def enqueue_analysis(work_id: str) -> None:
    """Stawia analizę w kolejce; fallback: wykonanie synchroniczne."""
    if run_analysis_task is not None:
        try:
            run_analysis_task.delay(work_id)
            return
        except Exception:
            pass
    _run_analysis(work_id)
