"""Endpointy uwierzytelniania."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import create_access_token, get_current_user, hash_password, verify_password
from ..database import get_db
from ..models import AuditLog, User
from ..schemas import Token, UserCreate, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=Token)
def login(request: Request, form: OAuth2PasswordRequestForm = Depends(),
          db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == form.username))
    if not user or not verify_password(form.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED,
                            "Nieprawidłowy e-mail lub hasło.")
    db.add(AuditLog(user_id=user.id, action="login",
                    ip_address=request.client.host if request.client else None))
    db.commit()
    return Token(access_token=create_access_token(user), role=user.role,
                 full_name=user.full_name)


@router.post("/register", response_model=UserOut, status_code=201)
def register(payload: UserCreate, db: Session = Depends(get_db)):
    if db.scalar(select(User).where(User.email == payload.email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "E-mail już istnieje.")
    if not payload.gdpr_consent:
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "Wymagana zgoda na przetwarzanie danych (RODO).")
    user = User(email=payload.email, full_name=payload.full_name,
                password_hash=hash_password(payload.password), role=payload.role,
                unit_id=payload.unit_id, gdpr_consent=True)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user
