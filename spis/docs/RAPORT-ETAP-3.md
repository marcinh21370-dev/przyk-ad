# Raport — etap 3 (wizja)

Zakres zgodnie z sekcją 8: statusy w kamerze i tryb seryjny (XR-2), liczenie ze zdjęcia (XR-4).

## 1. Wyniki testów

| Zestaw | Wynik |
|---|---|
| Vitest (`npm test`) | **91/91** w 8 plikach, w tym 3 nowe (`tests/unit/blobs.test.ts`) |
| Playwright E2E (`npm run e2e`) | **27/27**, trzy pełne przebiegi z rzędu bez błędów (ok. 46 s każdy), w tym 2 nowe: AK-21 i XR-4 |

Zmiana w testach: testy z kamerą (dekodowanie wideo w WASM obciąża procesor) uruchamiają się po pozostałych (`playwright.config.ts`, projekt `camera`). Przy równoległym uruchomieniu odstępy symulowanych naciśnięć skanera przekraczały czasem próg 50 ms i jeden test bywał niestabilny. Przed każdym skanem test czeka też na wyrenderowanie ekranu.

### Kryteria akceptacji etapu 3

| AK | Gdzie sprawdzone | Wynik |
|---|---|---|
| AK-21 | E2E `vision.spec.ts`: nagranie (Y4M, kamera z pliku) z 10 etykietami Code 128 `INV-000001…010`, z czego 4 policzono w tej sesji. Wynik: **4 zielone, 6 szarych**. Tryb seryjny: lista 6 nowych → „Zatwierdź 6” → 10 zielonych. W innej lokalizacji te same ID → 10 czerwonych (konflikt). Sesja rundy 2 na tym samym urządzeniu: **10 szarych**, żaden znacznik nie zdradza rundy 1 | ✓ |
| AK-17 (ręcznie) | **Do wykonania w pilotażu na prawdziwych zdjęciach** (procedura w punkcie 6). Na obrazach syntetycznych detekcja jest dokładna (punkt 2). E2E `photo.spec.ts` sprawdza cały przebieg: podpowiedzi 25, usunięcie, dodanie, cofnięcie, zatwierdzenie 25, miniatura ≤ 200 KB | czeka na zdjęcia |

## 2. Trafność samej detekcji (dane syntetyczne)

`tests/unit/blobs.test.ts` używa obrazów z nierównym oświetleniem (gradient ok. 40 %) i szumem ±10 poziomów szarości:

| Scena | Prawda | Podpowiedzi | Zlepione (żółte) |
|---|---|---|---|
| ciemne obiekty, 480×360 | 12 / 37 / 60 | 12 / 37 / 60 | 0 |
| jasne obiekty na ciemnym tle, 400×300 | 20 | 20 | 0 |
| 10 obiektów + para stykających się | 12 | 11 (para jako jeden) | 1 |
| E2E: 25 śrub na tacy 800×600 | 25 | 25 | 0 |

To nie zastępuje AK-17. Prawdziwe zdjęcia mają cienie, odblaski, nakładające się części i tło o podobnym kolorze. Spodziewam się tam wyraźnie słabszej detekcji, ale **wynik i tak zatwierdza człowiek** (XR-4).

## 3. Spełnione wymagania

- **XR-2**:
  - Wiele kodów w kadrze; znaczniki rysowane na obrazie z kamery w miejscu kodów.
  - Kolory tylko przy unikalnych ID: zielony — policzony w tej sesji, czerwony — konflikt, szary — jeszcze niepoliczony.
  - Kody bez unikalnego ID mają przerywaną ramkę bez koloru.
  - Statusy pochodzą wyłącznie z bieżącej sesji, więc runda 2 widzi tylko siebie.
  - Tryb seryjny: nowe unikalne ID pasujące do wzorca (początek ID, domyślnie prefiks numerów inwentarzowych) trafiają na listę zatwierdzaną jednym dotknięciem; inne kody są pomijane.
  - Na ekranie widnieje ograniczenie: tylko etykiety widoczne z przodu.
  - Lokalizację ustawia skaner; „Przelicz od nowa” (LCZ-5) i kontrola losowa SKN-7 w rundzie 2 działają także przy zatwierdzaniu listy.
- **XR-4**:
  - Liczenie offline: zdjęcie aparatem albo z galerii.
  - Ręczne numerowane znaczniki: dotknięcie dodaje, dotknięcie znacznika usuwa; powiększenie do 8×; cofanie.
  - Podpowiedzi automatyczne: progowanie adaptacyjne (średnia lokalna z obrazu całkowego, próg względny i co najmniej 12 poziomów szarości), składowe spójne 8-sąsiedztwa, filtr rozmiaru. Zlepione obiekty (powierzchnia > 1,8 × mediana) są żółte.
  - Przełącznik obiekty ciemne/jasne.
  - Wynik = liczba znaczników zatwierdzona przez człowieka.
  - Miniatura JPEG ze znacznikami ≤ 200 KB zostaje w bazie jako dowód. Widać ją w szczegółach wpisu i jest w eksporcie JSON (scalanie po id, DAN-5).
  - W XLSX przy wpisie: „zdjęcie: podpowiedzi A, zachowane K, dodane ręcznie M”.
- **Zakładka X-ray** ma teraz wszystkie cztery widoki: raport różnic (XR-1), statusy w kamerze i tryb seryjny (XR-2), licznik RTG (XR-3), liczenie ze zdjęcia (XR-4). Te same widoki są w menu ekranu liczenia.

## 4. Decyzje wpływające na dane — proszę o potwierdzenie

- **D20, XR-2, znaczenie kolorów.**
  - Zielony: ID ma obowiązujący wpis w tej sesji w bieżącej lokalizacji (bez ustawionej lokalizacji — w dowolnej).
  - Czerwony: ID ma obowiązujący wpis w tej sesji w innej lokalizacji albo więcej niż jeden obowiązujący wpis.
  - Szary: brak obowiązującego wpisu w tej sesji.
- **D21, XR-2, co zapisuje zatwierdzenie listy.**
  - Numery inwentarzowe: 1 szt. (`scan_each`).
  - Etykiety z ilością (Q, AI 30/37): `label_full`; zatwierdzenie listy jest potwierdzeniem nienaruszonych plomb (przycisk mówi to wprost). W rundzie 2 wylosowane (SKN-7) zostają do policzenia pojedynczo.
  - Inne unikalne ID: przelicznik aliasu.
  - Na listę trafiają tylko pozycje jednoznaczne. Kody spoza kartoteki i aliasy wskazujące kilka indeksów liczy się na zwykłym ekranie.
- **D22, XR-2, wzorzec.** Wzorzec to początek wartości ID (bez rozróżniania wielkości liter). Pusty wzorzec nie zbiera niczego. Domyślnie jest to prefiks numerów inwentarzowych ze spisu.
- **D23, XR-4.**
  - Wpis powstaje dopiero po zatwierdzeniu znaczników, więc ilość jest dokładna: metoda `photo`, bez u.
  - Liczenie ze zdjęcia jest tylko dla jednostek w sztukach.
  - Żółty znacznik liczy się jako jeden obiekt, dopóki człowiek nie doda brakujących.

## 5. Założenia interfejsu i kodu

1. Zakładka X-ray jest dostępna także w trakcie rundy 2; zablokowany jest tylko raport różnic (zmiana względem etapu 2, potrzebna, żeby runda 2 mogła używać XR-2 i XR-4).
2. Widoki XR-2, XR-3 i XR-4 są także w menu ekranu liczenia.
3. Rozpoznawanie pozycji (alias, przypisanie, kartoteka, numer inwentarzowy) przeniesione do wspólnego modułu `src/data/items.ts`. Ekran liczenia i kamera seryjna używają tej samej logiki; zachowanie się nie zmieniło, testy etapów 1–2 przechodzą.

## 6. Znane ograniczenia i AK-17

- **AK-17 nie jest wykonane**: wymaga 5 zdjęć z magazynu o znanej liczbie sztuk.

  Procedura:
  1. Dla każdego zdjęcia: **Podpowiedz** → poprawki → **Zatwierdź**.
  2. Porównaj wynik z prawdą; po poprawkach musi być równy.
  3. Z XLSX (kolumna „Uwagi”: podpowiedzi A, zachowane K, dodane M) policz trafność detekcji: precyzja = K / A, czułość = K / (K + M).
  4. Wyniki wpisz do raportu odbioru.
- XR-2 sprawdzono na syntetycznym nagraniu 960×540. Zasięg, odblaski i wielkość etykiet na hali trzeba sprawdzić w pilotażu. Natywny `BarcodeDetector` (Android) jest szybszy od WASM, ale nie ma DataBar, więc te kody pojawiają się co drugą klatkę.
- Detekcja na zdjęciach najlepiej działa na kontrastowym, jednolitym tle, przy obiektach, które się nie stykają i są zdjęte z góry. Aplikacja nie koryguje perspektywy.
- Eksport JSON rośnie o miniatury (do 200 KB na zdjęcie).
- Pozostałe ograniczenia z etapów 1–2 bez zmian.

## 7. Odbiór etapu 3

1. **XR-2:** szafa narzędziowa albo regał kartonów z etykietami ID z przodu.
   1. Część policz zwykłym skanem.
   2. Otwórz **Statusy w kamerze** i porównaj kolory z tym, co policzono.
   3. Pozostałe zapisz w trybie seryjnym.
   4. Powtórz w sesji rundy 2: wszystkie znaczniki muszą być szare.
2. **XR-4 (AK-17):** 5 zdjęć o znanej liczbie sztuk (taca śrub, pudełko złączek, paleta kartonów…) według procedury z punktu 6. Wynik po poprawkach równy prawdzie; trafność detekcji wpisana do raportu.
