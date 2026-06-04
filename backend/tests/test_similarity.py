"""Testy algorytmu podobieństwa i wykrywania manipulacji."""
from app.services.manipulation import detect_manipulation, normalize_text
from app.services.similarity import ReferenceDoc, analyze, cosine, jaccard, shingles


def _corpus():
    return [
        ReferenceDoc(
            id="A", type="internal",
            title="Źródło A",
            text="Sztuczne sieci neuronowe stanowią jeden z najważniejszych modeli uczenia maszynowego inspirowane budową układu nerwowego."),
        ReferenceDoc(
            id="LEX", type="legal",
            title="Ustawa",
            text="Praca dyplomowa jest samodzielnym opracowaniem zagadnienia naukowego lub artystycznego prezentującym wiedzę studenta."),
    ]


def test_jaccard_identical_sets():
    s = {"a b c", "b c d"}
    assert jaccard(s, s) == 1.0


def test_jaccard_disjoint():
    assert jaccard({"a b c"}, {"x y z"}) == 0.0


def test_cosine_identical():
    w = ["ala", "ma", "kota"]
    assert round(cosine(w, w), 5) == 1.0


def test_shingles_count():
    words = ["a", "b", "c", "d"]
    assert shingles(words, 2) == {"a b", "b c", "c d"}


def test_detects_exact_borrowing():
    thesis = ("Sztuczne sieci neuronowe stanowią jeden z najważniejszych modeli "
              "uczenia maszynowego inspirowane budową układu nerwowego. "
              "To jest oryginalny fragment napisany samodzielnie przez autora pracy.")
    result = analyze(thesis, _corpus())
    assert result.prp1 > 0
    assert any(s.id == "A" for s in result.sources)
    assert result.longest, "powinien istnieć co najmniej jeden fragment"


def test_legal_coefficient():
    thesis = "Praca dyplomowa jest samodzielnym opracowaniem zagadnienia naukowego lub artystycznego prezentującym wiedzę studenta oraz coś."
    result = analyze(thesis, _corpus())
    assert result.legal > 0


def test_homoglyph_detection_and_normalization():
    # 'е' i 'о' to znaki cyrylicy
    raw = "Sztuczne siеci nеuronowе są оparte na warstwach."
    report = detect_manipulation(raw)
    assert report.suspicious
    assert "sieci neuronowe są oparte" in normalize_text(raw).lower()


def test_zero_width_detection():
    raw = "tekst​z​ukrytymi​znakami"
    report = detect_manipulation(raw)
    assert report.suspicious
    assert "​" not in normalize_text(raw)


def test_original_text_low_score():
    thesis = ("Niniejsza praca prezentuje całkowicie autorskie badania nad "
              "zupełnie nowym zagadnieniem opisanym własnymi słowami autora.")
    result = analyze(thesis, _corpus())
    assert result.prp1 == 0.0
