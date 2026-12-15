# Raport — etap 2 (kontrola)

Zakres zgodnie z sekcją 8: runda 2 (LCZ-3), scalanie (DAN-5), raport różnic (XR-1), KAL-3…5, DAN-6, DAN-7, a także część SKN-7 dotycząca rundy 2.

## 1. Wyniki testów

| Zestaw | Wynik |
|---|---|
| Vitest (`npm test`) | **88/88** w 7 plikach, w tym 17 nowych (`tests/unit/stage2.test.ts`) |
| Playwright E2E (`npm run e2e`, build produkcyjny) | **25/25**, w tym 11 nowych; testy etapu 1 przechodzą bez zmian |

Pomiary z pełnego przebiegu: skan → zapis → sygnał przy 10 000 wpisach — mediana 8 ms, maksimum 19 ms; kamera 0,3 s do rozpoznania; AK-11 — 0 brakujących potwierdzonych wpisów.

### Kryteria akceptacji etapu 2

| AK | Gdzie sprawdzone | Wynik |
|---|---|---|
| AK-5 | `stage2.test.ts`: trzy przypadki z dokładnymi liczbami (1000 ± 4, 1000 ± 3, 1000 ± 13 z „U orientacyjna”). E2E P2: trzeci przypadek wpisany w aplikacji | ✓ |
| AK-6 | `stage2.test.ts`: a ≈ 0,197628, 2134 ± 111 z dopiskiem; dziesięć rolek → 21 340 ± 648 (nie ± 351). E2E P3 ze średnicą: ten sam wynik w aplikacji | ✓ |
| AK-7 | `stage2.test.ts` (2190 → zgodne, 2300 → różnica). E2E P6: Δ = 56, granica 110,9 → zgodne | ✓ |
| AK-9, część o rundzie 2 | E2E AK-20: to samo ID rolki w sesji rundy 2 → przyjęte bez ostrzeżenia i bez informacji o rundzie 1 | ✓ |
| AK-10, część o rundzie 2 | E2E P6: runda 1 skanuje 1P producenta, runda 2 etykietę wewnętrzną `W-123456` → ta sama pozycja, raport „zgodne” | ✓ |
| AK-12 | E2E: eksport JSON → import na czystym urządzeniu → wpisy, rekordy profilu i sesja identyczne; ponowny import: 0 nowych | ✓ |
| AK-15 (P2, P6, P3 ze średnicą) | E2E: P2 (waga, próbka z profilu, suma wg KAL-5 → 1500 ± 19), P6 (pełny obieg dwóch urządzeń), P3 ze średnicą (3 dotknięcia poza liczbami) | ✓ |
| AK-19 | E2E i `stage2.test.ts`: eksport przed i po „Przelicz od nowa” → po imporcie obu plików liczy się tylko nowe liczenie | ✓ |
| AK-20 | E2E: urządzenie zbiorcze z rundą 1 — sesja rundy 2 nie widzi sesji, ilości ani statusów rundy 1 (lokalizacja zakończona w rundzie 1 nie pyta o nic). Średnica: brak punktu kalibracji, bo wzorzec rundy 1 jest niedostępny. Waga: brak próbki z rundy 1 | ✓ |

Dodatkowe testy E2E: SKN-7 (wylosowany wybór label_full wymaga licznika RTG albo wagi; ziarno 39 w sesji, losowanie odtwarzalne), DAN-6 (po 30 min i po 200 wpisach), DAN-7 (arkusz z SHA-256 pliku JSON, `window.print`, pusty formularz), XR-3 (zakładka X-ray → tryb licznika RTG).

## 2. Spełnione wymagania

- **LCZ-1, LCZ-3** runda wybierana przy zakładaniu sesji; runda 2 tylko z pakietem rundy 2.
  - Sesja rundy 2 widzi wyłącznie własne wpisy, statusy i rekordy profilu.
  - Na urządzeniu zbiorczym w trakcie sesji rundy 2 ukryte są inne sesje, raport różnic i import.
  - Import sesji innej rundy jest blokowany do zamknięcia bieżącej sesji.
- **P6, pakiet spisu** pakiet rundy 2 zawiera kartotekę, aliasy, lokalizacje, wagi, typy rolek i listę całych lokalizacji; żadnych wpisów ani rekordów profilu. Ekran liczenia pokazuje postęp „X z Y” i listę bez kodów i ilości.
- **DAN-5** import JSON (wiele plików naraz) scala po id wpisu i rekordu profilu.
  - Import jest idempotentny i dodaje sesje do spisu; na czystym urządzeniu tworzy spis.
  - Sesji zamkniętej na tym urządzeniu nie zmienia.
  - Sesje z innych urządzeń są u koordynatora tylko do odczytu.
- **XR-1** raport różnic (scalone sesje), wszystkie elementy z wymagania:
  - konflikty unikalnych ID;
  - lokalizacje liczone w jednej rundzie przez dwie sesje;
  - runda 1 wobec rundy 2 dla (lokalizacja, pozycja, właściciel): przy metodach dokładnych każda różnica, przy szacunkach |Δ| > 2·√(u₁² + u₂²);
  - „niezweryfikowane” (oba label_full albo ten sam rekord wzorca lub próbki);
  - szacunki według U z udziałem w ilości;
  - u „nieokreślona”;
  - klasa A z szacunkiem albo bez rundy 2;
  - lokalizacje niepoliczone i puste;
  - kody nieznane;
  - anomalie (> 10 × mediana);
  - wpisy skorygowane, zastąpione i cofnięte;
  - wynik: lista lokalizacji do ponownego liczenia, a z niej pakiet rundy 2; dotknięcie pozycji pokazuje pełną historię wpisów.
- **Zakładka X-ray z czterema widokami:** raport różnic (XR-1), licznik RTG (XR-3, tryb liczenia, w którym etykieta idzie od razu do wyniku licznika), a XR-2 i XR-4 są oznaczone jako etap 3.
- **KAL-3** liczenie wagowe zgodnie ze wzorem:
  - masy z różnych wag, w kg albo g;
  - u masy ze świadectwa, a bez niego d/√6 z oznaczeniem „z rozdzielczości” (XLSX, „Uwagi”);
  - CV z profilu, a bez niego z ≥ 3 próbek, na próbce łącznej, gdzie u_s rośnie jak √k;
  - dopiski „U orientacyjna” (CV z < 5 próbek) oraz „niepewność zaniżona: brak rozrzutu mas”;
  - doliczanie próbki, która została poza ważeniem;
  - próbka zapisywana jako rekord profilu i podsuwana przy kolejnym ważeniu tej pozycji.
- **KAL-4** średnica rolki:
  - punkty kalibracji z rolek z plombą (Tak → D) i z licznika RTG (wynik + D);
  - przy 1–2 punktach a = średnia, r_a z pomiaru D, dopisek o nieznanym rozrzucie;
  - przy ≥ 3 punktach r_w = s_a/ā, r_a = s_a/(ā·√m);
  - komunikat „prawie pusta” poniżej 10 % ilości wzorcowej.
- **KAL-5** sumy: składniki niezależne w kwadratach, wspólne dla jednego wzorca lub próbki liniowo (sumy na ekranie, w XLSX, w raporcie i na arkuszu).
- **LCZ-6** szacunki zapisywane jako pełne sztuki; wartość przed zaokrągleniem i u są w danych wpisu.
- **SKN-7 (runda 2)** ok. 10 % wyborów „plomba nienaruszona” wymaga licznika RTG albo wagi. Losowanie jest odtwarzalne z ziarna zapisanego w sesji i licznika wyborów.
- **DAN-6** pasek „Zrób kopię poza telefonem” co 30 min albo co 200 wpisów od ostatniego eksportu JSON.
- **DAN-7** arkusz do `window.print()` zawiera:
  - nagłówek spisu;
  - numerowane pozycje z jedną ilością stwierdzoną i informacyjną kolumną metody i ±U;
  - puste kolumny „Cena” i „Wartość”;
  - „spis zakończono na pozycji nr …” i miejsca na podpisy;
  - SHA-256 ostatniego pliku JSON z ostrzeżeniem, gdy po eksporcie dopisano wpisy.

  Ten sam układ z pustymi wierszami służy jako formularz awaryjny.

## 3. Decyzje wpływające na dane — proszę o potwierdzenie

Pytania 1–3 z planu nadal są otwarte. Do odpowiedzi obowiązują ustawienia domyślne: bez kartoteki kluczem rolki jest 1P, AI 310n nie jest ilością, a prefiks numerów inwentarzowych ustawia koordynator. Nowe decyzje:

- **D11, SKN-7.** Gdy wylosowano kontrolę wyboru „plomba nienaruszona”, ilością wpisu jest wynik metody potwierdzającej (licznik RTG albo waga). Ilość z etykiety i numer losowania zostają w danych wpisu. Przy niezgodności z etykietą pojawia się ostrzeżenie.
- **D12, KAL-3.** Gdy próbka zostaje poza ważeniem, wzór na u dotyczy części ważonej, a n_s doliczane jest jako liczba dokładna.
- **D13, KAL-4.** „Prawie pusta” to tylko komunikat; zapis nadal jest możliwy. Ilość wzorcowa = średnia N_i punktów kalibracji.
- **D14, KAL-4.** Punkty kalibracji są dopasowywane po 1P/MPN, a gdy etykieta lub punkt go nie ma, po indeksie i zawsze po typie rolki. Punkty i próbki z cofniętych albo zastąpionych wpisów nie są używane.
- **D15, LCZ-3.** Sesja rundy 1 korzysta z historii profilu wszystkich sesji rundy 1 tego spisu (także zaimportowanych). Sesja rundy 2 korzysta tylko z własnej. CV z profilu ma pierwszeństwo przed CV z bieżących próbek (kolejność ze specyfikacji); używany jest najnowszy rekord CV.
- **D16, XR-1.** Zasady raportu:
  - Konflikt ID = ta sama pozycja i to samo ID w jednej rundzie.
  - Porównanie rund obejmuje tylko lokalizacje liczone w rundzie 2; brak pozycji po jednej stronie liczy się jako 0 dokładne.
  - „Bez rundy 2” = pozycja nie ma w rundzie 2 żadnego wpisu.
  - „Niepoliczona” = brak jakiegokolwiek wpisu w rundzie 1.
  - Mediana anomalii liczona jest ze wszystkich obowiązujących wpisów pozycji.
  - Domyślnie na liście do ponownego liczenia są lokalizacje z: konfliktów ID, dwóch sesji, różnic i wyników nieokreślonych, u „nieokreślonej” (zablokowane), klasy A, niepoliczonych i pustych, kodów nieznanych oraz anomalii. Szacunki według U, „niezweryfikowane” i wpisy skorygowane są tylko informacją.
- **D17, DAN-5 i DAN-8.** Sesje zaimportowane z innych urządzeń nie są „otwartą sesją tego urządzenia”: nie blokują zakładania sesji ani aktualizacji aplikacji i są tylko do odczytu.
- **D18, KAL-3.** Liczenie wagowe jest dostępne tylko dla jednostek liczonych w sztukach. Pozycje w kg wpisuje się z odczytu wagi.
- **D19, KAL-3.** Pole u wagi to niepewność **standardowa**. Jeśli świadectwo podaje niepewność rozszerzoną U (k = 2), koordynator wpisuje U/2. Podpowiedź w ustawieniach spisu mówi to wprost.

## 4. Założenia interfejsu i kodu

1. Widok XR-3 w zakładce X-ray to tryb ekranu liczenia (`#/count/…/rtg`). Działa tylko w otwartej sesji, bo wpis musi mieć lokalizację.
2. Skan na ekranie, który nie przyjmuje skanów (np. ekran główny), daje sygnał ostrzeżenia zamiast ciszy.
3. Import JSON jest dostępny na ekranie głównym (czyste urządzenie: spis powstaje z pliku, bez kartoteki) i na ekranie spisu.
4. Przypomnienie o kopii (DAN-6) to stały pasek z przyciskiem eksportu, a nie okno blokujące liczenie.

## 5. Znane ograniczenia

- Ślepota rundy 2 działa na poziomie aplikacji: dane rundy 1 na urządzeniu zbiorczym nadal są w jego bazie, tylko nie są pokazywane. Pełną separację daje runda 2 na osobnym urządzeniu (zalecane).
- Testy E2E działają tylko w Chromium. Wydruk arkusza (układ, łamanie stron) trzeba sprawdzić na docelowej drukarce.
- Wzorzec rolki z 1–2 punktów zaniża niepewność (zgodnie ze specyfikacją aplikacja to pokazuje). Wiarygodne r_w wymaga ≥ 3 punktów na MPN i typ rolki.
- Pozostałe ograniczenia z etapu 1 bez zmian: AK-16 na danych syntetycznych, przypadek brzegowy DAN-8, iOS bez wibracji.
- Poza zakresem etapu 2: XR-2 (statusy w kamerze, tryb seryjny) i XR-4 (zdjęcia) — etap 3.

## 6. Odbiór etapu 2: spis próbny jednej strefy

1. Koordynator: kartoteka (z klasą ABC), aliasy, lokalizacje strefy; **wagi** (d, u ze świadectwa) i **typy rolek** (zmierzone piasty). Pakiet → urządzenia rundy 1.
2. Runda 1: liczenie strefy. Dla rolek bez plomby zbieraj punkty kalibracji (przy plombie i przy liczniku RTG wpisuj D). Drobnicę licz wagą: pierwsza próbka z ≥ 3 ważeń, potem próbka z profilu. Co 30 min eksport JSON (pasek przypomnienia).
3. Koordynator: import wszystkich JSON → **X-ray → Raport różnic** → przegląd listy → **Eksportuj pakiet rundy 2**.
4. Runda 2 (inne osoby, najlepiej inne urządzenia): pakiet rundy 2 → liczenie listy → eksport JSON → import u koordynatora.
5. Raport różnic po rundzie 2: każda „różnica” i „nieokreślona” wyjaśniona przez komisję. Arkusze do druku z SHA-256 podpisane.
6. Kryteria: zero utraconych wpisów; liczba wpisów w XLSX zgodna z liczbą sygnałów OK; różnice wyjaśnione; zgodne szacunki porównane z liczeniem dokładnym na kilku pozycjach (np. drobnica przeliczona ręcznie), żeby ocenić, czy U z rozdzielczości nie jest zbyt optymistyczne.
