# Dokumentacja API — System Antyplagiatowy (SAP)

Bazowy prefiks: `/api`. Uwierzytelnianie: nagłówek `Authorization: Bearer <JWT>`.
Pełna, interaktywna dokumentacja (OpenAPI/Swagger) dostępna jest pod adresem
`http://localhost:8000/docs` po uruchomieniu backendu.

## Uwierzytelnianie

### `POST /api/auth/login`
Logowanie. Treść jako `application/x-www-form-urlencoded` (OAuth2 password flow).

| Pole | Typ | Opis |
|------|-----|------|
| `username` | string | adres e-mail |
| `password` | string | hasło |

Odpowiedź `200`:
```json
{ "access_token": "eyJ...", "token_type": "bearer", "role": "promotor", "full_name": "dr hab. Ewa Wójcik" }
```

### `POST /api/auth/register`
Rejestracja konta (wymaga `gdpr_consent: true`).

```json
{ "email": "a@b.pl", "full_name": "Jan Kowalski", "password": "...", "role": "student", "gdpr_consent": true }
```

### `GET /api/auth/me`
Dane zalogowanego użytkownika.

## Prace dyplomowe

### `POST /api/works`  *(role: student, promotor)*
Wgranie pracy. Treść jako `multipart/form-data`:

| Pole | Typ | Opis |
|------|-----|------|
| `file` | plik | PDF/DOCX/ODT/TXT, maks. 50 MB |
| `title` | string | tytuł pracy |
| `work_type` | string | `licencjacka`/`magisterska`/`doktorska` |
| `gdpr_consent` | bool | wymagane `true` |

Po wgraniu praca trafia do kolejki analizy (Celery). Zwraca obiekt pracy ze statusem.

### `GET /api/works`
Lista prac widocznych dla użytkownika (student → własne; promotor → swojej jednostki; admin → wszystkie).

### `GET /api/works/{id}`
Szczegóły pojedynczej pracy.

### `GET /api/works/{id}/report`
Raport podobieństwa (JSON). Pole `payload` zawiera:
`prp1`, `prp2`, `legal`, `sources[]`, `fragments[]`, `longest[]`, `manipulation{}`.

```json
{
  "work_id": "…", "prp1": 18.4, "prp2": 6.1, "legal_coefficient": 3.2,
  "payload": {
    "prp1": 18.4, "prp2": 6.1, "legal": 3.2,
    "sources": [{ "id": "…", "title": "…", "percent": 12.3, "jaccard": 0.21, "cosine": 0.55, "color": "#ef4444" }],
    "longest": [{ "source_id": "…", "word_count": 27, "text": "…" }],
    "manipulation": { "suspicious": true, "findings": [{ "type": "Homoglify", "severity": "bad", "count": 4, "detail": "…" }] }
  }
}
```

### `GET /api/works/{id}/report.pdf`
Eksport raportu do PDF (`application/pdf`).

### `POST /api/works/{id}/decision`  *(role: promotor, admin)*
Ocena promotora.
```json
{ "decision": "accepted", "comment": "Praca spełnia wymogi." }
```
`decision` ∈ `accepted` | `revise` | `rejected`.

### `DELETE /api/works/{id}`
Usunięcie pracy i jej danych (RODO — prawo do bycia zapomnianym).

## Panel administratora *(role: admin)*

| Metoda | Ścieżka | Opis |
|--------|---------|------|
| `GET` | `/api/admin/users` | lista użytkowników |
| `POST` | `/api/admin/users` | utworzenie użytkownika |
| `POST` | `/api/admin/units` | utworzenie jednostki |
| `GET` | `/api/admin/stats` | statystyki (rozkład PRP 1) |
| `GET` | `/api/admin/audit` | logi audytowe |

## Kody błędów
| Kod | Znaczenie |
|-----|-----------|
| `400` | brak zgody RODO / nieprawidłowe dane |
| `401` | brak/wygasły token |
| `403` | brak uprawnień roli |
| `404` | zasób nie istnieje / raport niegotowy |
| `409` | konflikt (e-mail istnieje) |
| `422` | nieobsługiwany format / błąd ekstrakcji |
