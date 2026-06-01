# REVAS · Centrum dowodzenia (TSL)

Jednoplikowa aplikacja webowa (React + Tailwind) wspomagająca prowadzenie symulacji
biznesowej **REVAS** w branży transportowej (TSL). Automatyzuje obliczenia, które gra
wymaga ręcznie, i śledzi finanse oraz stany magazynowe pomiędzy rundami (1 runda = 1 miesiąc,
gra trwa 12 rund, kapitał startowy 40 000 zł).

## Uruchomienie

Otwórz plik **`index.html`** w przeglądarce. To kompletna aplikacja w jednym pliku —
bez instalacji i bez backendu. React, ReactDOM i Tailwind ładowane są z CDN, więc przy
pierwszym otwarciu potrzebny jest dostęp do internetu. Dane zapisują się lokalnie
w przeglądarce (`localStorage`); dostępny jest też eksport/import stanu w formacie JSON.

## Moduły

| Zakładka | Funkcja |
|---|---|
| **Pulpit** | Kluczowe wskaźniki rundy, porównanie prognoza vs realizacja, ostrzeżenie o ujemnym saldzie. |
| **Oferta i zatrudnienie** | Prognozowany popyt miesięczny, sumaryczne roboczogodziny per typ kierowcy i rekomendowana liczba etatów (z opcją ½ etatu). |
| **Zasoby i zakupy** | Dokładne zapotrzebowanie na zasoby (zaokrąglanie do kart paliwa / pakietów punktów), koszyk z auto-wyborem najtańszego dostawcy, koszt per dostawca, ręczne nadpisanie; kalkulacja floty (CAPEX). |
| **Magazyn** | Kupione / zużyte / pozostałe zasoby; decyzja magazynować (50 zł/dostawca) czy zwrócić (10% wartości) z rekomendacją tańszej opcji. |
| **Finanse** | Bilans rundy: przychody − koszty (zasoby, wynagrodzenia z +19% ZUS dla UoP, magazyn, reklama, biuro, bank...). Narastające saldo przez 12 rund. |
| **Utracona sprzedaż** | Realny popyt vs prognoza i diagnoza wąskiego gardła: zabrakło pracownika / sprzętu / którego konkretnie zasobu. |
| **Dostawcy (cennik)** | W pełni edytowalna tabela cen 6 dostawców × 9 zasobów × 3 poziomy jakości. |
| **Import / Pliki** | Wczytywanie cenników dostawców i stanów magazynowych z plików **.xlsx / .xls / .csv** (przeciągnij-i-upuść). Auto-wykrywanie kolumn i nazw zasobów + ręczne mapowanie, podgląd arkusza do analizy. Dane trafiają do cennika i magazynu. |
| **Historia rund** | Zatwierdzanie rund, wykres salda, eksport podsumowania. |

## Wbudowane zasady gry

- Zdolność przerobowa: pełny etat = 160 rbh/mc, ½ etatu = 80 rbh/mc.
- Składki ZUS pracodawcy: +19% od brutto przy umowie o pracę (zlecenie bez narzutu).
- Minimalne wynagrodzenie kierowcy: 4806 zł (walidacja ostrzega o wartości poniżej).
- Paliwo w kartach po 1000 l, punkty poboru opłat w pakietach po 1200 — zaokrąglane w górę.
- Zasoby firmowe (licencje, OC, monitoring, abonament giełdy) liczone raz na firmę;
  zasoby per-przejazd (paliwo, przeglądy, punkty) mnożone przez prognozowany popyt.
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

## Uwaga o danych (ważne)

Dane usług, sprzętu, wymagań zasobowych i reguł gry są wbudowane na stałe zgodnie z instrukcją.
Pliki **`Dostawca*.xlsx`** z pełnymi cennikami 6 dostawców **nie były dołączone** do projektu,
dlatego:

- ceny dostawcy **Bis** pochodzą wprost z instrukcji,
- dla pozostałych dostawców (DealTag, FullService, InterShop, OfficeShop, Traftixx) wstawiono
  **ceny referencyjne** z instrukcji (oznaczone „ref." w zakładce Dostawcy),
- **roboczogodziny** dla usług całopojazdowych (800 km i Fresh 600 km) przyjęto z proporcji
  km (16 i 12 rbh) — oznaczone i edytowalne.

Wszystkie te wartości można poprawić bezpośrednio w aplikacji (zakładka **Dostawcy** oraz pola
rbh w zakładce **Oferta**). Po wpisaniu dokładnych cen z plików gry optymalizator natychmiast
je uwzględni. Żadna cena nie jest zgadywana — pola edytowalne są oznaczone.

**Najszybszy sposób uzupełnienia danych:** w zakładce **Import / Pliki** wgraj oryginalne
pliki `Dostawca*.xlsx` — aplikacja automatycznie rozpozna zasoby i kolumny cen (3 poziomy
jakości) i wczyta cennik wybranego dostawcy. Tak samo można zaimportować stany magazynowe.
Import wymaga jednorazowego dostępu do internetu (biblioteka odczytu XLSX ładowana z CDN).
