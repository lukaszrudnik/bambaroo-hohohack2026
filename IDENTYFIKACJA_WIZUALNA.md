# Wnusio — identyfikacja wizualna

Jedna marka, dwa motywy. Babcia dostaje **wysoki kontrast**. Wszyscy pozostali (opiekunka, konto samodzielne, symulator, bank) dostają motyw **lekki**. Oba motywy używają tych samych nazw zmiennych, tego samego kroju, tych samych ikon i tego samego żółtego.

Projekt ekranów jest w Figmie:

| Strona w Figmie | Co zawiera | Motyw |
|---|---|---|
| Wnusio | widok babci: 4 ekrany na komputer, 3 na telefon, komponenty | wysoki kontrast |
| Opiekunka, symulator, bank | 8 ekranów: wejście na PIN, Do sprawdzenia, Oszustwa, tryb samodzielny (2 stany), symulator, bank, telefon opiekunki | lekki |

---

## 1. Trzy zasady

1. **Ciemny kolor to akcja.** Czarny (u babci) albo atramentowy (w motywie lekkim) przycisk jest na ekranie najwyżej jeden w każdej kolumnie albo karcie.
2. **Żółty to zakreślacz.** Oznacza „tu jesteś” albo „na to popatrz”: otwarta wiadomość, włączony filtr, aktywna zakładka, trwające nagrywanie, ryzykowne słowa w treści. Nigdy nie jest tłem całego ekranu ani kolorem przycisku akcji.
3. **Stan nigdy nie zależy od samego koloru.** Wybrany filtr ma też znaczek ✓, znacznik stanu ma tekst, aktywna zakładka ma podkreślenie.

## 2. Nazwa

- Zapis: **Wnusio**, zawsze wielką literą, bez dopisków.
- Znak to sam napis krojem Atkinson Hyperlegible Next SemiBold w kolorze tekstu. Nie ma osobnej ikony ani logotypu.
- Wnusio mówi o sobie w pierwszej osobie („Znalazłem jedną wiadomość”, „Nie znam tego nadawcy”).

## 3. Kolory

Nazwy zmiennych są takie same w obu motywach. Zmienia się tylko wartość.

| Zmienna | Wysoki kontrast (babcia) | Lekki (pozostali) | Do czego |
|---|---|---|---|
| `bg/surface` | `#FFFFFF` | `#FFFFFF` | tło strony, pól i kart |
| `bg/panel` | `#F2F2F2` | `#F6F6F3` | kolumna czatu u babci; tło cytowanej treści, przełącznika ról i neutralnych znaczników |
| `ink/strong` | `#000000` | `#17171A` | tekst |
| `ink/muted` | `#3D3D3D` | `#52525B` | czas, medium, opisy, podpowiedzi w polach |
| `ink/inverse` | `#FFFFFF` | `#FFFFFF` | tekst na ciemnym przycisku |
| `line/rule` | `#000000`, 2 px | `#85858E`, 1 px | ramki pól i białych przycisków; u babci także linie między kolumnami |
| `line/soft` | `#C4C4C4`, 1 px | `#E8E8E4`, 1 px | linie między wierszami; w motywie lekkim także ramki kart i linie między sekcjami |
| `action/base` | `#000000` | `#17171A` | główny przycisk, aktywna zakładka |
| `mark/selected` | `#FFE45C` | `#FFF0A8` | zakreślacz (zasada 2) |

Kolory stanu występują tylko w motywie lekkim i tylko w małych znacznikach:

| Zmienna | Kolor | Do czego |
|---|---|---|
| `state/ok-ink`, `state/ok-bg` | `#17663F` na `#E4F3EA` | „U babci”, „Zgłoszono do banku” |
| `state/scam-ink`, `state/scam-bg` | `#A4281B` na `#FCE9E6` | „Oszustwo”, „W oszustwach” |

„Do sprawdzenia” nie ma osobnego koloru. Używa zakreślacza `mark/selected` z ciemnym tekstem.

**Sprawdzone kontrasty (WCAG):**

| Para | Wysoki kontrast | Lekki |
|---|---|---|
| tekst na tle | 21 : 1 | 17,9 : 1 |
| tekst pomocniczy na tle | 10,9 : 1 | 7,7 : 1 |
| tekst pomocniczy na `bg/panel` | 9,7 : 1 | 7,1 : 1 |
| tekst na zakreślaczu | 16,5 : 1 | 15,6 : 1 |
| ramka pola na tle | 21 : 1 | 3,7 : 1 |
| znacznik zielony / czerwony | — | 6,1 : 1 / 6,2 : 1 |

## 4. Typografia

Jeden krój w całym produkcie: **Atkinson Hyperlegible Next** (Google Fonts, licencja OFL). Zaprojektowano go dla osób słabowidzących: litery i cyfry łatwo od siebie odróżnić, a zero ma kreskę, więc nie myli się z literą O w numerach kont i kodach.

| Rola | Babcia | Pozostali | Tryb samodzielny |
|---|---|---|---|
| tytuł ekranu lub kolumny | 32 semibold | 26 semibold | — |
| treść czytanej wiadomości | 28 regular | 17 regular | 28 regular |
| nazwa nadawcy, zakładka, przycisk | 20 semibold | 18 i 16 semibold | 20 semibold |
| zwykły tekst | 20 regular | 17 regular | 20 regular |
| czas, medium, opisy | 18 regular | 15 regular | 18 regular |
| znacznik | — | 14 medium | — |

- U babci i w trybie samodzielnym **nic nie jest mniejsze niż 18 px**.
- Interlinia: 120–130% dla tytułów i etykiet, 142–150% dla tekstu do czytania.
- Wagi: regular, medium, semibold. Bez kursywy i bez wersalików.
- Tryb samodzielny używa kolorów motywu lekkiego, ale rozmiarów babci, bo korzysta z niego osoba starsza.

## 5. Kształt

| | Babcia | Pozostali |
|---|---|---|
| wysokość przycisków i pól | 64 px | 44 px (tryb samodzielny: 56 px) |
| zaokrąglenie przycisków i pól | 10 px | 10–12 px |
| zaokrąglenie kart | 14 px | 16–20 px |
| filtry, znaczniki, liczniki | pigułka | pigułka |
| ramki | 2 px, czarne | 1 px, szare |
| podział ekranu | czarne linie 2 px między kolumnami | cienka linia pod górnym paskiem, reszta to odstępy |
| cienie | brak | tylko na rozwiniętej karcie: `0 8px 24px -8px rgba(23,23,26,.07)` |

**Odstępy:** skala 4, 8, 12, 16, 24, 32, 48 px. Elementy jednej grupy dzieli 8–12 px, grupy 24 px, sekcje 32–48 px.

## 6. Ikony

Ikony liniowe na siatce 24 × 24, zaokrąglone końce i narożniki, bez wypełnień. Grubość linii 2 px u babci i 1,75 px w motywie lekkim. Kolor zawsze z `ink/strong`, `ink/muted` albo `ink/inverse`. Ikona stoi obok tekstu, nigdy zamiast niego. Wyjątkiem jest strzałka wysyłania w polu czatu.

Każda ikona to `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">` z poniższą zawartością:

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
| szewron | rozwiń, wróć (obrócony) | `<path d="M9 5l7 7-7 7"/>` |

## 7. Komponenty

| Komponent | Babcia | Pozostali |
|---|---|---|
| **Przycisk główny** | czarne tło, biały tekst | atramentowe tło, biały tekst |
| **Przycisk drugi** | białe tło, czarna ramka 2 px | białe tło, szara ramka 1 px |
| **Przycisk tekstowy** | podkreślony tekst, bez tła | podkreślony tekst, bez tła |
| **Filtr / wybór** | pigułka z ramką; wybrany: żółte tło i ✓ | to samo, ramka 1 px; wybrany: maślane tło, ciemna ramka 1,5 px i ✓ |
| **Wiersz listy** | ikona medium, nadawca, czas, jedna linia podglądu; otwarty: żółte tło na całą szerokość | — |
| **Dymek babci w czacie** | czarne tło, biały tekst, wyrównany do prawej | — |
| **Odpowiedź Wnusia** | zwykły tekst bez dymka | — |
| **Karta w czacie** (wiadomość, szkic) | biała, czarna ramka 2 px | — |
| **Pole czatu** | pole „Napisz…” ze strzałką, pod nim szeroki przycisk „Mów”; w trakcie nagrywania żółty „Zakończ” | — |
| **Zakładki** | na telefonie dwie na dole; aktywna żółta | tekst z licznikiem; aktywna ma ciemne podkreślenie 2 px i maślany licznik |
| **Karta wiadomości do sprawdzenia** | — | biała, szara ramka 1 px; nadawca, treść na `bg/panel`, uzasadnienie, znaczniki sygnałów, akcje |
| **Znacznik** | — | pigułka: neutralny (szary), „Do sprawdzenia” (maślany), „Oszustwo” (czerwony), „U babci” (zielony) |
| **Zakreślenie w treści** | — | ryzykowne słowa mają maślane tło i zaokrąglenie 6 px, jak po zakreślaczu |
| **Górny pasek** | — | napis „Wnusio” po lewej, przełącznik ról po prawej |

## 8. Układ

- **Babcia, komputer:** trzy stałe kolumny: Wiadomości 400 px, Czytanie (reszta), Wnusio 400 px.
- **Babcia, telefon:** te same trzy widoki jako osobne ekrany, z dwiema zakładkami na dole: Wiadomości i Wnusio.
- **Pozostali:** górny pasek i jedna wyśrodkowana kolumna: 840 px w panelu opiekunki, 760 px w trybie samodzielnym, 1200 px w symulatorze i banku.

## 9. Język interfejsu

- Zwracamy się na „ty”, krótkimi zdaniami, bez żargonu: „Powiedz albo napisz, co mam zrobić.”
- **Przycisk nazywa to, co zrobi:** „Wyślij SMS”, „Przekaż babci”, „Zgłoś do banku”, „Nie przenoś”. Nigdy „OK” ani „Tak”.
- **Medium zawsze słowem:** „SMS · dziś, 9:12”, „E-mail · wtorek, 14:20”.
- **Babci nie straszymy.** W jej widoku nie ma słów „oszustwo”, „zagrożenie”, „zablokowano” ani liczników zatrzymanych wiadomości.
- **Opiekunce mówimy konkretnie, dlaczego:** „Wnusio chciał dostarczyć. Zasada N1 wstrzymała: link od nieznanego nadawcy.”
- **Przy ryzyku podajemy jedno działanie, nie ostrzeżenie ogólne:** „Zanim cokolwiek zrobisz, zadzwoń do Agatki na numer, który znasz.”
- **W potwierdzeniach bezpieczna odpowiedź jest przyciskiem głównym** („Nie przenoś”), a ryzykowna drugim („Rozumiem, przenieś”).

## 10. Zmienne do wklejenia

```css
@import url("https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;500;600&display=swap");

:root {
  --font: "Atkinson Hyperlegible Next", system-ui, sans-serif;
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 24px; --space-6: 32px; --space-7: 48px;
}

/* Babcia: wysoki kontrast */
[data-theme="babcia"] {
  --bg-surface: #ffffff;
  --bg-panel: #f2f2f2;
  --ink-strong: #000000;
  --ink-muted: #3d3d3d;
  --ink-inverse: #ffffff;
  --line-rule: #000000;
  --line-soft: #c4c4c4;
  --action-base: #000000;
  --mark-selected: #ffe45c;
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
  --bg-surface: #ffffff;
  --bg-panel: #f6f6f3;
  --ink-strong: #17171a;
  --ink-muted: #52525b;
  --ink-inverse: #ffffff;
  --line-rule: #85858e;
  --line-soft: #e8e8e4;
  --action-base: #17171a;
  --mark-selected: #fff0a8;
  --state-ok-ink: #17663f;
  --state-ok-bg: #e4f3ea;
  --state-scam-ink: #a4281b;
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
