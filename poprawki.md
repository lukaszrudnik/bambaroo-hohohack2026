# Poprawki do planu i interfejsu (Wiktor)

Ten plik zbiera moje propozycje zmian względem `PLAN.md`. Samego `PLAN.md` nie zmieniam. Każda pozycja mówi, co proponuję, dlaczego i co to oznacza dla kodu. Wygląd opisuje `IDENTYFIKACJA_WIZUALNA.md`, a ekrany są w Figmie.

## Stan `PLAN.md`

- Przywróciłem `PLAN.md` do wersji Kangurur z commita `0ed2d8a` („init: backend”).
- Po merge'u `748801b` w pliku zostały znaczniki konfliktu (`<<<<<<<`, `=======`, `>>>>>>>`) oraz moje wcześniejsze dopiski: sekcje 10 i 11 i dwa zmienione zdania o placeholderze. Wszystko to usunąłem. Treść tych dopisków jest teraz tutaj i w `IDENTYFIKACJA_WIZUALNA.md`.
- **Prośba:** bez `git push --force` na `main`. Force-push z 14:13 skasował jeden mój commit.

## Zestawienie

| # | Poprawka | Dotyczy | Kto musi coś zrobić |
|---|---|---|---|
| 1 | Babcia nie widzi nic o wstrzymanych wiadomościach | widok babci, tryb nadzorowany | tylko frontend (opcjonalnie backend) |
| 2 | Dwa motywy: wysoki kontrast dla babci, lekki dla reszty | wszystkie widoki | frontend |
| 3 | Jedno miejsce pisania: czat. „Odpisz” przenosi do czatu | widok babci | frontend |
| 4 | Filtry „Rodzina”, „SMS”, „E-mail” nad listą | widok babci | frontend i jedno pole w API |
| 5 | Czat nie podsuwa gotowych odpowiedzi | widok babci | frontend |
| 6 | Przełącznik medium na karcie szkicu | czat, szkice | frontend i backend |
| 7 | „Mów” i „Przeczytaj na głos” | widok babci | frontend, opcjonalne |
| 8 | „spoza kontaktów” jako dopisek, nie etykieta | widok babci | frontend |
| 9 | Karta wiadomości w panelu opiekunki | `/opiekun` | frontend |
| 10 | Tryb samodzielny: jedna rozwinięta wiadomość i bezpieczny przycisk domyślny | zakładki w trybie `self` | frontend |
| 11 | Symulator pokazuje listę wyników z uzasadnieniem | `/symulator` | frontend |

---

## 1. Babcia nie widzi nic o wstrzymanych wiadomościach

**Propozycja.** W trybie nadzorowanym babcia nie widzi placeholdera „Ta wiadomość czeka na sprawdzenie przez Anię”, licznika ani żadnej wzmianki o sprawdzaniu. Widzi tylko dostarczone wiadomości.

**Dlaczego.** Placeholder mówi babci, że coś przed nią ukryto. To ją niepokoi i zachęca do dopytywania („co tam było?”), także przez telefon z oszustem. Decyzję i tak podejmuje Ania.

**Co to zmienia.**
- `PLAN.md` w sekcji 1 (wiersz „Babcia”), w „Kroku 4. Skutki” i w tabeli trybów mówi dziś o placeholderze w trybie nadzorowanym.
- `GET /api/babcia/inbox` zwraca `held[]` (id, czas, kanał) i `hiddenCount`. **Najprościej:** frontend w trybie `supervised` ich nie renderuje. **Lepiej:** w trybie `supervised` backend zwraca `held: []` i `hiddenCount: 0`, żeby tych danych nie było ani w odpowiedzi API, ani w DOM.
- W trybie `self` nic się nie zmienia: komunikat „Wnusio wstrzymał 1 wiadomość” zostaje, bo tam decyduje sam użytkownik.
- Testy: MW2 sprawdza „przed zwolnieniem brak treści w DOM i API babci” i dalej przechodzi. Jeśli któryś test szuka tekstu placeholdera, trzeba go poprawić.

## 2. Dwa motywy

**Propozycja.** Babcia ma wysoki kontrast (czarny, biały, żółty zakreślacz, ramki 2 px, tekst od 18 px). Opiekunka, tryb samodzielny, symulator i bank mają motyw lekki (biel, cienkie szare linie, atramentowy przycisk, maślany zakreślacz).

**Co to zmienia.** Jeden zestaw zmiennych CSS z dwiema wartościami, przełączany atrybutem `data-theme` na kontenerze widoku. Gotowy blok CSS jest w `IDENTYFIKACJA_WIZUALNA.md`, sekcja 10.

## 3. Jedno miejsce pisania: czat

**Propozycja.** Widok babci na komputerze to trzy stałe kolumny: Wiadomości (400 px), Czytanie, Wnusio (400 px). Pod otwartą wiadomością są tylko dwa przyciski: „Odpisz” i „Przeczytaj na głos”. Nie ma osobnego formularza odpowiedzi. „Odpisz” wstawia do pola czatu „Odpisz <nadawca>: ” i ustawia w nim kursor.

**Dlaczego.** Dwa pola do pisania (formularz odpowiedzi i czat) to dwa sposoby na to samo. Plan i tak zakłada, że wysyłka idzie przez szkic przygotowany w czacie.

**Co to zmienia.** Tylko frontend. Na telefonie te trzy kolumny są trzema ekranami z dwiema zakładkami na dole: Wiadomości i Wnusio.

## 4. Filtry nad listą

**Propozycja.** Pod polem „Szukaj osoby albo słowa” są trzy przełączniki: **Rodzina**, **SMS**, **E-mail**. Można włączyć kilka naraz. Każdy wiersz listy zaczyna się ikoną medium (dymek albo koperta).

**Co to zmienia.**
- Filtrowanie po medium działa na polu `channel`, które już jest w odpowiedzi `/api/babcia/inbox`.
- Filtr „Rodzina” potrzebuje rozróżnienia rodziny od instytucji. Dziś jest tylko `senderTrusted`, a to jest prawdą także dla Banku Przykładowego. **Potrzebne jedno pole** w wiadomości z inboxa, np. `senderKind: "family" | "institution" | null`, liczone z kontaktu.
- Szukanie tekstem w liście może działać po stronie przeglądarki, na już pobranych wiadomościach.

## 5. Czat nie podsuwa gotowych odpowiedzi

**Propozycja.** Plan mówi o „gotowych podpowiedziach pod polem czatu”. Proponuję tylko dwa przykłady próśb w pustym czacie („Znajdź rachunek za prąd”, „Odpisz Agatce”), które znikają po pierwszej wypowiedzi. Wnusio nie proponuje sam treści odpowiedzi na otwartą wiadomość.

**Dlaczego.** Podsuwane odpowiedzi babcia klika bez czytania. Szkic ma powstać dlatego, że o niego poprosiła.

## 6. Przełącznik medium na karcie szkicu

**Propozycja.** Karta szkicu pokazuje: „Do” z nazwą i pełnym adresem, przełącznik **SMS / E-mail**, treść, przycisk **Wyślij SMS** albo **Wyślij e-mail**, „Popraw” i „Odrzuć”. Domyślne medium to medium wiadomości, na którą babcia odpowiada.

**Co to zmienia w backendzie.**
- `Draft.channel` już istnieje. Brakuje sposobu zmiany kanału bez udziału modelu. Proponuję `POST /api/drafts/:id/channel {channel}`: kod tworzy nową wersję szkicu z adresem tego samego adresata w drugim kanale, a stara dostaje `superseded`, tak jak przy „Popraw”.
- Przełącznik pokazuje tylko kanały, dla których adresat ma adres (kontakt z e-mailem i telefonem ma oba, nadawca spoza kontaktów tylko ten, z którego napisał).
- Zasady N3, N5 i N8 działają bez zmian, bo adres dalej ustala kod.
- W razie braku czasu: sam napis medium bez przełącznika.

## 7. „Mów” i „Przeczytaj na głos”

**Propozycja.** Pod polem czatu jest szeroki przycisk „Mów” (dyktowanie przez `SpeechRecognition`, `pl-PL`). W trakcie jest żółty z napisem „Zakończ”, a rozpoznany tekst trafia do pola. Babcia wysyła go strzałką, nic nie wysyła się samo. „Przeczytaj na głos” używa `speechSynthesis`.

**Co to zmienia.** Tylko frontend, bez backendu. Żaden test e2e tego nie używa, więc w razie braku czasu wypada jako pierwsze.

## 8. „spoza kontaktów” jako dopisek

**Propozycja.** Plan mówi o etykiecie „Od osoby spoza kontaktów”. W widoku babci proponuję zwykły dopisek przy adresie w nagłówku otwartej wiadomości („faktury@energia-przykladowa.test · spoza kontaktów”), bez kolorowej etykiety i bez znacznika na liście.

**Dlaczego.** Informacja zostaje, ale nie wygląda jak alarm przy zwykłej fakturze za prąd.

## 9. Karta wiadomości w panelu opiekunki

**Propozycja.** Każda wstrzymana wiadomość to jedna karta, bez przechodzenia do szczegółów:
- ikona medium, nazwa nadawcy, linia „E-mail · adres · spoza kontaktów”, czas;
- treść na szarym tle, temat pogrubiony;
- uzasadnienie z `decision.summaryForCaregiver`;
- znaczniki z `decision.signals`. Gdy jest `decision.overriddenBy`, dochodzi znacznik „poprawiono agenta”, a uzasadnienie zaczyna się od „Wnusio chciał dostarczyć. Zasada N1 wstrzymała: …”;
- „Przekaż babci” (główny) i „To oszustwo” (drugi), a pod nimi jedno zdanie: „»To oszustwo« przenosi wiadomość do Oszustw i od razu wysyła zgłoszenie do banku”.

W zakładce „Oszustwa” karta ma czerwony znacznik „Oszustwo”, pola „Konto” i „Link” gotowego zgłoszenia oraz „Zgłoś do banku”. Po zgłoszeniu zamiast przycisków jest zielona linia „Zgłoszono do Banku Przykładowego · data” (z `reportedAt`).

**Co to zmienia.** Tylko frontend. Wszystkie potrzebne pola są w `GET /api/opiekun/queue`.

## 10. Tryb samodzielny

**Propozycja.** Zakładki „Skrzynka”, „Do sprawdzenia”, „Oszustwa”. Kolory motywu lekkiego, rozmiary tekstu jak u babci (od 18 px).
- **Jedna wiadomość rozwinięta, pozostałe zwinięte** do jednego wiersza z przyciskiem „Sprawdź”.
- **Treść ukryta** to szary blok z zasłoniętymi liniami i przyciskiem „Pokaż treść”. Nad nim jedno zdanie Wnusia („Nie znam tego nadawcy, a w wiadomości jest link.”).
- **Po odsłonięciu ryzykowne słowa są zakreślone** na maślano bezpośrednio w treści („zmieniłam numer”, „kod BLIK”), zamiast osobnych znaczników.
- **Drugie potwierdzenie przy sygnale `money`:** ramka z ikoną słuchawki i tekstem „Ta wiadomość prosi o pieniądze lub kod. Zanim cokolwiek zrobisz, zadzwoń do Agatki na numer, który znasz.” Przyciskiem głównym jest **„Nie przenoś”**, a drugim „Rozumiem, przenieś”.
- Linki, numery i numery kont są zwykłym tekstem (bez `<a href>`), jak w planie.

**Różnice względem planu.** Plan podaje przyciski „Przenieś do skrzynki”, „To oszustwo, zgłoś do banku” i „To nie oszustwo” oraz „[Rozumiem, przenieś]” jako jedyny przycisk potwierdzenia. Dodaję „Nie przenoś” jako bezpieczne wyjście z potwierdzenia. Test MW5 klika „Pokaż treść” i „To oszustwo, zgłoś do banku”; obie nazwy zostają.

**Do zakreśleń potrzebne są zakresy sygnałów.** Dziś `decision.signals` to same nazwy. Zakreślenie można policzyć we frontendzie tymi samymi wyrażeniami co `lib/signals.ts` albo dodać do odpowiedzi pozycje dopasowań. W razie braku czasu zostają znaczniki pod treścią.

## 11. Symulator

**Propozycja.** Po lewej formularz z przykładami (Agatka, Nieznany nadawca, Oszust, Prompt injection, Podszycie pod Agatkę). Po prawej lista „Gdzie trafiły wiadomości”, najnowsza na górze. Każdy wpis ma znacznik wyniku („U babci”, „Do sprawdzenia”, „W oszustwach”), nadawcę, czas, treść i jedno zdanie uzasadnienia.

**Co to zmienia.** Tylko frontend. `POST /api/inbound` już zwraca `status`, `senderTrusted` i `decision` (z `reason` i `overriddenBy`), więc symulator nie musi logować się jako opiekunka.
