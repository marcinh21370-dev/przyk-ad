-- =====================================================================
-- System Antyplagiatowy (SAP) — schemat bazy danych PostgreSQL
-- =====================================================================
-- Metadane i raporty trzymane są w PostgreSQL; pełnotekstowy/wektorowy
-- indeks tekstów referencyjnych — w Elasticsearch / bazie wektorowej.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------- Typy ENUM -----------------------------
CREATE TYPE user_role     AS ENUM ('student', 'promotor', 'admin');
CREATE TYPE work_status   AS ENUM ('new', 'queued', 'processing', 'done', 'error');
CREATE TYPE work_decision AS ENUM ('accepted', 'revise', 'rejected');

-- ----------------------------- Jednostki -----------------------------
CREATE TABLE units (
    id   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL
);

-- ---------------------------- Użytkownicy ----------------------------
CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email         TEXT NOT NULL UNIQUE,
    full_name     TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          user_role NOT NULL DEFAULT 'student',
    unit_id       UUID REFERENCES units(id) ON DELETE SET NULL,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    gdpr_consent  BOOLEAN NOT NULL DEFAULT FALSE,   -- RODO: zgoda na przetwarzanie
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_users_email ON users(email);

-- ------------------------------- Prace -------------------------------
CREATE TABLE works (
    id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reference_code    TEXT NOT NULL UNIQUE,             -- np. W-2026-0007
    title             TEXT NOT NULL,
    work_type         TEXT NOT NULL DEFAULT 'magisterska',
    author_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    promotor_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    unit_id           UUID REFERENCES units(id) ON DELETE SET NULL,
    original_filename TEXT,
    char_count        INTEGER NOT NULL DEFAULT 0,
    word_count        INTEGER NOT NULL DEFAULT 0,
    extracted_text    TEXT,                            -- szyfrowane w spoczynku
    status            work_status NOT NULL DEFAULT 'new',
    decision          work_decision,
    decision_comment  TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_works_author ON works(author_id);
CREATE INDEX idx_works_status ON works(status);

-- ------------------------------ Raporty ------------------------------
CREATE TABLE reports (
    id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    work_id           UUID NOT NULL UNIQUE REFERENCES works(id) ON DELETE CASCADE,
    prp1              REAL NOT NULL DEFAULT 0,   -- frazy >= 5 słów (%)
    prp2              REAL NOT NULL DEFAULT 0,   -- frazy >= 25 słów (%)
    legal_coefficient REAL NOT NULL DEFAULT 0,   -- akty prawne (%)
    prp1_phrases      INTEGER NOT NULL DEFAULT 0,
    prp2_phrases      INTEGER NOT NULL DEFAULT 0,
    payload           JSONB NOT NULL DEFAULT '{}', -- źródła, fragmenty, manipulacje
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- --------------------------- Logi audytowe ---------------------------
CREATE TABLE audit_logs (
    id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    action     TEXT NOT NULL,
    detail     TEXT,
    ip_address TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_created ON audit_logs(created_at DESC);
