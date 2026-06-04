"""Przykład działania algorytmu porównywania tekstu.

Uruchomienie (z katalogu backend/):
    python -m examples.run_example

Pokazuje pełny przepływ: wykrycie manipulacji -> normalizacja -> analiza
podobieństwa względem korpusu referencyjnego -> współczynniki PRP i fragmenty.
"""
from __future__ import annotations

from app.services.similarity import ReferenceDoc, analyze

CORPUS = [
    ReferenceDoc(
        id="src-101", type="internal", color="#ef4444",
        title='Praca: "Sieci neuronowe w klasyfikacji obrazów" (2021)',
        author="J. Kowalski", origin="Baza wewnętrzna",
        text=(
            "Sztuczne sieci neuronowe stanowią jeden z najważniejszych modeli "
            "uczenia maszynowego. Inspirowane są budową biologicznego układu "
            "nerwowego i składają się z połączonych ze sobą neuronów ułożonych "
            "w warstwy. Proces uczenia polega na iteracyjnym dostosowywaniu wag "
            "połączeń w taki sposób, aby minimalizować wartość funkcji straty.")),
    ReferenceDoc(
        id="src-102", type="web", color="#0ea5e9",
        title="Wikipedia — Uczenie maszynowe", origin="Źródło internetowe",
        text=(
            "Uczenie maszynowe jest poddziedziną sztucznej inteligencji "
            "zajmującą się algorytmami, które poprawiają swoje działanie na "
            "podstawie doświadczenia. W uczeniu nadzorowanym model trenowany "
            "jest na danych opatrzonych etykietami.")),
    ReferenceDoc(
        id="src-200", type="legal", color="#f59e0b",
        title="Ustawa Prawo o szkolnictwie wyższym i nauce", origin="Akt prawny",
        text=(
            "Praca dyplomowa jest samodzielnym opracowaniem zagadnienia "
            "naukowego lub artystycznego albo dokonaniem artystycznym "
            "prezentującym ogólną wiedzę i umiejętności studenta związane ze "
            "studiami na danym kierunku, poziomie i profilu.")),
]

# Praca zawiera zapożyczenia z 3 źródeł + wstawione homoglify ("е", "о" cyrylica).
THESIS = (
    "Uczenie maszynowe jest poddziedziną sztucznej inteligencji zajmującą się "
    "algorytmami, które poprawiają swoje działanie na podstawie doświadczenia. "
    "W niniejszej pracy skupiono się na klasyfikacji obrazów medycznych.\n\n"
    "Sztuczne sieci neuronowe stanowią jeden z najważniejszych modeli uczenia "
    "maszynowego. Inspirowane są budową biologicznego układu nerwowego i "
    "składają się z połączonych ze sobą neuronów ułożonych w warstwy. Własnym "
    "wkładem autora jest porównanie trzech architektur.\n\n"
    "Zgodnie z przepisami praca dyplomowa jest samodzielnym opracowaniem "
    "zagadnienia naukowego lub artystycznego albo dokonaniem artystycznym "
    "prezentującym ogólną wiedzę i umiejętności studenta związane ze studiami "
    "na danym kierunku, poziomie i profilu.\n\n"
    "Pоdsumowanie zawiera wnioski końcowe."  # "Pоdsumowanie" -> 'о' to cyrylica
)


def main() -> None:
    result = analyze(THESIS, CORPUS)
    print("=" * 64)
    print("RAPORT PODOBIEŃSTWA — przykład działania")
    print("=" * 64)
    print(f"Liczba słów:   {result.word_count}")
    print(f"Liczba znaków: {result.char_count}")
    print()
    print(f"PRP 1 (frazy ≥5 słów):  {result.prp1:>5.1f}%   ({result.prp1_phrases} fraz)")
    print(f"PRP 2 (frazy ≥25 słów): {result.prp2:>5.1f}%   ({result.prp2_phrases} fraz)")
    print(f"Akty prawne:            {result.legal:>5.1f}%")
    print()

    print("Wykryte manipulacje:")
    if result.manipulation["findings"]:
        for f in result.manipulation["findings"]:
            print(f"  [{f['severity'].upper():4}] {f['type']} — {f['count']}: {f['detail']}")
    else:
        print("  brak")
    print()

    print("Źródła zapożyczeń:")
    for s in result.sources:
        print(f"  {s.percent:>5.1f}%  {s.title}")
        print(f"          Jaccard={s.jaccard}  cosine={s.cosine}  typ={s.type}")
    print()

    print("Najdłuższe fragmenty:")
    for i, f in enumerate(result.longest, 1):
        snippet = f.text[:70] + ("…" if len(f.text) > 70 else "")
        print(f"  #{i} ({f.word_count} słów) [{f.source_id}]: {snippet}")


if __name__ == "__main__":
    main()
