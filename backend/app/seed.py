"""Inicjalizacja bazy danych przykładowymi danymi.

Uruchomienie (z katalogu backend/):
    python -m app.seed
"""
from __future__ import annotations

from .auth import hash_password
from .database import Base, SessionLocal, engine
from .models import Report, Role, Unit, User, Work, WorkStatus
from .services.similarity import ReferenceDoc, analyze

SAMPLE_THESIS = (
    "Wprowadzenie do tematyki uczenia maszynowego.\n\n"
    "Uczenie maszynowe jest poddziedziną sztucznej inteligencji zajmującą się "
    "algorytmami, które poprawiają swoje działanie na podstawie doświadczenia. "
    "W niniejszej pracy skupiono się na klasyfikacji obrazów medycznych.\n\n"
    "Sztuczne sieci neuronowe stanowią jeden z najważniejszych modeli uczenia "
    "maszynowego. Inspirowane są budową biologicznego układu nerwowego i "
    "składają się z połączonych ze sobą neuronów ułożonych w warstwy."
)

REFERENCE = ReferenceDoc(
    id="ref", type="internal", title="Praca referencyjna",
    text="Sztuczne sieci neuronowe stanowią jeden z najważniejszych modeli "
         "uczenia maszynowego. Inspirowane są budową biologicznego układu "
         "nerwowego i składają się z połączonych ze sobą neuronów.")


def run() -> None:
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    db = SessionLocal()
    try:
        unit = Unit(name="Wydział Informatyki")
        db.add(unit)
        db.flush()

        admin = User(email="admin@uczelnia.pl", full_name="mgr Anna Admin",
                     password_hash=hash_password("admin123"), role=Role.admin,
                     unit_id=unit.id, gdpr_consent=True)
        promotor = User(email="promotor@uczelnia.pl", full_name="dr hab. Ewa Wójcik",
                        password_hash=hash_password("promotor123"),
                        role=Role.promotor, unit_id=unit.id, gdpr_consent=True)
        student = User(email="marcinh21370@gmail.com", full_name="Marcin Hełka",
                       password_hash=hash_password("student123"),
                       role=Role.student, unit_id=unit.id, gdpr_consent=True)
        db.add_all([admin, promotor, student])
        db.flush()

        result = analyze(SAMPLE_THESIS, [REFERENCE])
        work = Work(
            reference_code="W-2026-0007",
            title="Uczenie maszynowe w klasyfikacji obrazów medycznych",
            work_type="magisterska", author_id=student.id, promotor_id=promotor.id,
            unit_id=unit.id, extracted_text=SAMPLE_THESIS,
            char_count=result.char_count, word_count=result.word_count,
            status=WorkStatus.done)
        db.add(work)
        db.flush()
        db.add(Report(work_id=work.id, prp1=result.prp1, prp2=result.prp2,
                      legal_coefficient=result.legal, prp1_phrases=result.prp1_phrases,
                      prp2_phrases=result.prp2_phrases, payload=result.to_dict()))
        db.commit()
        print("Baza zainicjalizowana.")
        print("Konta: admin@uczelnia.pl/admin123, promotor@uczelnia.pl/promotor123, "
              "marcinh21370@gmail.com/student123")
    finally:
        db.close()


if __name__ == "__main__":
    run()
