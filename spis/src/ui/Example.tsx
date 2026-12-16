import type { ReactNode } from 'react';
import type { Inventory } from '../types';
import { db, nowIso, uuid } from '../db';
import { parseAliases, parseItems, parseLocations } from '../data/master';
import { share } from '../data/io';
import { go, info, Screen } from './common';

// Example data: washers and a few other positions. The codes match the printable "Kody testowe" page,
// so every step below can be tried with a real scan.
const KARTOTEKA = `indeks;nazwa;jednostka;rodzaj;wlasciciel;klasa_abc;msl
PDK-M6;Podkładka płaska M6 ocynk;szt;ilościowa;;A;
PDK-M8;Podkładka płaska M8 ocynk;szt;ilościowa;;B;
PDK-M10S;Podkładka sprężysta M10;szt;ilościowa;;C;
SMAR-01;Smar litowy;kg;ilościowa;;C;
R-10K;Rezystor 10k 0603 (rolka);szt;ilościowa;;A;3
`;
const ALIASY = `alias;indeks;przelicznik
5901234123457;PDK-M6;1
15901234123454;PDK-M6;500
96385074;PDK-M8;1
RC0603FR-0710KL;R-10K;1
`;
const LOKALIZACJE = `kod;nazwa;typ;wlasciciel
L-A01-01;Regał A, półka 1;regał;
L-A01-02;Regał A, półka 2;regał;
L-A01-03;Regał A, półka 3;regał;
L-B02-01;Szafa narzędziowa B2;szafa;
`;

async function createExample() {
  const id = uuid();
  const { items } = parseItems(KARTOTEKA, id);
  parseAliases(ALIASY, items);
  const { locations } = parseLocations(LOKALIZACJE, id);
  const inv: Inventory = {
    id, name: 'Przykład — podkładki', area: 'Magazyn A (przykład)', cutoff: nowIso().slice(0, 16), team: 'Jan Kowalski, Anna Nowak',
    responsible: 'Piotr Wiśniewski', createdAt: nowIso(), coordinator: true, itemCount: items.length, locationCount: locations.length,
    config: {
      locationPrefix: 'L-', assetPrefix: 'INV-', xrayDelta: '', uD: '1',
      scales: [{ id: uuid(), name: 'Waga stołowa', unit: 'kg', d: '0.002' }, { id: uuid(), name: 'Waga precyzyjna', unit: 'g', d: '0.1' }],
      reelTypes: [{ id: uuid(), name: '7″', hub: '60' }],
    },
  };
  await db.transaction('rw', [db.inventories, db.items, db.locations], async () => {
    await db.inventories.add(inv);
    await db.items.bulkAdd(items);
    await db.locations.bulkAdd(locations);
  });
  await info('Przykładowy spis gotowy', 'Kartoteka (5 pozycji), aliasy, 4 lokalizacje, 2 wagi i typ rolki są już wczytane. Teraz: Nowa sesja → liczenie według kroków 4–16.');
  go(`#/inv/${id}`);
}

const csv = (name: string, text: string) => () => void share(text, name, 'text/csv').catch(() => undefined);

/** One step: what it does, what it needs (small print), how to do it on the example. */
function Step({ n, title, does, needs, children }: { n: number; title: string; does: ReactNode; needs: ReactNode; children: ReactNode }) {
  return (
    <section className="card ex-step">
      <h2><span className="tag">{n}</span> {title}</h2>
      <p>{does}</p>
      <p className="hint">Potrzebne: {needs}</p>
      <ol className="ex-do">{children}</ol>
    </section>
  );
}

export function Example() {
  return (
    <Screen title="Przykład krok po kroku" back="#/settings">
      <p>Cały spis na przykładzie <b>podkładek</b> w małym magazynie: od założenia spisu do raportu i wydruku.</p>
      <p className="hint">Kody z przykładu są na stronie „Kody testowe (druk)”: wydrukuj ją albo otwórz na drugim ekranie i skanuj kamerą. Każdy kod można też wpisać: „Kod ręcznie”.</p>
      <button className="primary wide" onClick={() => void createExample()} data-testid="create-example">Utwórz przykładowy spis (kroki 1–3 gotowe)</button>
      <div className="row3">
        <button onClick={csv('kartoteka.csv', KARTOTEKA)}>kartoteka.csv</button>
        <button onClick={csv('aliasy.csv', ALIASY)}>aliasy.csv</button>
        <button onClick={csv('lokalizacje.csv', LOKALIZACJE)}>lokalizacje.csv</button>
      </div>
      <p className="hint">Pliki CSV z przykładu — wzór do przygotowania własnych (otwórz w Excelu, podmień dane, zapisz jako CSV).</p>

      <h2>Przygotowanie (koordynator)</h2>
      <Step n={1} title="Założenie spisu" does="Spis to jedno zdarzenie inwentaryzacyjne. Wszystkie sesje, wpisy i raporty należą do niego." needs="nazwa, pole spisowe, cut-off (chwila zamrożenia ruchów), zespół, osoba materialnie odpowiedzialna.">
        <li>Ekran główny → <b>Nowy spis (koordynator)</b>.</li>
        <li>Nazwa: <i>Przykład — podkładki</i>, pole spisowe: <i>Magazyn A</i>, cut-off: dziś 15:00 → <b>Załóż spis</b>.</li>
      </Step>
      <Step n={2} title="Kartoteka, aliasy, lokalizacje" does="Kartoteka mówi, co to za pozycja i w jakiej jednostce się liczy. Alias łączy kod z etykiety z indeksem, a przelicznik zamienia karton na sztuki. Lista lokalizacji daje postęp „X z Y” i raport niepoliczonych." needs="pliki CSV bez ilości (stan księgowy jest odrzucany); separator ; , albo tabulator. Bez kartoteki kluczem jest sam kod.">
        <li>Na ekranie spisu: <b>kartoteka.csv</b> → wybierz plik → raport „zaimportowano 5”.</li>
        <li><b>aliasy.csv</b>: EAN 5901234123457 = 1 szt. PDK-M6, karton ITF-14 15901234123454 = 500 szt.</li>
        <li><b>lokalizacje.csv</b>: L-A01-01 … L-B02-01.</li>
      </Step>
      <Step n={3} title="Ustawienia spisu i pakiet" does="Prefiksy mówią, które kody to lokalizacje i numery inwentarzowe. Wagi i typy rolek są potrzebne do liczenia wagowego i ze średnicy. Pakiet przenosi to wszystko na telefony liczących." needs="działka d wagi (z tabliczki), u ze świadectwa wzorcowania, jeśli jest (wpisz U/2); zmierzona średnica piasty rolki.">
        <li>Prefiks lokalizacji <i>L-</i>, numerów inwentarzowych <i>INV-</i>.</li>
        <li>Wagi: <i>Waga stołowa, kg, d = 0,002</i>; <i>Waga precyzyjna, g, d = 0,1</i>. Typ rolki <i>7″, piasta 60 mm</i> → <b>Zapisz ustawienia spisu</b>.</li>
        <li><b>Generuj kod</b> → pracownik na swoim telefonie: ekran główny → <b>Dołącz do spisu (kod)</b> → aparat na kod (bez internetu). Bez aparatu: <b>Eksportuj pakiet spisu (plik)</b>.</li>
      </Step>

      <h2>Liczenie</h2>
      <Step n={4} title="Sesja i test skanera" does="Sesja to jedna osoba, jedno urządzenie, jedna runda. Test sprawdza, czy skaner przesyła znaki sterujące potrzebne do kodów 2D." needs="osoba lub zespół; etykieta testowa z „Kodów testowych”. Bez skanera sprzętowego: „Pomiń”.">
        <li>Na spisie: osoba <i>Jan Kowalski</i>, tryb <b>Skan, potem ilość</b> → <b>Rozpocznij sesję</b>.</li>
        <li>Zeskanuj etykietę testową → „separatory dochodzą” → <b>Gotowe</b>.</li>
      </Step>
      <Step n={5} title="Lokalizacja" does="Każdy wpis należy do bieżącej lokalizacji, widocznej u góry dużymi literami. Bez niej towar się nie zapisze." needs="etykieta półki z kodem (lista albo prefiks L-); bez etykiety: „lub wpisz / wybierz z listy” i wpisz nazwę, np. „Regał przy oknie”.">
        <li>Zeskanuj <b>L-A01-01</b> → u góry „L-A01-01, Regał A, półka 1”.</li>
      </Step>
      <Step n={6} title="Towar z kalkulatorem" does="Skan rozpoznaje pozycję po kodzie albo aliasie; ilość wpisujesz klawiaturą aplikacji. Działania liczą się dokładnie, a wyrażenie zostaje zapisane." needs="kod na opakowaniu (EAN, indeks, alias).">
        <li>Zeskanuj EAN <b>5901234123457</b> → „PDK-M6 Podkładka płaska M6”.</li>
        <li>Wpisz <i>12×24+7</i> (pod polem „= 295 szt.”) → <b>Zapisz</b>.</li>
      </Step>
      <Step n={7} title="Karton z przelicznikiem i opakowania" does="Kod kartonu z aliasów podpowiada ilość w sztukach. „Opakowania” liczą palety × kartony × sztuki + luzem." needs="alias kartonu z przelicznikiem w aliasy.csv.">
        <li>Zeskanuj karton <b>15901234123454</b> → ilość podpowiedziana: <i>500</i> → <b>Zapisz</b>.</li>
        <li>Albo <b>Opakowania</b>: 2 palety × 10 kartonów × 500 + 37 luzem.</li>
      </Step>
      <Step n={8} title="Tryby: skan = +1 i licznik" does="W trybie „Skan = +1” każdy skan dodaje 1 (albo przelicznik kartonu). Kamerą trzeba jeszcze dotknąć „Dodaj”. „Licznik” to przyciski +1 / −1 / +10." needs="nic dodatkowego; tryb zmieniasz u góry ekranu liczenia.">
        <li>Wybierz <b>Skan = +1</b>, zeskanuj EAN 3 razy → 3 wpisy po 1 szt.</li>
      </Step>
      <Step n={9} title="Drobnica na wadze" does="Liczba sztuk z masy: n = sztuki próbki × masa całości / masa próbki. Wynik to szacunek „n ± U”. Rozrzut mas (CV) bierze się z ≥ 3 próbek albo z historii pozycji." needs="waga w ustawieniach spisu; pozycja liczona w sztukach.">
        <li>Zeskanuj <b>PDK-M6</b> (wpisz ręcznie) → <b>Waga</b>.</li>
        <li>Próbka: <i>50</i> szt., masa <i>0,600</i>; „+ kolejna próbka”: <i>0,606</i> i <i>0,594</i>.</li>
        <li>Masa całości <i>12</i> → wynik „1000 ± 13 szt. (szacunek; U orientacyjna)” → <b>Zapisz</b>.</li>
        <li>Na kolejnej półce aplikacja podsunie tę próbkę: ważysz tylko całość.</li>
      </Step>
      <Step n={10} title="Karton w połowie pełny — wzorzec kartonu" does="Wzorzec to zdjęcie etykiety kartonu i jej dane: sztuk w pełnym kartonie, masa 1 sztuki, tara. Po zeskanowaniu kodu kartonu widać etykietę, a „Waga z wzorca” liczy sztuki bez wysypywania: (masa kartonu − tara) ÷ masa 1 szt. Tarę można zmienić przy ważeniu." needs="wzorzec (Ekran główny → Baza danych → Wzorce kartonów → Dodaj: zdjęcie etykiety, kod odczyta się sam); waga w ustawieniach spisu.">
        <li>Baza danych → Wzorce kartonów → <b>Dodaj wzorzec</b> → zdjęcie etykiety → sztuk <i>200</i>, masa 1 szt. <i>24,36</i> g, tara <i>247,6</i> g → <b>Zapisz</b>.</li>
        <li>Przy liczeniu zeskanuj kod kartonu → karta z etykietą → <b>Pełny karton: 200</b> albo <b>Waga z wzorca</b>.</li>
        <li>Wpisz masę kartonu, np. <i>2683,6</i> g → „= 100 szt.” → <b>Zapisz</b>.</li>
      </Step>
      <Step n={11} title="Liczenie ze zdjęcia" does="Zdjęcie tacy z podkładkami: znaczniki stawiasz palcem, „Podpowiedz” proponuje je automatycznie, a zlepione obiekty oznacza na żółto. Ilość to zatwierdzona liczba znaczników; miniatura zostaje jako dowód." needs="aparat, kontrastowe tło, części nie leżą na sobie.">
        <li>Zeskanuj EAN-8 <b>96385074</b> (PDK-M8) → <b>Zdjęcie</b> → zrób zdjęcie → <b>Podpowiedz</b>.</li>
        <li>Dotknij pominiętej podkładki (dodaj), dotknij błędnego znacznika (usuń) → <b>Zatwierdź N</b>.</li>
      </Step>
      <Step n={12} title="Rolka SMD" does="Etykieta producenta (kod 2D albo kolejne kody 1D: 1P, Q, 1T). Gdy fabryczna plomba jest cała, liczy się ilość z etykiety. Bez plomby: średnica nawoju, waga albo ręcznie." needs="do średnicy typ rolki i punkt kalibracji (rolka z plombą zmierzona suwmiarką). Rolek w worku MBB nie otwieraj.">
        <li>Zeskanuj etykietę MH10 z „Kodów testowych” → <b>Tak</b> → przy D wpisz <i>170</i>, typ 7″ → <b>Zapisz</b> (punkt kalibracji).</li>
        <li>Druga rolka: <b>Nie</b> → <b>Średnica</b> → D <i>120</i> → „2134 ± 111 szt. (szacunek…)” → <b>Zapisz</b>.</li>
      </Step>
      <Step n={13} title="Środek trwały" does="Numer inwentarzowy to unikalne ID: liczy się raz, zawsze 1 szt., z opcjonalnym stanem." needs="prefiks numerów inwentarzowych (INV-) albo rodzaj „unikalna” w kartotece.">
        <li>Zeskanuj <b>L-B02-01</b>, potem <b>INV-000123</b> → „Uszkodzony” → <b>Zapisz</b>.</li>
        <li>Drugi skan tego numeru → ostrzeżenie „Już policzone”, ilość się nie zmienia.</li>
      </Step>
      <Step n={14} title="Zakończenie półki" does="„Zakończ lokalizację” zamyka policzoną półkę, a „Pusta” zapisuje wynik 0. Postęp w nagłówku: „X z Y lokalizacji”." needs="przy „Zakończ” co najmniej jeden wpis; przy „Pusta” — żadnego.">
        <li>Na L-A01-01 → <b>Zakończ lokalizację</b>. Zeskanuj <b>L-A01-03</b> → <b>Pusta</b>.</li>
      </Step>
      <Step n={15} title="Pomyłki" does="Nic nie jest kasowane: poprawka to nowy wpis z powodem, widoczny w historii." needs="nic.">
        <li><b>Cofnij ostatni</b> — cofa ostatni wpis.</li>
        <li><b>Menu → Wszystkie wpisy</b> → wpis → <b>Korekta</b> (nowa ilość i powód) albo <b>Cofnij wpis</b>.</li>
        <li><b>Przelicz od nowa</b> — nowe liczenie półki zastępuje wszystkie jej wcześniejsze wpisy.</li>
      </Step>
      <Step n={16} title="Statusy w kamerze i tryb seryjny" does="Kamera zaznacza przy unikalnych ID: zielony — policzony w tej sesji, czerwony — konflikt, szary — niepoliczony. Tryb seryjny zbiera nowe ID z kadru i zapisuje całą listę jednym dotknięciem." needs="etykiety z przodu (kartony, szafy narzędziowe), wzorzec ID, np. INV-.">
        <li><b>Menu → Statusy w kamerze</b> → zaznacz <b>Tryb seryjny</b> → <b>Zatwierdź N</b>.</li>
      </Step>

      <h2>Zakończenie i kontrola</h2>
      <Step n={17} title="Kopia, podsumowanie, eksport, druk" does="JSON to pełna kopia z sumą kontrolną, XLSX jest dla ludzi, CSV dla systemów. Arkusz do druku to protokół z podpisami. Po zamknięciu sesja jest tylko do odczytu." needs="sposób wysłania pliku (mail, Drive, komunikator).">
        <li>Pasek „Zrób kopię” (co 30 min / 200 wpisów) → <b>Eksportuj JSON</b>.</li>
        <li><b>Menu → Podsumowanie</b> → <b>XLSX</b> / <b>JSON</b> → <b>Arkusz do druku</b> → <b>Zamknij sesję</b>.</li>
      </Step>
      <Step n={18} title="Raport różnic i runda 2" does="Koordynator scala sesje i dostaje listę półek do ponownego liczenia. Runda 2 liczy je na ślepo (inna osoba), a raport porównuje obie rundy: zgodne / różnica / nieokreślona." needs="pliki JSON od liczących; druga osoba do kontroli.">
        <li>Na spisie: <b>Importuj sesje (JSON)</b> → <b>X-ray → Raport różnic</b> → <b>Eksportuj pakiet rundy 2</b>.</li>
        <li>Kontrolujący: <b>Dołącz</b> pakietem → sesja <b>runda 2</b> → <b>Lista do przeliczenia</b> → liczenie → eksport JSON.</li>
        <li>Koordynator importuje plik → raport różnic. Decyzje podejmuje komisja.</li>
      </Step>
      <Step n={19} title="Gdy skaner nie działa" does="Diagnostyka pokazuje surowy odczyt (⟨GS⟩, ⟨RS⟩), odstępy między znakami i wynik rozpoznania." needs="skaner w trybie klawiatury z sufiksem Enter; najlepiej z prefiksem (np. ~) ustawionym też w aplikacji.">
        <li>Ekran główny → <b>Diagnostyka skanera</b> → zeskanuj kod → przeczytaj podpowiedź (np. „ustaw próg 70 ms”).</li>
      </Step>
    </Screen>
  );
}
