# Raport — etap 1 (pilotaż)

Zakres zgodnie z sekcją 8: spis, pakiet spisu i sesje rundy 1; POZ; SKN; LCZ bez rundy 2; KAL-1, KAL-2; XR-3; DAN-1…4, DAN-8, DAN-9; NF.

## 1. Wyniki testów

| Zestaw | Wynik |
|---|---|
| Vitest (`npm test`) | **71/71** w 6 plikach |
| Playwright E2E (`npm run e2e`, build produkcyjny z service workerem i CSP) | **14/14** |

Pomiary z testów E2E (kontener CI, Chromium bez GPU):
- **NF-2**, skan → zapis → sygnał przy 10 000 wpisach w sesji: mediana 4–5 ms, maksimum 18–20 ms (wymóg ≤ 300 ms). Lista 10 030 wpisów otwiera się w 0,4–0,9 s i renderuje tylko widoczne wiersze.
- **Kamera**, od włączenia do rozpoznania EAN-13 z pliku wideo: 0,37–0,39 s, łącznie z uruchomieniem kamery i ZXing WASM (wymóg ≤ 1 s).
- **AK-11**: 6 przebiegów, za każdym razem proces przeglądarki zabity (SIGKILL) w losowym momencie, 0–30 ms po losowym potwierdzeniu (17., 20., 25., 40., 72., 73.), gdy kolejne skany były jeszcze w toku. Brakujących potwierdzonych wpisów: **0**.

### Kryteria akceptacji etapu 1

| AK | Gdzie sprawdzone | Wynik |
|---|---|---|
| AK-1 | `scan.test.ts`, E2E P1 (zły EAN: sygnał błędu, brak zapisu; `]E0`) | ✓ |
| AK-2 | `scan.test.ts` (AIM `]d2`, nawiasy, zamiennik `\|`) | ✓ |
| AK-3 | `scan.test.ts`; E2E P3 (2D przez skaner z ⟨GS⟩⟨RS⟩⟨EOT⟩; trzy kody 1D w jednym wpisie) | ✓ |
| AK-4 | `qty.test.ts`; E2E P1 (`12×24+7`, ułamek przy sztukach w UI) | ✓ |
| AK-8 | `wedge.test.ts`; E2E AK-8 (5 ms przy fokusie w polu ilości → jeden skan, pole bez zmian; 150 ms → pisanie) | ✓ |
| AK-9 bez rundy 2 | E2E P4 (to samo ID → ostrzeżenie, ilość bez zmian); E2E P1 (ten sam EAN 2× w trybie +1 → 2 szt.) | ✓ |
| AK-10 bez rundy 2 | E2E P1 (karton `15901234123454`, przelicznik 12: tryb a → +12, tryb b → domyślnie 12) | ✓ |
| AK-11 | E2E AK-11 (opis wyżej) | ✓ |
| AK-13 | `files.test.ts` (komórki `05901234123457` i `1E5` jako `inlineStr` z formatem tekstowym) | ✓ |
| AK-14 | E2E offline: tryb offline po pierwszym otwarciu, start, sesja, liczenie, kamera z WASM, strona kodów testowych; zero zapytań poza własny adres | ✓ |
| AK-15 (P1, P4, P5, P3 bez średnicy) | E2E: P1, P3 (≤ 4 dotknięcia, policzone w teście), P4, P5 (w tym „Nadal {lokalizacja}?” po 10 min) | ✓ |
| AK-16 | `labels.test.ts` na odczytach **syntetycznych**, oznaczonych w pliku. Wszystko parsuje się, z wyjątkiem 2 celowo uszkodzonych, które trafiają na listę nierozpoznanych | ✓ (prawdziwe odczyty: pilotaż) |
| AK-18 | `entries.test.ts` (dwóch właścicieli → dwa wiersze; szt. i kg osobno) | ✓ |

Dodatkowe testy E2E: DAN-8 (aktualizacja odrzucona przy otwartej sesji, wchodzi po zamknięciu i potwierdzeniu), DAN-9 (pakiet → drugie urządzenie liczy z aliasami; uszkodzony pakiet odrzucony przez SHA-256), DAN-3 (karta Safari na iOS → instrukcja instalacji), D8 (MH10 bez separatorów odrzucone), POZ-2 (alias do dwóch indeksów, nieznany kod, korekta z historii).

## 2. Spełnione wymagania

- **SKN-1** natywny `BarcodeDetector`, a dla brakujących formatów `barcode-detector` (ZXing WASM). Plik `.wasm` jest w paczce i w precache, a CSP buildu (`connect-src 'self'`) blokuje każde inne połączenie. Kamera na żądanie, wyłącza się po 30 s bezczynności.
- **SKN-2** EAN-13/8, UPC-A/E, ITF-14, Code 128/GS1-128, Code 39, DataBar (+Expanded), QR, Data Matrix, PDF417. DataBar, którego natywny detektor Chrome nie ma, obsługuje WASM na co drugiej klatce.
- **SKN-3** tryb prefiksu i tryb tempa (≥ 4 znaki, ≤ 50 ms, Enter lub Tab, pole wraca do poprzedniej wartości); ilość > 1 000 000 wymaga potwierdzenia.
- **SKN-4** GS, RS, EOT i konfigurowalny zamiennik; AIM usuwany, `]C1 ]d2 ]Q3 ]e0` = GS1.
- **SKN-5** mod 10. Błędny kod: dźwięk błędu, brak zapisu.
- **SKN-6** GS1 AI 00, 01, 02, 10, 17, 21, 30, 37, 310n (i inne o stałej długości); MH10 P, 1P, Q, 1T, 10D/9D, 4L, 3S; składanie z kolejnych kodów 1D.
- **SKN-7** etap 1: `label_full` tylko po „Tak” na pytanie o plombę; ziarno losowania zapisane w sesji (wykorzystanie w rundzie 2).
- **SKN-8** duplikat unikalnego ID → ostrzeżenie (z opcją „ponowny pomiar” jako korekta); reguła 60 s → „Ta sama rolka, druga etykieta?”.
- **SKN-9** kamera w trybie +1 dodaje dopiero po „Dodaj”.
- **SKN-10** dźwięk, błysk i wibracja po zakończonej transakcji; latarka; blokada wygaszania; ręczne wpisanie kodu.
- **SKN-11** test skanera na starcie sesji, zamiennik, pomiar odstępów, surowy podgląd, eksport odczytów w formacie `tests/fixtures/labels.txt`.
- **SKN-12** `kody-testowe.html` generowana przy budowie (bwip-js jako zależność deweloperska).
- **POZ-1…5** import CSV (separator i kodowanie wykrywane, kolumny ilości odrzucane, import z błędami nie jest stosowany), przypisanie nieznanego kodu / „nieznany”, pytanie przy aliasie wielu indeksów, praca bez kartoteki, postęp X z Y, lokalizacja zawsze widoczna (przyklejony nagłówek).
- **LCZ-1, 2, 4…7** (runda 2 w etapie 2): tryby a/b/c z przelicznikiem; wpisy tylko dopisywane; korekty, „Cofnij ostatni” i ponowny pomiar jako nowe wpisy; „Przelicz od nowa” z `supersedes`; jednostka obowiązkowa; zamknięcie sesji tylko do odczytu.
- **KAL-1, KAL-2** klawiatura ekranowa (`inputmode="none"`), arytmetyka wymierna na BigInt, bez `eval`, wyrażenie we wpisie; opakowania palety × kartony × sztuki + luzem.
- **XR-3** licznik RTG: wpis albo skan wyniku (liczba, `Q…`, etykieta z ilością tej samej pozycji). Z pomiarem D powstaje rekord profilu `reel_point`. δ z ustawień spisu daje u = N·δ/√3.
- **DAN-1…4, 8, 9** model danych, `durability: strict` (Dexie `chromeTransactionDurability`), `persist()`, blokada iOS-karty, XLSX/CSV/JSON z SHA-256, `navigator.share` z pobraniem jako zapasem, aktualizacje (DAN-8), pakiet spisu.
- **NF-1…5** offline (precache + CSP), ≤ 300 ms, 10 000 wpisów, cele ≥ 48 px, tryb ciemny, bez kont i analityki.

## 3. Decyzje wpływające na dane — proszę o potwierdzenie

D1–D9 jak w [PLAN.md](PLAN.md), plus jedna nowa:

- **D10** W trybie „skan = +1” każdy skan dodaje przelicznik aliasu (zwykle 1), także gdy etykieta ma ilość (Q, AI 30/37). Ilość z etykiety trafia wtedy tylko do danych wejściowych wpisu. Wnioskuję to z SKN-8 („reguła nie dotyczy trybu skan = +1”). Rolki liczy się w trybie „skan → ilość”.

Pytania z planu (P jako indeks, AI 310n, format numerów inwentarzowych, dane wag, rolek i RTG) nadal są otwarte.

## 4. Założenia interfejsu i kodu (`// ZAŁOŻENIE:`)

1. Domyślny prefiks lokalizacji `L-` (przykład z P5). Koordynator zmienia go w ustawieniach spisu. Kod z prefiksem spoza listy POZ-4 jest przyjmowany jako lokalizacja z dopiskiem „spoza listy”.
2. Na jednym urządzeniu najwyżej jedna otwarta sesja.
3. Ponowny skan zakończonej lokalizacji pyta: Dolicz / Przelicz od nowa / Anuluj; dla „pustej” tylko Przelicz od nowa / Anuluj.

Pozostałe drobne decyzje UI: pytanie „Nadal …?” liczy 10 min od ostatniego wpisu albo od ustawienia lokalizacji. Nieznany kod ma pole opisu (trafia do uwag) i wybór jednostki. Niepewność u przy odczycie z maszyny wpisuje się jako niepewność standardową (1σ).

## 5. Znane ograniczenia

- **AK-16 na danych syntetycznych.** Brak prawdziwych odczytów z sekcji 0. Zbieramy je w pilotażu (Diagnostyka → Eksportuj odczyty → dopisać do `tests/fixtures/labels.txt`).
- **DAN-8, przypadek brzegowy.** Wersja pobrana, gdy żadna sesja nie była otwarta, czeka na potwierdzenie. Przy zakładaniu sesji aplikacja proponuje ją zainstalować. Jeśli użytkownik odmówi, a potem **całkowicie zamknie** aplikację w trakcie sesji, przeglądarka może sama aktywować czekającą wersję przy następnym uruchomieniu. Tego nie da się zablokować z poziomu strony. Zalecenie: wdrażać nowe wersje poza dniami spisu.
- **iOS:** brak natywnego `BarcodeDetector` (działa WASM), brak wibracji, latarka zależna od urządzenia. Blokada wygaszania wymaga iOS 16.4+.
- **Trwałość danych:** przeglądarka może odmówić `persist()` (zwykle przed instalacją aplikacji). Aplikacja pokazuje wtedy ostrzeżenie. Kopia: eksport JSON.
- **Tryb tempa bez prefiksu:** bardzo szybkie pisanie z klawiatury (≥ 4 znaki w odstępach < 50 ms + Enter) zostanie uznane za skan. Dlatego zalecany jest prefiks.
- **Bez testów E2E** (sprawdzone tylko ręcznie): tryb licznika (c), odczyt z maszyny z u, pomocnik opakowań, rekord profilu z pomiarem D, test skanera z zamiennikiem w UI (logika ma testy jednostkowe).
- **Testy E2E tylko w Chromium.** Na Androidzie (Chrome), iOS (Safari) i ze skanerami Zebra/Honeywell trzeba sprawdzić w pilotażu.
- `npm audit`: 0 podatności w zależnościach aplikacji; 4 „moderate” w narzędziach budowania (glob/minimatch przez workbox-build), które nie trafiają do aplikacji.
- Poza zakresem etapu 1 (w UI wyłączone albo nieobecne): runda 2, scalanie, raport różnic, waga (KAL-3), średnica rolki (KAL-4/5), arkusz do druku, przypomnienie o kopii (DAN-6/7).

## 6. Instrukcja pilotażu (jeden regał, dwie osoby)

**Przygotowanie (koordynator, 30 min)**
1. Wdróż `dist/` na HTTPS (README). Zainstaluj aplikację na obu urządzeniach (Android: „Zainstaluj aplikację”; iOS: „Do ekranu początkowego”).
2. Wydrukuj `kody-testowe.html` w skali 100%. Ustaw skaner: sufiks Enter, prefiks `~` (i ten sam w Ustawieniach aplikacji), AIM włączony.
3. Załóż spis, wczytaj CSV (jeśli są), ustaw prefiks lokalizacji, przypisz etykiety lokalizacji półkom regału. Eksportuj pakiet i wczytaj go na drugim urządzeniu („Dołącz”).

**Liczenie**
1. Osoba A liczy regał aplikacją, osoba B ręcznie na papierze (te same półki, niezależnie). Potem zamiana na drugim regale lub półkach, żeby mieć oba sposoby u obu osób.
2. Na starcie sesji: test skanera (etykieta testowa). Wynik zapisuje się w sesji.
3. Liczenie według instrukcji z README. Każdą półkę kończy „Zakończ lokalizację” albo „Pusta”.
4. Czas: notuj start i koniec liczenia ręcznego. Dla aplikacji czasy są w arkuszu XLSX (kolumna „Data i czas”): średni czas na pozycję = (ostatni − pierwszy wpis lokalizacji) / liczba wpisów.

**Po liczeniu**
1. Podsumowanie → eksport JSON (kopia) i XLSX, potem „Zamknij sesję”.
2. Porównaj XLSX (arkusz „Sumy wg lokalizacji”) z liczeniem ręcznym. Każdą różnicę metod dokładnych wyjaśnij (zapis w protokole: przyczyna, kto, poprawna wartość).
3. Zbierz surowe odczyty 20–30 prawdziwych etykiet: Diagnostyka skanera → zeskanuj → „Eksportuj odczyty”. Przekaż plik (wejdzie do AK-16).
4. Kryteria odbioru: zero utraconych wpisów (liczba wpisów w XLSX = liczba sygnałów OK), wszystkie różnice wyjaśnione, czasy zmierzone dla obu sposobów, odczyty zebrane.
