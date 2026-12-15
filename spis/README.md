# Spis — inwentaryzacja z natury (PWA, offline)

Aplikacja webowa do spisu z natury na telefonie, terminalu i komputerze ze skanerem. Działa bez serwera i bez internetu. Każdy wpis mówi **co** (pozycja), **gdzie** (lokalizacja) i **ile** (ilość, jednostka, metoda, niepewność). Aplikacja nie zna stanu księgowego: liczy, kontroluje i eksportuje.

Etap 1 (pilotaż): plan w [docs/PLAN.md](docs/PLAN.md), raport w [docs/RAPORT-ETAP-1.md](docs/RAPORT-ETAP-1.md).

## Uruchomienie

Wymagany Node.js 22 LTS (albo 20.19+).

```bash
cd spis
```

```bash
npm install
```

```bash
npm run dev
```

Serwer deweloperski działa pod `http://localhost:5173` (bez service workera). Wersja produkcyjna, tak jak na hostingu:

```bash
npm run build
```

```bash
npm run preview
```

`npm run build` generuje stronę kodów testowych i ikony (`scripts/gen-test-codes.mjs`), sprawdza typy i buduje katalog `dist/`. Ten katalog to cała aplikacja: wystarczy go skopiować na hosting.

## Testy

Testy jednostkowe (parsery GS1/MH10/EAN, kalkulator, skaner w trybie klawiatury, sumy, korekty, CSV, XLSX, JSON):

```bash
npm test
```

Testy E2E (Playwright, Chromium; same zbudują aplikację i uruchomią podgląd na porcie 4173):

```bash
npm run e2e
```

Jeśli Chromium dla Playwright nie jest zainstalowany:

```bash
npx playwright install chromium
```

Skaner sprzętowy jest w testach symulowany zdarzeniami klawiatury (znaki sterujące jako Ctrl+] / Ctrl+^ / Ctrl+D), a kamera plikiem wideo (`--use-file-for-fake-video-capture`), który test generuje sam.

Surowe odczyty prawdziwych etykiet (AK-16) dopisuje się do `tests/fixtures/labels.txt`: plik z ekranu **Diagnostyka skanera → Eksportuj odczyty** ma już właściwy format.

## Wdrożenie na hosting HTTPS

Kamera i instalacja PWA wymagają HTTPS. Aplikacja używa ścieżek względnych, więc działa w katalogu głównym domeny i w podkatalogu. Wystarczy hosting statyczny.

- **GitHub Pages:** zbuduj aplikację i opublikuj zawartość `dist/`, np. na gałęzi `gh-pages` albo przez GitHub Actions („Upload Pages artifact” z katalogu `spis/dist`). Adres będzie w postaci `https://<konto>.github.io/<repozytorium>/`.
- **Netlify:** katalog bazowy `spis`, polecenie budowania `npm run build`, katalog publikacji `spis/dist`. Można też przeciągnąć katalog `dist` na stronę Netlify Drop.
- **Serwer firmowy (nginx, IIS, Apache):** skopiuj `dist/` do katalogu strony z certyfikatem HTTPS. Serwer musi zwracać `.wasm` z typem `application/wasm`, a `.webmanifest` z typem `application/manifest+json`. Plik `sw.js` serwuj z nagłówkiem `Cache-Control: no-cache`, żeby urządzenia widziały nowe wersje.

Po wdrożeniu nowej wersji urządzenia nie aktualizują się w trakcie otwartej sesji (DAN-8). Nowa wersja wchodzi po zamknięciu sesji, gdy użytkownik dotknie „Zainstaluj i uruchom ponownie” na ekranie głównym.

## Instalacja na urządzeniu

Pierwsze otwarcie musi być online. Potem aplikacja działa w całości bez sieci, łącznie z kamerą.

**Android (Chrome):** otwórz adres aplikacji → menu ⋮ → **Zainstaluj aplikację** (albo **Dodaj do ekranu głównego**). Uruchamiaj „Spis” z ikony. Zainstalowana aplikacja dostaje trwały zapis danych.

**iOS / iPadOS (Safari):** otwórz adres w Safari → **Udostępnij** (kwadrat ze strzałką) → **Do ekranu początkowego** → **Dodaj**. Spis i sesje zakładaj **tylko** w aplikacji z ekranu początkowego. Dane z karty Safari do niej nie przechodzą, a w samej karcie mogą zniknąć po kilku dniach nieużywania, dlatego w karcie aplikacja pokazuje tylko instrukcję instalacji.

**Komputer ze skanerem USB (Chrome lub Edge):** ikona instalacji na pasku adresu. Skaner ustaw w trybie klawiatury z sufiksem Enter. Zalecany prefiks `~` (ustaw go w skanerze i w aplikacji: **Ustawienia → Prefiks skanera**) i włączony identyfikator AIM.

**Kody testowe do druku:** na ekranie głównym przycisk **Kody testowe (druk)**, czyli strona `kody-testowe.html`. Jest na niej m.in. etykieta testowa skanera (SKN-11).

---

## Instrukcja spisu (dla liczących)

**Przed spisem (koordynator)**
1. **Nowy spis**: nazwa, pole spisowe, cut-off, zespół, osoba materialnie odpowiedzialna.
2. Opcjonalnie wczytaj `kartoteka.csv`, `aliasy.csv` i `lokalizacje.csv` (bez ilości). Sprawdź raport importu.
3. **Ustawienia spisu**: prefiks etykiet lokalizacji (domyślnie `L-`), prefiks numerów inwentarzowych, dokładność licznika RTG, typy rolek.
4. **Eksportuj pakiet spisu** i przekaż plik pozostałym urządzeniom. Na nich: **Dołącz (pakiet spisu)**.

**Start sesji**
1. Wybierz spis → wpisz osobę lub zespół → **Rozpocznij sesję**.
2. **Test skanera**: zeskanuj etykietę testową. Komunikat „separatory dochodzą” = skaner gotowy. Bez testu kody 2D ze skanera są odrzucane. Przy pracy wyłącznie kamerą wybierz **Pomiń**.

**Liczenie**
1. **Zeskanuj lokalizację.** Jej kod jest zawsze u góry dużymi literami. Skan towaru bez lokalizacji kończy się komunikatem „Najpierw lokalizacja”.
2. **Towar (tryb „Skan → ilość”):** skan → wpisz ilość klawiaturą aplikacji (np. `12×24+7`) → **Zapisz**. Karton z przelicznikiem podpowiada ilość sam. **Opakowania** liczą palety × kartony × sztuki + luzem.
3. **Tryb „Skan = +1”:** każdy skan ze skanera to +1 (albo + przelicznik kartonu). Kamerą dodajesz dopiero po dotknięciu **Dodaj**. **Licznik**: przyciski +1 / −1 / +10.
4. **Rolka SMD:** skan etykiety (jeden kod 2D albo po kolei 1P, Q, 1T) → „Fabryczna plomba nienaruszona?” **Tak** → **Zapisz** (ilość z etykiety). **Nie** → **Licznik RTG**: wpisz wynik albo zeskanuj go z wydruku → **Zapisz**. **Rolki w worku MBB nie otwieraj.** Liczy się ją wyłącznie licznikiem RTG przez worek.
5. **Środek trwały:** skan numeru inwentarzowego → opcjonalnie stan → **Zapisz** (ilość 1).
6. Na koniec lokalizacji: **Zakończ lokalizację**, a gdy lokalizacja jest pusta, **Pusta**. Bieżąca lokalizacja się zeruje.

**Sygnały:** krótki wysoki dźwięk i zielony błysk = zapisane. Dwa tony i pomarańczowy = ostrzeżenie (np. duplikat, „Ta sama rolka, druga etykieta?”). Niski długi dźwięk i czerwony = błąd, **nic nie zapisano**. Przeczytaj komunikat.

**Pomyłki:** **Cofnij ostatni** cofa ostatni wpis. **Menu → Wszystkie wpisy** pozwala skorygować albo cofnąć dowolny wpis (z powodem). **Przelicz od nowa** zastępuje wszystkie wpisy tej lokalizacji z Twojej sesji nowym liczeniem. Nic nie jest kasowane: korekty to nowe wpisy, widoczne w historii.

**Koniec:** **Menu → Podsumowanie** → eksport **JSON** (pełna kopia z sumą SHA-256), **XLSX** (dla ludzi), **CSV** (dla systemów). Plik wyślij lub zapisz poza telefonem. Potem **Zamknij sesję**: od tej chwili sesja jest tylko do odczytu i eksportu.

**Problemy ze skanerem:** **Diagnostyka skanera** pokazuje surowy odczyt (⟨GS⟩, ⟨RS⟩, ⟨EOT⟩), odstępy między znakami i wynik parsera. Gdy skan „nie wchodzi”, a znaki pojawiają się w polach, ustaw prefiks albo podnieś próg odstępu. Zawsze można też użyć **Kod ręcznie** (ta sama walidacja).
