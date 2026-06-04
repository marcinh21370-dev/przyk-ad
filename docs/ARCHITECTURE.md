# Architektura systemu

```
┌──────────────┐      HTTPS/JWT      ┌─────────────────────┐
│  Frontend     │  ───────────────▶  │   Backend API        │
│  React + TS   │   REST /api        │   FastAPI            │
│  Tailwind     │  ◀───────────────  │                      │
└──────────────┘                     └─────────┬───────────┘
                                               │
                 ┌─────────────────────────────┼───────────────────────────┐
                 ▼                              ▼                           ▼
        ┌────────────────┐          ┌────────────────────┐       ┌──────────────────┐
        │  PostgreSQL     │          │  Redis + Celery     │       │  Elasticsearch /  │
        │  metadane,      │          │  kolejka analiz     │       │  baza wektorowa   │
        │  raporty (JSONB)│          │  (duże dokumenty)   │       │  indeks tekstów   │
        └────────────────┘          └─────────┬──────────┘       └──────────────────┘
                                               ▼
                                     ┌────────────────────┐
                                     │  Worker analizy      │
                                     │  extraction →        │
                                     │  manipulation →      │
                                     │  similarity →        │
                                     │  (semantic) → report │
                                     └────────────────────┘
```

## Przepływ analizy pracy

1. **Upload** (`POST /api/works`) — plik trafia do backendu.
2. **Ekstrakcja** (`services/extraction.py`) — czysty tekst z PDF/DOCX/ODT/TXT
   z zachowaniem akapitów; wykrycie metadanych (znaki, słowa).
3. **Kolejkowanie** (`tasks.py`) — zadanie do Celery/Redis (fallback: synchronicznie).
4. **Wykrywanie manipulacji** (`services/manipulation.py`) — homoglify,
   znaki zerowej szerokości, mikrospacje, miękkie łączniki; następnie normalizacja.
5. **Analiza podobieństwa** (`services/similarity.py`):
   - shingling (n-gramy słowne, n=5) → fingerprint,
   - indeks odwrócony shingle → źródło,
   - sklejanie trafień w fragmenty,
   - PRP1 (≥5 słów), PRP2 (≥25 słów), współczynnik aktów prawnych,
   - miary Jaccarda i kosinusowa per źródło.
6. **Parafrazy** (`services/semantic.py`, opcjonalnie) — embeddingi zdań,
   podobieństwo kosinusowe ≥ próg → kandydaci na parafrazy.
7. **Raport** — zapis JSON do PostgreSQL; eksport PDF (`services/report.py`).

## Współczynniki PRP (zgodne z konwencją JSA)

| Współczynnik | Definicja |
|--------------|-----------|
| **PRP 1** | udział słów należących do fraz ≥ 5 słów znalezionych w źródłach |
| **PRP 2** | udział słów należących do fraz ≥ 25 słów |
| **Akty prawne** | osobny współczynnik dla zapożyczeń ze źródeł typu `legal` |

## Bezpieczeństwo i zgodność

- **JWT** + role (`student`/`promotor`/`admin`), dependency `require_roles`.
- **Hasła** hashowane bcrypt (passlib).
- **Logi audytowe** — każda istotna operacja (login, upload, decyzja, usunięcie).
- **RODO** — zgoda przy rejestracji/wgraniu, endpoint usuwania danych (`DELETE`).
- **Szyfrowanie** — TLS w tranzycie; szyfrowanie kolumny `extracted_text`
  w spoczynku (pgcrypto / szyfrowanie na poziomie wolumenu) w produkcji.
- **Skalowalność** — kolejka Celery/Redis odciąża API przy dużych dokumentach;
  worker poziomo skalowalny.
