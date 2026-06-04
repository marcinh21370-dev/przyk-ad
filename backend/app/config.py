"""Konfiguracja aplikacji (zmienne środowiskowe)."""
from __future__ import annotations

import os
from functools import lru_cache


class Settings:
    APP_NAME: str = "System Antyplagiatowy (SAP)"
    API_PREFIX: str = "/api"

    DATABASE_URL: str = os.getenv(
        "DATABASE_URL", "postgresql+psycopg://sap:sap@localhost:5432/sap")
    REDIS_URL: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    ELASTICSEARCH_URL: str = os.getenv("ELASTICSEARCH_URL", "http://localhost:9200")

    JWT_SECRET: str = os.getenv("JWT_SECRET", "zmien-mnie-w-produkcji")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "120"))

    MAX_UPLOAD_BYTES: int = 50 * 1024 * 1024
    CORS_ORIGINS: list[str] = os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://localhost:3000").split(",")

    # Włącz semantyczne wykrywanie parafraz (wymaga sentence-transformers).
    ENABLE_SEMANTIC: bool = os.getenv("ENABLE_SEMANTIC", "false").lower() == "true"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
