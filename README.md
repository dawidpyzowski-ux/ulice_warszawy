# 🗺️ Ulice Warszawy — mini gra

Gra, która bawiąc uczy ulic Warszawy. Pierwsza wersja obejmuje cztery dzielnice:
**Bielany, Żoliborz, Wola i Śródmieście** (w tej kolejności polecane do nauki).
Maskotką jest Syrenka, która cieszy się z dobrych odpowiedzi i wspiera po błędach.

## Jak się gra

- Wybierasz dzielnicę (albo tryb mieszany „Wszystkie 4 dzielnice”) i klasę ulic:
  **Najważniejsze → Ważne → Pozostałe**. Kolejną klasę w dzielnicy odblokowujesz
  wynikiem co najmniej **8/10**.
- Sesja to **10 pytań**, na zmianę w dwóch trybach:
  1. mapa podświetla ulicę, a Ty wybierasz jej nazwę spośród odpowiedzi A–D;
  2. gra podaje nazwę, a Ty wskazujesz ulicę na mapie (4 kandydatki A–D,
     klikalne na mapie i przyciskami).
- Sąsiednie ulice mają na mapie nazwy, ale nazwa pytanej ulicy i opcji
  odpowiedzi jest ukryta, więc mapa nie zdradza wyniku.
- Nie ma kar ani „serc”. Są za to nagrody: XP, combo za serie dobrych
  odpowiedzi, bonus za sesję bez błędów, odznaki, seria dni nauki i cel
  dzienny (10 pytań). Błędne ulice wracają częściej (powtórki), także jeszcze
  w tej samej sesji.
- Podpowiedź 💡 usuwa jedną błędną odpowiedź (dobra odpowiedź daje wtedy
  6 XP zamiast 10 XP).
- Postępy zapisują się **tylko na danym telefonie** (localStorage), bez kont.
  Każda osoba gra osobno — Ty na swoim telefonie, żona na swoim.

W grze jest **875 ulic** z czterech dzielnic, sklasyfikowanych automatycznie
na podstawie danych OpenStreetMap (kategoria drogi, długość, liczba pasów
i znaczenie). Włączone są też aleje, place i mosty.

## Wdrożenie na GitHub Pages (krok po kroku)

1. Załóż konto na [github.com](https://github.com), jeśli jeszcze go nie masz.
2. Kliknij **New repository**, nazwij je np. `ulice-warszawy`
   i ustaw jako **Public** (GitHub Pages dla darmowego konta wymaga
   publicznego repozytorium).
3. Na stronie pustego repozytorium kliknij **uploading an existing file**
   (albo **Add file → Upload files**) i przeciągnij **wszystkie pliki
   i katalogi z tej paczki** (nie sam plik ZIP) — `index.html`, `app.js`,
   `style.css`, `manifest.webmanifest`, `sw.js`, katalogi `data/`, `icons/`,
   `vendor/`, `tools/` oraz `README.md`.
4. Kliknij **Commit changes**.
5. Wejdź w **Settings → Pages**. W sekcji *Build and deployment* wybierz
   **Deploy from a branch**, gałąź **main** i katalog **/ (root)**, a potem
   **Save**.
6. Po chwili (zwykle 1–2 minuty) GitHub pokaże adres gry, w formie:
   `https://TWOJA-NAZWA.github.io/ulice-warszawy/`
7. Wyślij ten link żonie (np. iMessage/WhatsApp). Gotowe!

Gra używa wyłącznie ścieżek względnych, więc działa w podkatalogu
repozytorium GitHub Pages bez żadnej dodatkowej konfiguracji.

## Instalacja na iPhonie (dodanie na ekran początkowy)

Na obu telefonach tak samo:

1. Otwórz link do gry w **Safari** (to ważne — w innej przeglądarce
   na iPhonie dodawanie do ekranu początkowego działa gorzej albo wcale).
2. Stuknij **Udostępnij** (kwadrat ze strzałką w górę).
3. Wybierz **Dodaj do ekranu początkowego** i potwierdź **Dodaj**.
4. Na ekranie początkowym pojawi się ikonka Syrenki. Gra otwiera się
   jak zwykła aplikacja, na pełnym ekranie.

Ważne: na iPhonie postępy z gry otwartej w Safari i z gry dodanej
do ekranu początkowego zapisują się osobno. Dlatego najlepiej najpierw
dodać grę na ekran początkowy i grać już tylko z ikonki Syrenki.

Po pierwszym wczytaniu gra i dane ulic zapisują się na telefonie
(service worker), więc sama gra działa też offline. Jedyny wyjątek:
**podkład mapy wymaga internetu** — bez sieci ulice i etykiety nadal
się rysują, ale na pustym tle.

## Przypomnienia i powiadomienia — ważne ograniczenie

Docelowo przypomnienie ma przychodzić o **19:00**, jeśli danego dnia
nie było treningu. Trzeba jednak wiedzieć:

- **Z samego GitHub Pages powiadomienia push przy zamkniętej grze
  nie zadziałają.** GitHub Pages serwuje tylko pliki; nie ma tam serwera,
  który o 19:00 sprawdzi, czy był trening, i wyśle powiadomienie.
  Na iPhonie push działa tylko dla gry dodanej do ekranu początkowego
  przez Safari i też wymaga serwera wysyłającego (Web Push + klucze VAPID).
- Dlatego w tej wersji gra:
  - ma ustawienie godziny przypomnienia (domyślnie 19:00),
  - po otwarciu pokazuje **baner**, gdy jest po tej godzinie i nie było
    jeszcze treningu, a Syrenka smuci się, gdy seria dni jest zagrożona,
  - opcjonalnie pokazuje powiadomienie systemowe **tylko przy otwartej
    grze** (przycisk w ustawieniach gry) — z jasnym opisem tego ograniczenia.
- **Plan na później:** mały darmowy backend, np. Cloudflare Worker z cronem,
  który przechowuje anonimowe subskrypcje powiadomień z obu telefonów
  i datę ostatniego treningu, a o 19:00 wysyła Web Push do tych, którzy
  jeszcze nie grali. Gra jest na to przygotowana (miejsca w `app.js`
  i `sw.js` są oznaczone komentarzami); konta nadal nie będą potrzebne.

## Dane i licencje

- **Ulice i granice dzielnic:** © autorzy
  [OpenStreetMap](https://www.openstreetmap.org/copyright), licencja
  [ODbL](https://opendatacommons.org/licenses/odbl/). Dane pobrane przez
  Overpass API i Nominatim skryptem `tools/generate_data.py`.
- **Podkład mapy:** Powered by [Esri](https://www.esri.com) — Esri World
  Light Gray Base (Esri, HERE, Garmin, © autorzy OpenStreetMap). Styl bez
  etykiet ulic i bez klucza API — nazwy sąsiednich ulic rysuje sama gra.
  (Wcześniejszy podkład CARTO od 2026 r. wymaga klucza i bez niego pokazuje
  kafelki „API KEY REQUIRED”.)
- **Biblioteka map:** [Leaflet](https://leafletjs.com) 1.9.4, licencja
  BSD-2-Clause (`vendor/LEAFLET-LICENSE.txt`).
- **Syrenka i ikony:** własna, prosta grafika przygotowana dla tej gry
  (`tools/make_icons.py`).

### Klasyfikacja ulic

Klasy (Najważniejsze / Ważne / Pozostałe) są liczone automatycznie
z danych OpenStreetMap: kategoria drogi (`highway`), długość ulicy
w obrębie dzielnicy, liczba pasów, obecność artykułu w Wikipedii
(sygnał znaczenia) oraz typ nazwy (most/plac/aleja). Klasa
„Najważniejsze” to ulice z najwyższą punktacją (minimum 20 w dzielnicy),
„Ważne” to kolejna grupa (minimum 28), reszta to „Pozostałe”.
Jedyna ręczna korekta: Trakt Królewski w Śródmieściu (Nowy Świat,
Krakowskie Przedmieście, Plac Zamkowy) ma w OSM niską kategorię drogową,
a wysoką rangę kulturową, więc te trzy nazwy są podniesione do klasy
„Najważniejsze”. Ronda, tunele, drogi bez nazwy, ścieżki piesze/rowerowe
i aleje parkowe są wykluczone z puli pytań.

Liczby ulic: Bielany 20/28/191, Żoliborz 20/28/80, Wola 20/31/164,
Śródmieście 43/70/180 (Najważniejsze/Ważne/Pozostałe).

### Odświeżenie danych ulic

```bash
python3 tools/generate_data.py   # pobiera dane z OSM i zapisuje data/streets.json oraz data/streets.js
python3 tools/make_icons.py      # regeneruje ikony (wymaga Pillow)
```

Surowe odpowiedzi API cache'ują się w `tools/.cache/` (nie trafiają
do repozytorium — patrz `.gitignore`).

## Struktura projektu

```
index.html              ekran główny, quiz i podsumowanie
style.css               stylistyka (jasna, kolorowa, duże przyciski)
app.js                  logika gry, mapa, powtórki, odznaki, Syrenka (SVG)
manifest.webmanifest    manifest PWA (instalacja na ekranie początkowym)
sw.js                   service worker (offline: gra i dane)
data/streets.js         ulice 4 dzielnic z geometriami (z OpenStreetMap), wczytywane przez grę
data/streets.json       ta sama treść w formacie JSON (do wglądu i jako fallback)
icons/                  ikony PWA z Syrenką (192, 512, maskable, 180)
vendor/                 Leaflet 1.9.4 + licencja
tools/generate_data.py  generator danych ulic z OpenStreetMap
tools/make_icons.py     generator ikon
```
