"""Scenariusze obu filmów. Czasy ujęć (t) to sekundy w nagraniach źródłowych:
A = kierunki.mp4 (stary film o kierunkach), B = praktyka.mp4 (stary film o laboratoriach).
x0/y0 nadpisują domyślny obszar bez starych napisów (patrz SRC w render.py)."""


def shot(src, t, **kw):
    return dict(src=src, t=t, **kw)


def split(title, shot_, dur, sub=None, chip=None, loc=None, counter=None, num=None, **kw):
    return dict(type='split', title=title, shot=shot_, dur=dur, sub=sub, chip=chip, loc=loc, counter=counter,
                num=num, **kw)


def chapter(chip, title, dur, kicker='', sub=None):
    return dict(type='chapter', chip=chip, title=title, dur=dur, kicker=kicker, sub=sub)


# --- ujęcia (najlepsze fragmenty scen źródłowych) ---
FACADE = shot('B', 0.35, x0=0.36, y0=0.0, speed=1.0, zoom=0.05, fx=1.0)
STAIRS = shot('B', 3.9, x0=0.36, y0=0.0, zoom=0.07, ax=0.5)
PLC = shot('B', 8.9, zoom=0.07)
ROBOT = shot('B', 12.95, fx=0.0, ax=0.0, zoom=0.07)
AUTOMATION = shot('B', 19.1, zoom=0.06)
MECHATRONICS = shot('B', 22.95, fx=0.0, ax=0.0, zoom=0.06)
ELECTRONICS = shot('B', 27.55, fx=0.0, ax=0.0, zoom=0.06)
MACHINES = shot('B', 32.35, fx=0.0, ax=0.0, zoom=0.06)
PRINT3D = shot('B', 36.95, fx=0.0, ax=0.0, zoom=0.06)
MATERIALS = shot('B', 41.75, fx=0.0, ax=0.0, zoom=0.06)
NETWORK = shot('B', 47.4, zoom=0.06)
CHEMISTRY = shot('B', 52.0, zoom=0.06)
DIET = shot('B', 56.8, zoom=0.06)
TEAM = shot('B', 60.8, x0=0.38, y0=0.0, zoom=0.06)
BUFFET = shot('B', 65.15, x0=0.38, y0=0.0, speed=1.0, zoom=0.05)
GYM_B = shot('B', 68.3, x0=0.45, y0=0.0, zoom=0.06)
LAB_WIDE = shot('B', 71.9, x0=0.38, y0=0.0, speed=0.37)  # CTA 5 s kończy się przed planszą 74.0

GATE = shot('A', 0.6, speed=1.0)
ALLEY = shot('A', 6.5, speed=0.64)          # CTA 5.6 s mieści się przed cięciem 10.5
IT_ROOM = shot('A', 18.0, x0=0.40, speed=1.0, zoom=0.05)
NURSING = shot('A', 40.95, x0=0.39, y0=0.23, fx=0.0, speed=0.9, zoom=0.05)
PRESCHOOL = shot('A', 55.0, x0=0.53, zoom=0.05)
REHAB = shot('A', 61.0, y0=0.23, zoom=0.05)
LANGUAGE = shot('A', 67.0, zoom=0.05)
SPORTS_HALL = shot('A', 72.1, speed=1.0, zoom=0.05)
LECTURE_SEC = shot('A', 80.0, x0=0.55, zoom=0.05)
LECTURE_ADM = shot('A', 86.0, x0=0.55, zoom=0.05)
FINANCE = shot('A', 92.0, zoom=0.05)
LIBRARY = shot('A', 103.3, x0=0.40, zoom=0.05)
DORM = shot('A', 107.5, zoom=0.05)
ALLEY_END = shot('A', 115.45, speed=0.55)  # lista 6.25 s kończy się przed planszą końcową 119.3

T, Z, E, S, L = ('TECHNIKA', 'ZDROWIE', 'EDUKACJA, JĘZYKI I SPORT', 'SPOŁECZEŃSTWO, EKONOMIA I BEZPIECZEŃSTWO',
                 'ŻYCIE STUDENCKIE')
BAR_A = 2.5        # 96 BPM: takt 2,5 s, ćwierćnuta 0,625 s
HALF_A = BAR_A / 2
URL = 'uczelniaoswiecim.edu.pl'
NAME = 'Małopolska Uczelnia Państwowa\nim. rotmistrza Witolda Pileckiego w Oświęcimiu'


def field(n, title, shot_, sub, loc, chip):
    return split(title, shot_, BAR_A, sub=sub, chip=chip, loc=loc, counter=f'*{n:02d}* / 14', num=f'{n:02d}')


KIERUNKI = dict(bpm=96, scenes=[
    dict(type='text', dur=BAR_A, bg=[ROBOT, NURSING, LANGUAGE, SPORTS_HALL], bg_step=0.625,
         lines=['Nie wiesz, jaki kierunek *wybrać?*'], dark=0.55),
    dict(type='text', dur=BAR_A, bg=[PRESCHOOL, MACHINES, FINANCE, DIET], bg_step=0.625,
         lines=[('*14 kierunków.*', 1.0), ('Zobacz, gdzie będziesz się uczyć.', 0.62)], dark=0.55),
    split('Małopolska Uczelnia Państwowa', FACADE, BAR_A, sub='im. rotmistrza Witolda Pileckiego',
          chip='OŚWIĘCIM', flash=True),

    chapter(T, 'Technika', HALF_A, kicker='01 / 04', sub='4 kierunki'),
    field(1, 'Mechatronika', ROBOT, 'Programujesz roboty przemysłowe', 'Laboratorium Robotyzacji Procesów', T),
    field(2, 'Informatyka', IT_ROOM, 'Programujesz w C++ i Javie', 'Pracownia komputerowa', T),
    field(3, 'Zarządzanie i inżynieria produkcji', AUTOMATION, 'Usprawniasz procesy produkcyjne',
          'Laboratorium Automatyki i Sterowania Procesami', T),
    field(4, 'Energetyka odnawialna i zarządzanie energią', MACHINES, 'Pracujesz z maszynami elektrycznymi',
          'Laboratorium Elektrotechniki i Maszyn Elektrycznych', T),

    chapter(Z, 'Zdrowie', HALF_A, kicker='02 / 04', sub='2 kierunki'),
    field(5, 'Pielęgniarstwo', NURSING, 'Ćwiczysz na symulatorach pacjenta',
          'Sala opieki pielęgniarskiej wysokiej wierności', Z),
    field(6, 'Dietetyka', DIET, 'Układasz jadłospisy i gotujesz', 'Sala kształcenia praktycznego: dietetyka', Z),

    chapter(E, 'Edukacja, języki i sport', HALF_A, kicker='03 / 04', sub='4 kierunki'),
    field(7, 'Pedagogika przedszkolna i wczesnoszkolna', PRESCHOOL, 'Uczysz się pracy z najmłodszymi',
          'Pracownia metodyczna', E),
    field(8, 'Pedagogika resocjalizacyjna', REHAB, 'Wspierasz ludzi w zmianie życia', 'Pracownia resocjalizacyjna', E),
    field(9, 'Filologia angielska', LANGUAGE, 'Mówisz, piszesz i myślisz po angielsku', 'Pracownia językowa', E),
    field(10, 'Wychowanie fizyczne', SPORTS_HALL, 'Łączysz sport z pracą z ludźmi', 'Sala gimnastyczna', E),

    chapter(S, 'Społeczeństwo, ekonomia i bezpieczeństwo', HALF_A, kicker='04 / 04', sub='4 kierunki'),
    field(11, 'Bezpieczeństwo wewnętrzne', LECTURE_SEC, 'Uczysz się chronić ludzi i instytucje', 'Sala wykładowa', S),
    field(12, 'Administracja publiczna i komunikowanie społeczne', LECTURE_ADM, 'Urzędy, prawo i komunikacja z ludźmi',
          'Sala wykładowa', S),
    field(13, 'Finanse i rachunkowość', FINANCE, 'Budżety, podatki i analiza finansowa', 'Pracownia komputerowa', S),
    field(14, 'Zarządzanie', TEAM, 'Kierujesz ludźmi i projektami', 'Sala pracy zespołowej', S),

    chapter(L, 'A po zajęciach?', HALF_A, kicker='ŻYCIE STUDENCKIE'),
    split('Biblioteka', LIBRARY, HALF_A, sub='Miejsce do nauki i spotkań', chip=L),
    split('Akademik', DORM, HALF_A, sub='Pokoje dla studentów', chip=L),
    split('Bufet', BUFFET, HALF_A, sub='Przerwa? Bufet ratuje dzień', chip=L),
    split('Siłownia', GYM_B, HALF_A, sub='Okienko? Wpadasz na trening', chip=L),

    dict(type='list', dur=2.5 * BAR_A, bg=ALLEY_END, title='DLACZEGO WARTO',
         items=['Studia stacjonarne bez czesnego', 'Zajęcia w laboratoriach i pracowniach',
                'Akademik, biblioteka i siłownia'], first=0.35, every=0.625 * 2),
    dict(type='cta', dur=2 * BAR_A + 0.6, bg=ALLEY, title='Studiuj praktycznie.', name=NAME,
         label='REKRUTACJA I PEŁNA LISTA KIERUNKÓW', url=URL),
], fade_out=0.9)


BAR_B = 2.0        # 120 BPM
HALF_B = 1.0


def lab(title, shot_, loc, dur=BAR_B, **kw):
    return split(title, shot_, dur, loc=loc, **kw)


PRAKTYKA = dict(bpm=120, scenes=[
    dict(type='text', dur=BAR_B, bg=LECTURE_SEC, lines=[('Myślałeś, że na studiach', 0.62), ('tylko się notuje?', 1.0)],
         dark=0.5, gray=0.85, blur=3.0, step=0.35, hold=True),
    split('Tu uczysz się, *robiąc.*', STAIRS, BAR_B, sub='Małopolska Uczelnia Państwowa w Oświęcimiu', flash=True),
    lab('*Programujesz* robota przemysłowego', ROBOT, 'Laboratorium Robotyzacji Procesów'),
    lab('*Piszesz* program dla sterownika PLC', PLC, 'Laboratorium Robotyzacji Procesów'),
    lab('*Łączysz* mechanikę z elektroniką', MECHATRONICS, 'Laboratorium Mechatroniki'),
    lab('*Spinasz* czujniki i napędy w jeden proces', AUTOMATION, 'Laboratorium Automatyki i Sterowania Procesami'),
    lab('*Projektujesz* i mierzysz własne układy', ELECTRONICS,
        'Laboratorium Elektroniki Cyfrowej i Systemów Wbudowanych'),
    lab('*Uruchamiasz* maszyny elektryczne', MACHINES, 'Laboratorium Elektrotechniki i Maszyn Elektrycznych'),
    lab('*Drukujesz* swój prototyp w 3D', PRINT3D, 'Laboratorium Projektowania i Prototypowania'),
    lab('*Sprawdzasz,* co wytrzyma materiał', MATERIALS, 'Laboratorium Badań Materiałowych i Mechaniki Technicznej'),
    lab('*Konfigurujesz* sieci komputerowe', NETWORK, 'Laboratorium Systemów i Sieci Komputerowych'),
    lab('*Prowadzisz* doświadczenia', CHEMISTRY, 'Laboratorium Chemii i Biochemii'),
    lab('*Gotujesz* i liczysz, co jest na talerzu', DIET, 'Sala kształcenia praktycznego: dietetyka'),
    lab('*Pracujesz* nad projektem w zespole', TEAM, 'Sala pracy zespołowej'),
    lab('*Okienko?* Wpadasz na siłownię', GYM_B, 'Sala fitness i siłownia'),
    lab('*Przerwa?* Bufet ratuje dzień', BUFFET, 'Bufet Student Cooking'),
    dict(type='text', dur=BAR_B, bg=LECTURE_SEC, lines=['Mniej notowania.'], dark=0.55, gray=0.85, blur=5.0),
    dict(type='text', dur=BAR_B, bg=ROBOT, lines=['Więcej *robienia.*'], dark=0.5, blur=5.0, flash=True),
    dict(type='cta', dur=2 * BAR_B + 1.0, bg=LAB_WIDE, title='Studiuj praktycznie.', name=NAME,
         label='REKRUTACJA', url=URL),
], fade_out=0.9)

VIDEOS = {'kierunki': KIERUNKI, 'praktyka': PRAKTYKA}
