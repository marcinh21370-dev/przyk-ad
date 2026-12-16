# Spis — inwentaryzacja z natury (PWA, offline)

Aplikacja webowa do spisu z natury na telefonie, terminalu i komputerze ze skanerem. Działa bez serwera i bez internetu. Każdy wpis mówi **co** (pozycja), **gdzie** (lokalizacja) i **ile** (ilość, jednostka, metoda, niepewność). Aplikacja nie zna stanu księgowego: liczy, kontroluje i eksportuje.

Plan: [docs/PLAN.md](docs/PLAN.md). Raporty: [etap 1 (pilotaż)](docs/RAPORT-ETAP-1.md), [etap 2 (kontrola)](docs/RAPORT-ETAP-2.md), [etap 3 (wizja)](docs/RAPORT-ETAP-3.md).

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

**Kody testowe do druku:** strona `kody-testowe.html` (adres aplikacji + `kody-testowe.html`). Jest na niej m.in. etykieta testowa skanera (SKN-11).

---

## Instrukcja spisu (dla liczących)

**Przed spisem (koordynator)**
1. **Nowy spis**: nazwa, pole spisowe, zespół, osoba materialnie odpowiedzialna.
2. Opcjonalnie wczytaj `kartoteka.csv`, `aliasy.csv` i `lokalizacje.csv` (bez ilości). Sprawdź raport importu.
3. **Ustawienia spisu**: prefiks etykiet lokalizacji (domyślnie `L-`), prefiks numerów inwentarzowych, **wagi** (działka d, a jeśli jest świadectwo wzorcowania — niepewność standardowa u = U/2) i **typy rolek** (zmierzona średnica piasty).
4. **Generuj kod**: telefon koordynatora pokazuje kod QR (kilka części, zmieniają się same). Na pozostałych telefonach: **Dołącz do spisu (kod)** i aparat na kod. Bez aparatu: **Eksportuj pakiet spisu (plik)** i w oknie „Dołącz” → **Plik pakietu**.

**Start sesji**
1. Wybierz spis → wpisz osobę lub zespół → **Rozpocznij sesję**.
2. **Test skanera**: zeskanuj etykietę testową. Komunikat „separatory dochodzą” = skaner gotowy. Bez testu kody 2D ze skanera są odrzucane. Przy pracy wyłącznie kamerą wybierz **Pomiń**.

**Liczenie**
1. **Zeskanuj lokalizację** albo dotknij **„lub wpisz / wybierz z listy”** i wpisz jej nazwę (np. „Regał przy oknie”, gdy regał nie ma etykiety). Jej kod jest zawsze u góry dużymi literami, a pod spodem lista **„Policzone w …”**: co już policzono w tej lokalizacji (sumy na pozycję). **Wybierz lok.** pokazuje najpierw lokalizacje odwiedzone w tej sesji, więc łatwo wrócić do poprzedniej i ją sprawdzić; można też wpisać nową. Skan towaru bez lokalizacji kończy się komunikatem „Najpierw lokalizacja”.
2. **Towar (tryb „Skan → ilość”):** skan → wpisz ilość klawiaturą aplikacji (np. `12×24+7`) → **Zapisz**. Karton z przelicznikiem podpowiada ilość sam. **Opakowania** liczą palety × kartony × sztuki + luzem.
3. **Tryb „Skan = +1”:** każdy skan ze skanera to +1 (albo + przelicznik kartonu). Kamerą dodajesz dopiero po dotknięciu **Dodaj**. **Licznik**: przyciski +1 / −1 / +10.
4. **Rolka SMD:** skan etykiety (jeden kod 2D albo po kolei 1P, Q, 1T) → „Fabryczna plomba nienaruszona?” **Tak** → **Zapisz** (ilość z etykiety). **Nie** → **Średnica**, **Waga** albo **Ręcznie** → **Zapisz**. **Rolki w worku MBB nie otwieraj** do liczenia; przy nienaruszonej plombie liczy się ilość z etykiety.
5. **Środek trwały:** skan numeru inwentarzowego → opcjonalnie stan → **Zapisz** (ilość 1).
6. **Drobnica (waga):** skan → **Waga** → próbka: liczba sztuk n_s, waga, masa (dla rozrzutu mas dodaj co najmniej 3 próbki po n_s sztuk) → masa netto całości **z odsypaną z powrotem próbką** (jeśli próbka zostaje obok, odznacz pole, a aplikacja ją doliczy) → wynik „n ± U (szacunek)” → **Zapisz**. Przy kolejnej lokalizacji tej samej pozycji aplikacja podsuwa próbkę z profilu: ważysz już tylko całość.
7. **Rolka bez plomby — średnica:** **Nie** → **Średnica** → typ rolki → zmierzona średnica nawoju D → **Zapisz**. Wzorzec powstaje z rolek o znanej ilości: przy **Tak** (plomba) wpisz też D — to punkt kalibracji. Komunikat „prawie pusta” oznacza: policz ręcznie albo wagą.
8. **Karton w połowie pełny — wzorzec kartonu:** ekran główny → **Baza danych** → **Folder etykiet** → **Dodaj etykietę** (sztuki i MasaR są opcjonalne; bez nich etykieta to samo zdjęcie) → przypisz ją do regału (Baza danych → regał → „Z folderu etykiet”); przy liczeniu działa tylko etykieta przypisana do regału. → zdjęcie etykiety kartonu (aparat lub galeria): kod, kody detali (QR P_/S_/K_), nazwa, Sztuk, MasaR, MasaW i Tara wpiszą się same (OCR w telefonie, bez internetu; czytnik ~7 MB pobiera się przy pierwszym użyciu) — sprawdź je i popraw; etykieta bez kodu kreskowego (np. „Nazwa detalu: OP-933-D”, „Ilość : 400 sztuk”): kodem jest nazwa; **Zdjęcie detalu (obudowy)** pokaże się po skanie razem z opisem → sztuk w pełnym kartonie, MasaR (jedna, jak na etykiecie; dla kompletu to masa całego kompletu), MasaW (informacyjnie), tara domyślna (opcjonalnie) → **Zapisz**. Przy liczeniu etykietę rozpoznają 3 sposoby: kod kreskowy, kod detalu (QR/skaner, P_/S_/K_) albo nazwa (OP-933-D) — wpisana w „Kod ręcznie” lub odczytana przyciskiem **Zdjęcie etykiety**; widać zdjęcie detalu, etykiety i dane. **Pełny karton: N** albo **Waga z wzorca** → wybierz tarę z listy (albo **+ Dodaj tarę**: nazwa i gramy) → masa kartonu → sztuki = (masa − tara) ÷ MasaR. Listę tar prowadzi się też w **Baza danych → Tary**. Pole **MasaR z etykiety tego kartonu**: gdy karton ma inną MasaR niż wzorzec, liczy się z niej; różnica do ±8,3 % (np. 24 → 26 g) jest podświetlona, większa wymaga potwierdzenia. Dla kompletu wynik pokazuje też sztuki detali. W arkuszu XLSX (Sumy) kolumna **Kartonów** mówi, ile kartonów zeskanowano. Kody detali kompletu zaczynają się od P_, S_ albo K_. Wzorce przechodzą do innych telefonów w pakiecie spisu.
9. **Regały z bazy danych:** ekran główny → **Baza danych** → regał (na start Regał 1–5) → przypnij etykiety: zeskanuj je, wpisz kod (z nazwą) albo zaznacz wzorce kartonów. Kod należy do jednego regału. Bazę zmienia się tylko tam. Przy liczeniu rozwiń **„Regały z bazy”** pod lokalizacją i wybierz regał. Skan rzeczy z innego regału daje błąd „To jest z regału „Regał 3”. Ustaw Regał 3 i zeskanuj ponownie.” i niczego nie zapisuje; rzeczy spoza bazy liczą się normalnie.
10. **Liczenie ze zdjęcia** (drobne części na tacy, kartony na palecie): skan → **Zdjęcie** (albo **Menu → Liczenie ze zdjęcia**) → zrób zdjęcie → **Podpowiedz** stawia propozycje znaczników. Dotknięcie obiektu dodaje znacznik, dotknięcie znacznika go usuwa; **+**/**−** to powiększenie, **Cofnij** cofa ostatnią zmianę. Żółte znaczniki to zlepione obiekty — dodaj brakujące. **Zatwierdź N**: ilość = liczba znaczników, miniatura ze znacznikami zostaje jako dowód.
11. **Statusy w kamerze** (**Menu → Statusy w kamerze**): kamera pokazuje przy unikalnych ID: zielony — policzony w tej sesji, czerwony — konflikt (inna lokalizacja albo dwa razy), szary — jeszcze niepoliczony. **Tryb seryjny**: wpisz początek ID (np. `INV-`); nowe ID z kadru trafiają na listę, **Zatwierdź N** zapisuje całą listę jednym dotknięciem (przy etykietach z ilością to potwierdzenie nienaruszonych plomb). Tylko etykiety widoczne z przodu: kartony, szafy narzędziowe — nie rolki stojące krawędzią ani w workach. Lokalizację ustawiasz skanerem.
12. Na koniec lokalizacji: **Zakończ lokalizację**, a gdy lokalizacja jest pusta, **Pusta**. Bieżąca lokalizacja się zeruje.

**Kopia:** co 30 minut lub co 200 wpisów pojawia się pasek „Zrób kopię poza telefonem” — dotknij **Eksportuj JSON** i wyślij plik (np. do koordynatora).

**Sygnały:** krótki wysoki dźwięk i zielony błysk = zapisane. Dwa tony i pomarańczowy = ostrzeżenie (np. duplikat, „Ta sama rolka, druga etykieta?”). Niski długi dźwięk i czerwony = błąd, **nic nie zapisano**. Przeczytaj komunikat.

**Pomyłki:** **Cofnij ostatni** cofa ostatni wpis. **Menu → Wszystkie wpisy** pozwala skorygować albo cofnąć dowolny wpis (z powodem). **Przelicz od nowa** zastępuje wszystkie wpisy tej lokalizacji z Twojej sesji nowym liczeniem. Nic nie jest kasowane: korekty to nowe wpisy, widoczne w historii.

**Koniec:** **Menu → Podsumowanie** → eksport **JSON** (pełna kopia z sumą SHA-256), **XLSX** (dla ludzi), **CSV** (dla systemów). Plik wyślij lub zapisz poza telefonem. **Arkusz do druku** daje protokół z ilościami, miejscem na podpisy i sumą SHA-256 ostatniego pliku JSON (eksportuj JSON przed drukiem). Potem **Zamknij sesję**: od tej chwili sesja jest tylko do odczytu i eksportu. Gdy telefon zawiedzie: **Formularz papierowy** na ekranie spisu (ten sam układ, puste wiersze).

**Runda 2 — kontrola na ślepo**
1. Koordynator: **Importuj sesje (JSON)** od wszystkich liczących → **X-ray → Raport różnic**. Na liście do ponownego liczenia są całe lokalizacje; odznacz zbędne (lokalizacji z u „nieokreśloną” odznaczyć się nie da) → **Eksportuj pakiet rundy 2**.
2. Kontrolujący (inna osoba): **Dołącz** pakietem rundy 2 → sesja **runda 2** → **Lista do przeliczenia** pokazuje tylko lokalizacje, bez kodów i ilości. Liczy się jak w rundzie 1. Na koniec eksport JSON i zamknięcie sesji.
3. Koordynator importuje sesje rundy 2 → raport różnic: zgodne / różnica / nieokreślona. Szacunki są zgodne, gdy |Δ| ≤ 2·√(u₁² + u₂²). Dotknięcie pozycji pokazuje pełną historię wpisów. Decyzję o różnicach podejmuje komisja.
4. W trakcie sesji rundy 2 urządzenie ukrywa dane innych sesji (także na urządzeniu koordynatora). W rundzie 2 część wyborów „plomba nienaruszona” jest losowo kierowana do potwierdzenia wagą.

**Problemy ze skanerem:** ekran **Diagnostyka skanera** (adres aplikacji + `#/diag`) pokazuje surowy odczyt (⟨GS⟩, ⟨RS⟩, ⟨EOT⟩), odstępy między znakami i wynik parsera. Gdy skan „nie wchodzi”, a znaki pojawiają się w polach, ustaw prefiks albo podnieś próg odstępu. Zawsze można też użyć **Kod ręcznie** (ta sama walidacja).
