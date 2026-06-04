"""Schematy Pydantic (walidacja wejścia/wyjścia API)."""
from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, EmailStr

from .models import Decision, Role, WorkStatus


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: Role
    full_name: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str
    password: str
    role: Role = Role.student
    unit_id: str | None = None
    gdpr_consent: bool = False


class UserOut(BaseModel):
    id: str
    email: EmailStr
    full_name: str
    role: Role
    is_active: bool

    class Config:
        from_attributes = True


class WorkOut(BaseModel):
    id: str
    reference_code: str
    title: str
    work_type: str
    status: WorkStatus
    decision: Decision | None
    char_count: int
    word_count: int
    created_at: datetime

    class Config:
        from_attributes = True


class DecisionRequest(BaseModel):
    decision: Decision
    comment: str | None = None


class ReportOut(BaseModel):
    work_id: str
    prp1: float
    prp2: float
    legal_coefficient: float
    prp1_phrases: int
    prp2_phrases: int
    payload: dict

    class Config:
        from_attributes = True
