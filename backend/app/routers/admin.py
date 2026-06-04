"""Panel administratora: użytkownicy, jednostki, statystyki, logi audytowe."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import hash_password, require_roles
from ..database import get_db
from ..models import AuditLog, Report, Role, Unit, User, Work
from ..schemas import UserCreate, UserOut

router = APIRouter(prefix="/admin", tags=["admin"],
                   dependencies=[Depends(require_roles(Role.admin))])


@router.get("/users", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db)):
    return list(db.scalars(select(User).order_by(User.created_at.desc())))


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(payload: UserCreate, db: Session = Depends(get_db)):
    user = User(email=payload.email, full_name=payload.full_name,
                password_hash=hash_password(payload.password), role=payload.role,
                unit_id=payload.unit_id, gdpr_consent=True)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.post("/units", status_code=201)
def create_unit(name: str, db: Session = Depends(get_db)):
    unit = Unit(name=name)
    db.add(unit)
    db.commit()
    return {"id": unit.id, "name": unit.name}


@router.get("/stats")
def stats(db: Session = Depends(get_db)):
    total_works = db.scalar(select(func.count(Work.id)))
    avg_prp1 = db.scalar(select(func.avg(Report.prp1))) or 0
    buckets = {"0-10%": 0, "10-25%": 0, "25-50%": 0, ">=50%": 0}
    for v in db.scalars(select(Report.prp1)):
        if v < 10:
            buckets["0-10%"] += 1
        elif v < 25:
            buckets["10-25%"] += 1
        elif v < 50:
            buckets["25-50%"] += 1
        else:
            buckets[">=50%"] += 1
    return {"total_works": total_works, "avg_prp1": round(float(avg_prp1), 1),
            "prp1_distribution": buckets}


@router.get("/audit")
def audit(limit: int = 100, db: Session = Depends(get_db)):
    logs = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit))
    return [{"time": log.created_at, "user_id": log.user_id, "action": log.action,
             "detail": log.detail, "ip": log.ip_address} for log in logs]
