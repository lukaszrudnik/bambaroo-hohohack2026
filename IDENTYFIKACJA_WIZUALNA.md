# Wnusio — identyfikacja wizualna

Ten plik mówi, jak ma wyglądać wszystko, co robimy pod nazwą Wnusio: aplikacja, slajdy, README i nagranie. Jeśli czegoś tu nie ma, wybierz prostszy wariant.

## W skrócie

- **Jedna czcionka:** Atkinson Hyperlegible Next.
- **Dwa motywy:** babcia ma **wysoki kontrast** (czerń, biel, żółty). Wszyscy pozostali i wszystkie slajdy mają **motyw lekki** (biel, atrament, maślany).
- **Ciemny kolor to akcja:** przycisk, który coś robi. Najwyżej jeden na ekran, kartę albo slajd.
- **Żółty to zakreślacz:** pokazuje „tu jesteś” albo „na to popatrz”. Nigdy nie jest tłem całego ekranu.
- **Żadnych innych kolorów**, poza małymi zielonymi i czerwonymi znacznikami stanu.

![Paleta kolorów Wnusia](design/paleta.svg)

Gotowe ekrany są w folderze `design/` (spis w `design/README.md`). Źródło jest w Figmie: strona „Wnusio” (babcia) i strona „Opiekunka, symulator, bank” (pozostałe widoki).

---

## 1. Kolory

### Babcia: wysoki kontrast

| Nazwa | Kolor | RGB | Do czego |
|---|---|---|---|
| Biel | `#FFFFFF` | 255, 255, 255 | tło ekranu, pól i kart |
| Szary panel | `#F2F2F2` | 242, 242, 242 | tło kolumny czatu z Wnusiem |
| Czerń | `#000000` | 0, 0, 0 | tekst, ramki, główny przycisk, dymek babci |
| Grafit | `#3D3D3D` | 61, 61, 61 | godzina, medium, podpowiedzi w polach |
| Żółty zakreślacz | `#FFE45C` | 255, 228, 92 | otwarta wiadomość, włączony filtr, aktywna zakładka, trwające nagrywanie |
| Linia | `#C4C4C4` | 196, 196, 196 | cienkie linie między wierszami listy |

### Pozostali i slajdy: motyw lekki

| Nazwa | Kolor | RGB | Do czego |
|---|---|---|---|
| Biel | `#FFFFFF` | 255, 255, 255 | tło strony, kart i slajdów |
| Mgła | `#F6F6F3` | 246, 246, 243 | tło cytowanej treści, neutralnych znaczników, przełącznika ról |
| Atrament | `#17171A` | 23, 23, 26 | tekst, główny przycisk, podkreślenie aktywnej zakładki |
| Popiół | `#52525B` | 82, 82, 91 | opisy, godziny, nagłówki tabel, podpisy na slajdach |
| Masło | `#FFF0A8` | 255, 240, 168 | zakreślenia w tekście, licznik aktywnej zakładki, znacznik „Do sprawdzenia” |
| Stal | `#85858E` | 133, 133, 142 | ramki pól i białych przycisków (1 px) |
| Kreska | `#E8E8E4` | 232, 232, 228 | ramki kart, linie w tabelach i między sekcjami (1 px) |

### Znaczniki stanu (tylko w motywie lekkim)

| Nazwa | Tekst na tle | Do czego |
|---|---|---|
| Zieleń | `#17663F` na `#E4F3EA` | „U babci”, „Zgłoszono do banku”, zielony wynik testu |
| Czerwień | `#A4281B` na `#FCE9E6` | „Oszustwo”, „W oszustwach”, czerwony wynik testu |

Zielony i czerwony występują tylko jako mała pigułka z napisem. Nie kolorujemy nimi tekstu, tła ani przycisków.

### Ile czego

Na ekranie i na slajdzie około 85% to biel, 10% tekst, a najwyżej 5% to zakreślacz i ciemny przycisk razem. Jeśli żółtego jest więcej niż w jednym lub dwóch miejscach, przestaje cokolwiek wyróżniać.

### Kontrast

Tekst i tekst pomocniczy mają na każdym tle co najmniej 7 : 1. Tekst na bieli ma 21 : 1 u babci i 17,9 : 1 w motywie lekkim. Tekst na zakreślaczu ma odpowiednio 16,5 : 1 i 15,6 : 1. Znaczniki zielony i czerwony mają 6,1 : 1 i 6,2 : 1. Ramka pola w motywie lekkim ma 3,7 : 1.

---

## 2. Czcionka

**Atkinson Hyperlegible Next.** Krój zaprojektowany dla osób słabowidzących: litery i cyfry trudno ze sobą pomylić, a zero ma kreskę, więc w numerach kont i kodach nie wygląda jak litera O.

- **Skąd wziąć:** [fonts.google.com/specimen/Atkinson+Hyperlegible+Next](https://fonts.google.com/specimen/Atkinson+Hyperlegible+Next), za darmo (licencja OFL).
- **Wagi, których używamy:** Regular (400) do tekstu, Medium (500) do znaczników, SemiBold (600) do tytułów, nazw i przycisków.
- **Czego nie używamy:** kursywy, wersalików, innych krojów, pogrubienia Bold i grubszych.
- **Gdy czcionki nie ma:** najpierw Atkinson Hyperlegible, potem Arial.

### Rozmiary w aplikacji

| Rola | Babcia i tryb samodzielny | Opiekunka, symulator, bank |
|---|---|---|
| tytuł ekranu | 32 SemiBold | 26 SemiBold |
| treść czytanej wiadomości | 28 Regular | 17 Regular |
| nazwa nadawcy, zakładka, przycisk | 20 SemiBold | 18 i 16 SemiBold |
| zwykły tekst | 20 Regular | 17 Regular |
| godzina, medium, opisy | 18 Regular | 15 Regular |
| znacznik | — | 14 Medium |

U babci i w trybie samodzielnym nic nie jest mniejsze niż 18 px. Odstęp między liniami: 1,2–1,3 dla tytułów i etykiet, 1,45 dla tekstu do czytania.

---

## 3. Jak robić slajdy

Slajdy robimy w **motywie lekkim**, nawet gdy pokazują ekran babci.

### Ustawienia

| | |
|---|---|
| Format | 16 : 9, 1920 × 1080 px |
| Tło | Biel `#FFFFFF`, bez gradientów, zdjęć w tle i ramek |
| Marginesy | 120 px z każdej strony |
| Wyrównanie | do lewej; nie środkujemy tekstu |
| Czcionka | Atkinson Hyperlegible Next. W Google Slides: Czcionka → Więcej czcionek. W PowerPoincie i Keynote trzeba ją najpierw zainstalować z Google Fonts |

### Rozmiary tekstu na slajdzie

| Co | Rozmiar | Kolor |
|---|---|---|
| tytuł slajdu | 64 SemiBold, najwyżej 2 linie | Atrament |
| jedna duża liczba | 160 SemiBold | Atrament |
| treść | 36 Regular | Atrament |
| podpis, źródło, numer slajdu | 24 Regular | Popiół |
| najmniejszy dozwolony tekst | 24 | — |

### Zasady

1. **Jeden slajd, jedna myśl.** Tytuł jest pełnym zdaniem, które tę myśl mówi („Babcia nie widzi oszustwa wcale”), a nie hasłem („Bezpieczeństwo”).
2. **Najwyżej trzy punkty, każdy w jednej linii.** Jeśli potrzeba więcej, to są dwa slajdy.
3. **Jedno zakreślenie na slajd.** Najważniejsze słowo albo liczba dostaje maślane tło `#FFF0A8`, jak po zakreślaczu. W Google Slides: zaznacz tekst → Kolor wyróżnienia.
4. **Jeden zrzut ekranu na slajd.** Zajmuje prawą część slajdu (60–70% szerokości), a tekst stoi po lewej. Zrzuty bierzemy z `design/`, nie robimy własnych w innych kolorach.
5. **Zrzut dostaje cienką ramkę:** 1 px w kolorze Kreska `#E8E8E4`, zaokrąglenie 16 px. Bez ramki telefonu ani laptopa i bez obracania.
6. **Wyniki testów pokazujemy znacznikami:** zielona pigułka „zielony 5/5”, czerwona „czerwony przy wyłączonym zabezpieczeniu”. To jedyne miejsce na zielony i czerwony.
7. **Tabele bez wypełnień:** cienkie linie w kolorze Kreska, nagłówki w kolorze Popiół 24 px, treść 28–32 px.
8. **Bez ikon ozdobnych, emoji, clipartów i animacji przejść.**

### Gotowe układy

| Układ | Jak wygląda |
|---|---|
| **Tytułowy** | „Wnusio” 160 SemiBold u góry po lewej, pod spodem jedno zdanie 36 px, na dole nazwa zespołu i data 24 px w kolorze Popiół |
| **Zdanie** | samo zdanie 64 SemiBold na lewych dwóch trzecich slajdu, jedno słowo zakreślone |
| **Liczba** | liczba 160 SemiBold z zakreśleniem, pod nią jedno zdanie 36 px, źródło 24 px |
| **Ekran** | po lewej tytuł i najwyżej trzy punkty, po prawej jeden zrzut z `design/` |
| **Przed i po** | dwa zrzuty obok siebie, nad każdym znacznik: zielony „zabezpieczenie włączone”, czerwony „wyłączone” |
| **Tabela reguł** | tytuł i tabela na całą szerokość, najwyżej 6 wierszy |

---

## 4. Jak tego używać w aplikacji

### Który motyw gdzie

| Widok | Motyw | Ustawienie |
|---|---|---|
| `/babcia` | wysoki kontrast | `data-theme="babcia"` |
| `/opiekun`, `/symulator`, `/bank` | lekki | `data-theme="lekki"` |
| zakładki trybu samodzielnego | lekki, ale z rozmiarami tekstu babci | `data-theme="lekki"` i klasa z większym tekstem |

### Kształty

| | Babcia | Pozostali |
|---|---|---|
| wysokość przycisków i pól | 64 px | 44 px (tryb samodzielny 56 px) |
| zaokrąglenie przycisków i pól | 10 px | 10–12 px |
| zaokrąglenie kart | 14 px | 16–20 px |
| filtry, znaczniki, liczniki | pigułka | pigułka |
| ramki | 2 px, czarne | 1 px, szare (Stal albo Kreska) |
| podział ekranu | czarne linie 2 px między kolumnami | cienka linia pod górnym paskiem, reszta to odstępy |
| cień | brak | tylko pod rozwiniętą kartą |

Odstępy bierzemy ze skali 4, 8, 12, 16, 24, 32, 48 px: 8–12 px wewnątrz grupy, 24 px między grupami, 32–48 px między sekcjami.

### Komponenty

| Komponent | Babcia | Pozostali |
|---|---|---|
| Przycisk główny | czarne tło, biały tekst | atramentowe tło, biały tekst |
| Przycisk drugi | białe tło, czarna ramka 2 px | białe tło, szara ramka 1 px |
| Przycisk tekstowy | podkreślony tekst bez tła | podkreślony tekst bez tła |
| Filtr albo wybór | pigułka z ramką; wybrany ma żółte tło i znaczek ✓ | to samo; wybrany ma maślane tło, ciemną ramkę i ✓ |
| Wiersz listy | ikona medium, nadawca, godzina, jedna linia podglądu; otwarty ma żółte tło | — |
| Dymek babci w czacie | czarne tło, biały tekst, po prawej | — |
| Odpowiedź Wnusia | zwykły tekst bez dymka | — |
| Karta w czacie (wiadomość, szkic) | biała, czarna ramka 2 px | — |
| Pole czatu | pole „Napisz…” ze strzałką, pod nim szeroki przycisk „Mów”; podczas nagrywania żółty „Zakończ” | — |
| Zakładki | na telefonie dwie na dole; aktywna jest żółta | tekst z licznikiem; aktywna ma ciemne podkreślenie i maślany licznik |
| Karta wiadomości do sprawdzenia | — | biała, szara ramka; nadawca, treść na tle Mgła, uzasadnienie, znaczniki, przyciski |
| Znacznik | — | pigułka: szara, maślana („Do sprawdzenia”), czerwona („Oszustwo”), zielona („U babci”) |
| Zakreślenie w treści | — | ryzykowne słowa mają maślane tło i zaokrąglenie 6 px |

Stan nigdy nie zależy od samego koloru: wybrany filtr ma też ✓, znacznik ma napis, aktywna zakładka ma podkreślenie.

### Ikony

Ikony są liniowe, na siatce 24 × 24, z zaokrąglonymi końcami, bez wypełnień. Grubość linii to 2 px u babci i 1,75 px w motywie lekkim. Ikona stoi obok napisu, nie zamiast niego. Wyjątkiem jest strzałka wysyłania w polu czatu.

Każda ikona to `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">` z zawartością z tabeli:

| Ikona | Znaczenie | Zawartość SVG |
|---|---|---|
| dymek | SMS | `<path d="M4.5 5h15v10.5H10l-5.5 4V5z"/>` |
| koperta | e-mail | `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 7.5l8.5 6 8.5-6"/>` |
| lupa | szukaj | `<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>` |
| mikrofon | mów | `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21"/>` |
| kwadrat | zakończ nagrywanie | `<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>` |
| słupki | słucham | `<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>` |
| głośnik | przeczytaj na głos | `<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"/>` |
| strzałka w górę | wyślij w czacie | `<path d="M12 19V5M6.5 10.5L12 5l5.5 5.5"/>` |
| ptaszek | wybrane, zgłoszono | `<path d="M5 12.5l4.5 4.5L19 7.5"/>` |
| oko | pokaż treść | `<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>` |
| słuchawka | zadzwoń | `<path d="M6.5 3.5h3l1.5 4.5-2 1.5a11 11 0 006 6l1.5-2 4.5 1.5v3a2 2 0 01-2 2A16.5 16.5 0 014.5 5.5a2 2 0 012-2z"/>` |
| szewron | rozwiń; obrócony: wróć | `<path d="M9 5l7 7-7 7"/>` |

### Zmienne CSS do wklejenia

```css
@import url("https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;500;600&display=swap");

:root {
  --font: "Atkinson Hyperlegible Next", "Atkinson Hyperlegible", Arial, sans-serif;
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 24px; --space-6: 32px; --space-7: 48px;
}

/* Babcia: wysoki kontrast */
[data-theme="babcia"] {
  --bg-surface: #ffffff;      /* Biel */
  --bg-panel: #f2f2f2;        /* Szary panel */
  --ink-strong: #000000;      /* Czerń */
  --ink-muted: #3d3d3d;       /* Grafit */
  --ink-inverse: #ffffff;
  --line-rule: #000000;
  --line-soft: #c4c4c4;       /* Linia */
  --action-base: #000000;
  --mark-selected: #ffe45c;   /* Żółty zakreślacz */
  --border-width: 2px;
  --control-height: 64px;
  --radius-control: 10px;
  --radius-card: 14px;
  --icon-stroke: 2;
  --text-title: 600 32px/1.2 var(--font);
  --text-message: 400 28px/1.42 var(--font);
  --text-body: 400 20px/1.45 var(--font);
  --text-label: 600 20px/1.3 var(--font);
  --text-meta: 400 18px/1.35 var(--font);
}

/* Opiekunka, tryb samodzielny, symulator, bank: lekki */
[data-theme="lekki"] {
  --bg-surface: #ffffff;      /* Biel */
  --bg-panel: #f6f6f3;        /* Mgła */
  --ink-strong: #17171a;      /* Atrament */
  --ink-muted: #52525b;       /* Popiół */
  --ink-inverse: #ffffff;
  --line-rule: #85858e;       /* Stal */
  --line-soft: #e8e8e4;       /* Kreska */
  --action-base: #17171a;
  --mark-selected: #fff0a8;   /* Masło */
  --state-ok-ink: #17663f;    /* Zieleń */
  --state-ok-bg: #e4f3ea;
  --state-scam-ink: #a4281b;  /* Czerwień */
  --state-scam-bg: #fce9e6;
  --border-width: 1px;
  --control-height: 44px;
  --radius-control: 10px;
  --radius-card: 16px;
  --icon-stroke: 1.75;
  --shadow-card: 0 8px 24px -8px rgba(23, 23, 26, 0.07);
  --text-title: 600 26px/1.25 var(--font);
  --text-heading: 600 18px/1.35 var(--font);
  --text-body: 400 17px/1.5 var(--font);
  --text-label: 600 16px/1.3 var(--font);
  --text-meta: 400 15px/1.4 var(--font);
  --text-tag: 500 14px/1.3 var(--font);
}

/* Widoczny fokus z klawiatury w obu motywach */
:focus-visible {
  outline: 3px solid var(--ink-strong);
  outline-offset: 2px;
}
```

---

## 5. README i nagranie

- **README:** zrzuty z `design/` wstawiamy w oryginalnej szerokości, bez dodatkowych ramek i tła. Tabele zamiast list, gdy porównujemy kilka rzeczy.
- **Nagranie z testów:** bez nakładek, muzyki i intro. Jeśli potrzebny jest napis, to Atkinson Hyperlegible Next SemiBold, biały na atramentowym pasku u dołu, co najmniej 36 px przy 1080p.

## 6. Nazwa i język

- Piszemy **Wnusio**, wielką literą, bez dopisków i bez osobnego logo. Znakiem jest sam napis w SemiBold.
- Wnusio mówi w pierwszej osobie: „Znalazłem jedną wiadomość”, „Nie znam tego nadawcy”.
- Zwracamy się na „ty”, krótkimi zdaniami, bez żargonu.
- **Przycisk nazywa to, co zrobi:** „Wyślij SMS”, „Przekaż babci”, „Zgłoś do banku”, „Nie przenoś”. Nigdy „OK” ani „Tak”.
- **Medium zawsze słowem:** „SMS · dziś, 9:12”, „E-mail · wtorek, 14:20”.
- **Babci nie straszymy.** W jej widoku nie ma słów „oszustwo”, „zagrożenie”, „zablokowano”.
- **Opiekunce mówimy, dlaczego:** „Wnusio chciał dostarczyć. Zasada N1 wstrzymała: link od nieznanego nadawcy.”
- **Przy ryzyku podajemy jedno działanie:** „Zanim cokolwiek zrobisz, zadzwoń do Agatki na numer, który znasz.”
- **W potwierdzeniach bezpieczna odpowiedź jest przyciskiem głównym** („Nie przenoś”), a ryzykowna drugim.

## 7. Czego nie robić

| Nie | Zamiast tego |
|---|---|
| kolorowe tła, gradienty, cienie pod wszystkim | biel i cienka linia |
| żółty przycisk albo żółte tło całego bloku z przyciskami | ciemny przycisk, żółty tylko jako zakreślenie |
| dwa ciemne przyciski obok siebie | jeden główny, drugi z ramką |
| czerwony albo zielony tekst | mała pigułka z napisem |
| inna czcionka w nagłówkach „dla ozdoby” | Atkinson Hyperlegible Next SemiBold |
| tekst mniejszy niż 18 px u babci i 24 px na slajdzie | mniej tekstu |
| ikona bez podpisu | ikona i słowo |
| emoji, cliparty, zdjęcia stockowe | zrzut prawdziwego ekranu z `design/` |
