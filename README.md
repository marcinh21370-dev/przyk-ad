# System Antyplagiatowy (SAP)

Aplikacja webowa do wykrywania plagiatu w pracach dyplomowych
(licencjackich, magisterskich, doktorskich), wzorowana funkcjonalnie na
**Jednolitym Systemie Antyplagiatowym (JSA)**. System porównuje tekst pracy
z bazami referencyjnymi i generuje interaktywny raport podobieństwa ze
współczynnikami PRP.

> 🇵🇱 Interfejs i raporty w języku polskim.

## Spis treści
- [Funkcjonalności](#funkcjonalności)
- [Stos technologiczny](#stos-technologiczny)
- [Struktura projektu](#struktura-projektu)
- [Szybki start — demo w przeglądarce](#szybki-start--demo-w-przeglądarce)
- [Uruchomienie pełnego stosu (Docker)](#uruchomienie-pełnego-stosu-docker)
- [Uruchomienie ręczne (dev)](#uruchomienie-ręczne-dev)
- [Algorytm porównywania tekstu](#algorytm-porównywania-tekstu)
- [Konta demonstracyjne](#konta-demonstracyjne)
- [Dokumentacja](#dokumentacja)

## Funkcjonalności

- **Wgrywanie pracy** — PDF, DOCX, ODT, TXT (limit 50 MB); ekstrakcja czystego
  tekstu z zachowaniem akapitów; metadane (liczba znaków/słów).
- **Wykrywanie manipulacji** — homoglify (cyrylica/greka → łacina), znaki
  o zerowej szerokości, mikrospacje, miękkie łączniki.
- **Analiza podobieństwa** — fingerprinting (shingling/n-gramy), miary Jaccarda
  i kosinusowa, baza wewnętrzna prac + akty prawne; opcjonalnie embeddingi
  semantyczne do wykrywania parafraz.
- **Współczynniki PRP** — PRP 1 (frazy ≥5 słów), PRP 2 (frazy ≥25 słów),
  osobny współczynnik dla aktów prawnych, lista najdłuższych fragmentów.
- **Raport** — interaktywny widok z podświetlonymi fragmentami (kolory wg
  źródła), lista źródeł z udziałem %, wizualizacja PRP, eksport do PDF, ocena
  promotora (zaakceptuj / do poprawy / odrzuć + komentarz).
- **Role** — Student / Promotor / Administrator (panele dostosowane do roli).
- **Bezpieczeństwo i RODO** — JWT, kontrola dostępu wg ról, logi audytowe,
  zgody na przetwarzanie, usuwanie danych.

## Stos technologiczny

| Warstwa | Technologia |
|---------|-------------|
| Frontend | React + TypeScript + Tailwind CSS (Vite) |
| Backend | Python + FastAPI (REST API) |
| Baza danych | PostgreSQL (metadane, raporty JSONB) |
| Indeks tekstów | Elasticsearch / baza wektorowa |
| Kolejka | Celery + Redis |
| Parsowanie | docx/odt (stdlib zip+xml), pdf (pypdf), txt |
| Uwierzytelnianie | JWT + bcrypt, role użytkowników |

## Struktura projektu

```
przyk-ad/
├── demo/
│   └── index.html            # Samodzielne demo w przeglądarce (cały algorytm)
├── backend/
│   ├── app/
│   │   ├── main.py           # FastAPI (punkt wejścia)
│   │   ├── config.py         # Konfiguracja (ENV)
│   │   ├── database.py       # SQLAlchemy
│   │   ├── models.py         # Modele ORM
│   │   ├── schemas.py        # Schematy Pydantic
│   │   ├── auth.py           # JWT + role
│   │   ├── corpus.py         # Budowa korpusu referencyjnego
│   │   ├── tasks.py          # Celery (kolejka analiz)
│   │   ├── seed.py           # Dane przykładowe
│   │   ├── routers/          # auth, works, admin
│   │   └── services/
│   │       ├── extraction.py     # Ekstrakcja tekstu z dokumentów
│   │       ├── manipulation.py   # Wykrywanie manipulacji + normalizacja
│   │       ├── similarity.py     # Algorytm podobieństwa + PRP
│   │       ├── semantic.py       # Wykrywanie parafraz (embeddingi)
│   │       └── report.py         # Eksport PDF
│   ├── examples/run_example.py   # Przykład działania algorytmu
│   ├── tests/test_similarity.py  # Testy jednostkowe
│   └── requirements.txt
├── frontend/
│   └── src/                  # React + TS (Login, Dashboard, Upload, Report)
├── db/schema.sql             # Schemat PostgreSQL
├── docs/API.md               # Dokumentacja endpointów
├── docs/ARCHITECTURE.md      # Architektura i przepływ analizy
└── docker-compose.yml        # Pełny stos jednym poleceniem
```

## Szybki start — demo w przeglądarce

Najprostszy sposób, by zobaczyć działanie systemu — **bez instalacji**:

```bash
# z katalogu repozytorium:
open demo/index.html        # macOS
xdg-open demo/index.html    # Linux
# lub po prostu otwórz plik demo/index.html w przeglądarce
```

Demo realizuje pełny przepływ (logowanie wg roli → pulpit → wgranie/wklejenie
pracy → wykrycie manipulacji → analiza → interaktywny raport → ocena promotora
→ eksport PDF). Cały algorytm działa lokalnie w przeglądarce — dane nie są
nigdzie wysyłane. Kliknij „Wczytaj przykładową pracę”, aby zobaczyć raport.

## Uruchomienie pełnego stosu (Docker)

```bash
docker compose up --build
```

Usługi:
- Frontend:  http://localhost:5173
- Backend (API + Swagger):  http://localhost:8000/docs
- PostgreSQL: `localhost:5432`, Redis: `localhost:6379`, Elasticsearch: `localhost:9200`

Baza zostaje zainicjalizowana danymi przykładowymi (`python -m app.seed`).

## Uruchomienie ręczne (dev)

### Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Przykład działania algorytmu (bez bazy danych):
python -m examples.run_example

# Testy:
pytest

# API (wymaga PostgreSQL + opcjonalnie Redis):
export DATABASE_URL=postgresql+psycopg://sap:sap@localhost:5432/sap
python -m app.seed
uvicorn app.main:app --reload
```

### Frontend
```bash
cd frontend
npm install
echo "VITE_API_URL=http://localhost:8000/api" > .env
npm run dev
```

## Algorytm porównywania tekstu

Plik: `backend/app/services/similarity.py`. Skrót działania:

1. **Normalizacja** — usunięcie znaków zerowej szerokości i mikrospacji,
   ujednolicenie homoglifów (cyrylica/greka → łacina).
2. **Fingerprinting** — rozbicie tekstu na n-gramy słowne (shingling, n=5).
3. **Indeks odwrócony** — `shingle → źródło`; jednym przejściem po pracy
   wyznaczamy „właściciela” każdego słowa.
4. **Fragmenty** — sklejanie ciągłych trafień tego samego źródła.
5. **Współczynniki** — PRP 1 (≥5 słów), PRP 2 (≥25 słów), akty prawne;
   dla każdego źródła miary Jaccarda i kosinusowa.

Przykładowe wyjście (`python -m examples.run_example`):

```
PRP 1 (frazy ≥5 słów):   76.3%   (3 fraz)
PRP 2 (frazy ≥25 słów):  58.1%   (2 fraz)
Akty prawne:             29.0%
Wykryte manipulacje:
  [BAD ] Homoglify (obce alfabety) — 1: Podmienione znaki: „о”×1
Źródła zapożyczeń:
   29.0%  Praca: "Sieci neuronowe w klasyfikacji obrazów" (2021)  Jaccard=0.219 cosine=0.545
```

## Konta demonstracyjne

Po `python -m app.seed`:

| Rola | E-mail | Hasło |
|------|--------|-------|
| Administrator | `admin@uczelnia.pl` | `admin123` |
| Promotor | `promotor@uczelnia.pl` | `promotor123` |
| Student | `marcinh21370@gmail.com` | `student123` |

## Dokumentacja
- [docs/API.md](docs/API.md) — endpointy REST API
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — architektura i przepływ analizy
- Swagger UI: `http://localhost:8000/docs` (po uruchomieniu backendu)

---
*Projekt edukacyjny — demonstracja działania systemu antyplagiatowego.*
