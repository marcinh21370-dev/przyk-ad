"""Modele ORM (PostgreSQL)."""
from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import (JSON, DateTime, Enum, Float, ForeignKey, Integer,
                        String, Text, func)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


class Role(str, enum.Enum):
    student = "student"
    promotor = "promotor"
    admin = "admin"


class WorkStatus(str, enum.Enum):
    new = "new"
    queued = "queued"
    processing = "processing"
    done = "done"
    error = "error"


class Decision(str, enum.Enum):
    accepted = "accepted"
    revise = "revise"
    rejected = "rejected"


class Unit(Base):
    __tablename__ = "units"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String, nullable=False)
    users: Mapped[list["User"]] = relationship(back_populates="unit")


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String, unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String, nullable=False)
    password_hash: Mapped[str] = mapped_column(String, nullable=False)
    role: Mapped[Role] = mapped_column(Enum(Role), default=Role.student, nullable=False)
    unit_id: Mapped[str | None] = mapped_column(ForeignKey("units.id"), nullable=True)
    is_active: Mapped[bool] = mapped_column(default=True)
    gdpr_consent: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    unit: Mapped[Unit | None] = relationship(back_populates="users")
    works: Mapped[list["Work"]] = relationship(
        back_populates="author", foreign_keys="Work.author_id")


class Work(Base):
    __tablename__ = "works"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=_uuid)
    reference_code: Mapped[str] = mapped_column(String, unique=True, index=True)
    title: Mapped[str] = mapped_column(String, nullable=False)
    work_type: Mapped[str] = mapped_column(String, default="magisterska")
    author_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    promotor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    unit_id: Mapped[str | None] = mapped_column(ForeignKey("units.id"), nullable=True)

    original_filename: Mapped[str | None] = mapped_column(String, nullable=True)
    char_count: Mapped[int] = mapped_column(Integer, default=0)
    word_count: Mapped[int] = mapped_column(Integer, default=0)
    extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[WorkStatus] = mapped_column(Enum(WorkStatus), default=WorkStatus.new)
    decision: Mapped[Decision | None] = mapped_column(Enum(Decision), nullable=True)
    decision_comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    author: Mapped[User] = relationship(foreign_keys=[author_id], back_populates="works")
    report: Mapped["Report"] = relationship(
        back_populates="work", uselist=False, cascade="all, delete-orphan")


class Report(Base):
    __tablename__ = "reports"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=_uuid)
    work_id: Mapped[str] = mapped_column(ForeignKey("works.id"), unique=True)
    prp1: Mapped[float] = mapped_column(Float, default=0.0)
    prp2: Mapped[float] = mapped_column(Float, default=0.0)
    legal_coefficient: Mapped[float] = mapped_column(Float, default=0.0)
    prp1_phrases: Mapped[int] = mapped_column(Integer, default=0)
    prp2_phrases: Mapped[int] = mapped_column(Integer, default=0)
    # Pełny wynik analizy (źródła, fragmenty, manipulacje) jako JSON.
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    work: Mapped[Work] = relationship(back_populates="report")


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[str] = mapped_column(String, primary_key=True, default=_uuid)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    action: Mapped[str] = mapped_column(String, nullable=False)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
