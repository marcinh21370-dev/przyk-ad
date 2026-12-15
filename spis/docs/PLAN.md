# Spis — plan (etap 1)

## Sekcja 0 — uzupełnione wartości domyślne
| Pole | Przyjęto |
|---|---|
| Termin spisu | Bez daty w kodzie: koordynator wpisuje termin i cut-off przy zakładaniu spisu. |
| Urządzenia, skanery | Android + Chrome; skaner w trybie klawiatury, sufiks Enter, bez prefiksu, bez AIM. **Zalecane w pilotażu:** prefiks `~` i włączony identyfikator AIM, bo wtedy rozpoznawanie GS1, EAN i MH10 jest jednoznaczne. Tryb bez prefiksu działa na progu 50 ms (SKN-3), a SKN-11 mierzy rzeczywiste odstępy. |
| Hosting HTTPS | Dowolny hosting statyczny (README: GitHub Pages, Netlify, serwer firmowy). Ścieżka względna (`base: './'`), więc działa też z podkatalogu. |
| Kartoteka, aliasy, lokalizacje | Brak plików: przyjęto nagłówki z POZ-1 i POZ-4 (`indeks;nazwa;jednostka;rodzaj;wlasciciel;klasa_abc;msl`, `alias;indeks;przelicznik`, `kod;nazwa;typ;wlasciciel`). Import rozpoznaje separator `;` `,` lub tabulator i kodowanie UTF-8 albo Windows-1250, a synonimy nagłówków bez polskich znaków. Kolumny z ilością lub stanem są odrzucane z ostrzeżeniem, bo kartoteka nie jest stanem księgowym. |
| Wagi, rolki, licznik RTG | Brak danych, więc są potrzebne dopiero w etapie 2. δ jest puste (licznik RTG dokładny), u_D = 1 mm. Typy rolek definiuje koordynator; typowe piasty to ok. 60 mm dla 7″ i ok. 100 mm dla 13″, **ale trzeba je zmierzyć**, bo nie są wpisane na stałe. |
| Surowe odczyty etykiet | Brak, więc zbieramy je ekranem diagnostyki (SKN-11) w pilotażu. Do tego czasu AK-16 działa na przykładach syntetycznych, oznaczonych jako syntetyczne. |

## Struktura
`spis/src/core/*` — czysta logika bez UI, z testami Vitest (gtin, gs1, mh10, scan, qty, wedge, effective, sums, csv, xlsx, exportJson, resolve) · `src/db.ts` — Dexie z `chromeTransactionDurability: 'strict'` · `src/sw.ts` — service worker (precache i blokada aktualizacji przy otwartej sesji) · `src/ui/*` — ekrany · `scripts/gen-test-codes.mjs` — strona kodów testowych (bwip-js przy budowie) · `tests/unit`, `tests/e2e` (Playwright).

## Model danych (IndexedDB „spis”)
`inventories` (spis + konfiguracja: prefiksy, δ, u_D, wagi, typy rolek) · `sessions` (runda, osoba, urządzenie, status, ziarno, przypisania kodów, bieżąca lokalizacja) · `items` (indeks z aliasami, klucze aliasów w indeksie multiEntry) · `locations` · `profile` (rekordy profilu, tylko dopisywane) · `entries` (DAN-1; ilość jako łańcuch dziesiętny, `u: null` = „nieokreślona”, dodatkowe pole `kind`: `void` / `loc_done` / `loc_empty`) · `kv` (ustawienia urządzenia). Wpisy obowiązujące wylicza się przy odczycie z `corrects`, `supersedes` i `kind`.

## Decyzje wpływające na dane — do potwierdzenia przy odbiorze etapu 1
- **D1** GTIN normalizowany do 14 cyfr zgodnie z GS1: EAN-13 `5901234123457` i (01)`05901234123457` to ta sama pozycja.
- **D2** Bez AIM: kod 13- lub 14-cyfrowy zawsze traktowany jak GTIN (błędna cyfra kontrolna oznacza błąd, chyba że kod jest w kartotece). Kod 8- lub 12-cyfrowy: z poprawną cyfrą kontrolną to GTIN, z błędną zwykły kod (np. numer wewnętrzny).
- **D3** Bez kartoteki kluczem etykiety MH10 jest 1P (MPN), a gdy go brak, P.
- **D4** Właściciel: z kartoteki, a gdy go brak, domyślny właściciel lokalizacji, a w ostateczności „zakład”.
- **D5** Unikalne ID: AI 00 (SSCC), AI 21, DI 3S i S, numer inwentarzowy (rodzaj `unikalna` w kartotece albo prefiks z pakietu). Duplikat to ten sam indeks i to samo ID w sesji.
- **D6** Ilość z etykiety: Q i AI 30 w jednostce bazowej; AI 37 mnożone przez przelicznik GTIN z AI 02. AI 310n jest parsowane, ale **nie** staje się ilością.
- **D7** Kod 1D zaczynający się od DI (P, 1P, Q, 1T, 10D, 9D, 4L, 3S) to pole MH10, chyba że cały kod jest w kartotece albo jest lokalizacją.
- **D8** Ze skanera sprzętowego bez zweryfikowanych separatorów (SKN-11) kody MH10 i kody GS1, których odczyt zależy od separatora, są odrzucane, nie zgadywane.
- **D9** Wyszukiwanie kodów bez rozróżniania wielkości liter i bez spacji na brzegach.

## Pytania (nie blokują etapu 1; odpowiedzi potrzebne przed etapem 2)
1. Czy P na etykietach dostawców to wasz indeks? Jeśli tak, D3 przełączę na P.
2. Czy AI 310n (masa netto z etykiety) ma być ilością z etykiety dla pozycji w kg?
3. Format numerów inwentarzowych (prefiks?) i czy środki trwałe są w kartotece jako osobne indeksy.
4. Dane do etapu 2: działka d i świadectwa wag, średnice piast typów rolek, δ licznika RTG.
