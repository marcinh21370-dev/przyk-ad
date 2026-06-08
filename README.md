# REVAS · Centrum dowodzenia (TSL)

Jednoplikowa aplikacja webowa (React + Tailwind) wspomagająca prowadzenie symulacji
biznesowej **REVAS** w branży transportowej (TSL). Automatyzuje obliczenia, które gra
wymaga ręcznie, i śledzi finanse oraz stany magazynowe pomiędzy rundami (1 runda = 1 miesiąc,
gra trwa 12 rund, kapitał startowy 40 000 zł).

## Uruchomienie

Otwórz plik **`index.html`** w przeglądarce. To kompletna aplikacja w jednym pliku —
bez instalacji i bez backendu. React, ReactDOM, Tailwind i fonty (Inter/Sora) ładowane są
z CDN, więc przy pierwszym otwarciu potrzebny jest dostęp do internetu. Dane zapisują się
lokalnie w przeglądarce (`localStorage`); dostępny jest też eksport/import stanu w formacie JSON.

Interfejs ma postać profesjonalnego pulpitu: **boczne menu** z pogrupowanymi modułami
(Planowanie / Operacje / Finanse / Dane), górny pasek ze stanem salda i bieżącą rundą,
ciemny motyw, responsywność (na telefonie menu chowa się do szuflady).

## Moduły

| Zakładka | Funkcja |
|---|---|
| **Pulpit** | Kluczowe wskaźniki rundy, porównanie prognoza vs realizacja, ostrzeżenie o ujemnym saldzie. |
| **Przelicznik zasobów** | Wpisujesz liczbę przejazdów dla usług → automatyczne przeliczenie zapotrzebowania na każdy zasób (paliwo→karty, punkty→pakiety, zasoby firmowe = 1) wraz z kosztem u najtańszego dostawcy. |
| **Oferta i zatrudnienie** | Prognozowany popyt miesięczny, sumaryczne roboczogodziny per typ kierowcy i rekomendowana liczba etatów (z opcją ½ etatu). |
| **Zasoby i zakupy** | Dokładne zapotrzebowanie na zasoby (zaokrąglanie do kart paliwa / pakietów punktów), koszyk z auto-wyborem najtańszego dostawcy, koszt per dostawca, ręczne nadpisanie; kalkulacja floty (CAPEX). |
| **Magazyn** | Kupione / zużyte / pozostałe zasoby; decyzja magazynować (50 zł/dostawca) czy zwrócić (10% wartości) z rekomendacją tańszej opcji. |
| **Finanse** | Bilans rundy: przychody − koszty (zasoby, wynagrodzenia z +19% ZUS dla UoP, magazyn, reklama, biuro, bank...). Narastające saldo przez 12 rund. |
| **Utracona sprzedaż** | Realny popyt vs prognoza i diagnoza wąskiego gardła: zabrakło pracownika / sprzętu / którego konkretnie zasobu. |
| **Dostawcy (cennik)** | W pełni edytowalna tabela cen 6 dostawców × 11 zasobów × 3 poziomy jakości. |
| **Import / Pliki** | Wczytywanie cenników dostawców i stanów magazynowych z plików **.xlsx / .xls / .csv** (przeciągnij-i-upuść). Auto-wykrywanie kolumn i nazw zasobów + ręczne mapowanie, podgląd arkusza do analizy. Dane trafiają do cennika i magazynu. |
| **Historia rund** | Zatwierdzanie rund, wykres salda, eksport podsumowania. |

## Wbudowane zasady gry

- Zdolność przerobowa: pełny etat = 160 rbh/mc, ½ etatu = 80 rbh/mc.
- Składki ZUS pracodawcy: +19% od brutto przy umowie o pracę (zlecenie bez narzutu).
- Minimalne wynagrodzenie kierowcy: 4806 zł (walidacja ostrzega o wartości poniżej).
- Paliwo w kartach po 1000 l, punkty poboru opłat w pakietach po 1200 — zaokrąglane w górę.
- Zasoby firmowe (licencje, OC, monitoring, abonament giełdy, doradca ADR) liczone raz na firmę;
  zasoby per-przejazd (paliwo, przeglądy, punkty) mnożone przez liczbę przejazdów / prognozowany popyt.
- Zasoby firmowe można oznaczyć jako **„Posiadam"** (już kupione) — wtedy nie są wliczane do
  kosztu ani pokazywane jako „do kupienia" (kupuje się je raz na całą grę, nie co rundę).
- Wszystkie obliczenia są transparentne — przy każdym module dostępne są wzory i wyniki pośrednie.

## Wzory

```
Prognozowany popyt miesięczny = popyt roczny / 12 × wskaźnik sezonowości
Roboczogodziny łącznie        = Σ (prognozowany popyt usługi × rbh usługi)
Liczba pracowników            = ⌈ roboczogodziny łącznie / 160 ⌉   (osobno per typ kierowcy)
Liczba kart paliwa            = ⌈ Σ (popyt × litry/przejazd) / 1000 ⌉
Liczba pakietów punktów       = ⌈ Σ (popyt × pkt/przejazd) / 1200 ⌉
Wynik rundy                   = przychody − koszty
```

## Dane (z plików gry)

Wbudowane na stałe są **rzeczywiste dane z plików „Wymagania dotyczące usługi"** — 7 usług:

1. Przewóz osób – krajowy (600 km)
2. Przewóz osób – krajowy (1200 km)
3. Przewóz całopojazdowy – krajowy 24t (800 km)
4. Przewóz całopojazdowy Fresh – krajowy 22t (600 km, chłodnia)
5. Przewóz całopojazdowy ADR – krajowy 24t (1600 km)
6. Przewóz całopojazdowy – międzynarodowy 24t (2400 km)
7. Przewóz całopojazdowy ADR – międzynarodowy 24t (3200 km)

Dla każdej: sprzęt, typ kierowcy (ze średnimi wynagrodzeniami wg jakości), zasoby firmowe
i per-przejazd oraz ceny (średnie rynkowe wg jakości). Punkty poboru opłat = dystans w km,
paliwo = 0,1 l/km (osoby) lub 0,4 l/km (całopojazdowy).

Czego brakuje (do uzupełnienia):

- **Ceny per dostawca** — pliki to wymagania usług, a nie cenniki dostawców. Znane są ceny
  **Bis** (z instrukcji); pozostali (DealTag, FullService, InterShop, OfficeShop, Traftixx)
  są zasiani **średnimi cenami** z plików (oznaczone „ref."). Wgraj `Dostawca*.xlsx` w zakładce
  **Import / Pliki** albo wpisz ceny ręcznie w **Dostawcy** — optymalizator uwzględni je od razu.
- **Roboczogodziny (rbh)** dla usług całopojazdowych — pliki ich nie zawierają, więc przyjęto
  proporcję 1 rbh / 50 km (800→16, 1600→32, 2400→48 rbh; usługi osobowe: 12 i 24 z instrukcji).
  Wartości oznaczone i edytowalne w zakładce **Oferta**.

Żadna cena nie jest zgadywana — pola założone/edytowalne są wyraźnie oznaczone.

**Najszybszy sposób uzupełnienia danych:** w zakładce **Import / Pliki** wgraj oryginalne
pliki `Dostawca*.xlsx` — aplikacja automatycznie rozpozna zasoby i kolumny cen (3 poziomy
jakości) i wczyta cennik wybranego dostawcy. Tak samo można zaimportować stany magazynowe.
Import wymaga jednorazowego dostępu do internetu (biblioteka odczytu XLSX ładowana z CDN).
