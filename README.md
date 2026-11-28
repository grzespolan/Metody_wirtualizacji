# Pilnowanie wygasających certyfikatów TLS

Aplikacja do monitorowania ważności certyfikatów TLS domen internetowych, zarządzania urzędami certyfikacji (wystawcami) oraz audytu historii zmian wprowadzanych przez operatorów.

---

## Architektura projektu

Projekt oparty jest na architekturze trójwarstwowej, uruchamianej w kontenerach Docker za pomocą Docker Compose:

1. **Frontend (Nginx Alpine):**
   * Serwuje aplikację Single Page Application (HTML5, CSS3, czysty JavaScript).
   * Działa jako reverse proxy – przekazuje zapytania ze ścieżki `/api/` bezpośrednio do backendu wewnątrz sieci kontenerów.
   * Wystawiony na hoście na porcie `8080`.

2. **Backend (Python 3.12 / FastAPI):**
   * Zapewnia REST API z walidacją wejścia za pomocą biblioteki Pydantic.
   * Oblicza dynamicznie status ważności certyfikatów oraz rejestruje historię wszystkich operacji (audit log).
   * Posiada endpoint healthcheck sprawdzający połączenie z bazą.
   * Wystawiony na hoście na porcie `8000`.

3. **Baza danych (PostgreSQL 16 Alpine):**
   * Trzy powiązane tabele: `issuers` (wystawcy), `certificates` (certyfikaty) oraz `certificate_history` (historia operacji).
   * Dane są utrwalane na nazwanym wolumenie `db_data`.
   * Schemat i dane początkowe ładują się automatycznie ze skryptu `init.sql`.
   * Brak wystawionego portu na zewnątrz – baza dostępna wyłącznie dla backendu.

4. **Sieć (Docker Network):**
   * Wszystkie serwisy działają we wspólnej, jawnie zdefiniowanej sieci bridge (`app_network`).

---

## Jak uruchomić projekt

Projekt jest przygotowany do uruchomienia bezpośrednio po sklonowaniu repozytorium (z czystego klonu, bez ręcznych kroków).

```bash
docker compose up --build -d
```

Po uruchomieniu serwisy są dostępne pod adresami:
* **Frontend:** [http://localhost:8080](http://localhost:8080)
* **Backend API:** [http://localhost:8000](http://localhost:8000)
* **Dokumentacja Swagger:** [http://localhost:8000/docs](http://localhost:8000/docs)

Zatrzymanie aplikacji:
```bash
docker compose down
```

---

## Jak uruchomić testy

Testy automatyczne napisane są w frameworku `pytest` i testują działające API backendu.

Uruchomienie wszystkich testów jedną komendą:
```bash
pytest -v
```

---

## Lista endpointów API

Wymiana danych odbywa się w formacie JSON (`application/json`). Opcjonalny nagłówek `X-User` pozwala zapisać w historii, kto dokonał zmiany (domyślnie: `admin`).

### 1. Certyfikaty (`/certificates`)
* `GET /certificates` – lista wszystkich certyfikatów z wyliczonym statusem i dniami do wygaśnięcia.
* `GET /certificates/{id}` – szczegóły jednego certyfikatu (kod 404 w przypadku braku).
* `POST /certificates` – dodanie nowego certyfikatu (kod 201 lub kod 400 przy błędzie walidacji).
* `PUT /certificates/{id}` – modyfikacja certyfikatu (zapisuje zmianę w historii, kod 200 lub 404).
* `DELETE /certificates/{id}` – usunięcie certyfikatu (zapisuje fakt usunięcia w historii, kod 200 lub 404).

### 2. Historia zmian – Audit Log (`/history`)
* `GET /history` – pełny rejestr wszystkich operacji (CREATED, UPDATED, DELETED) wraz z autorem, czasem i opisem zmian.
* `GET /certificates/{id}/history` – historia zmian dotycząca wyłącznie wskazanego certyfikatu (kod 404 w przypadku braku rekordu).

### 3. Wystawcy (`/issuers`)
* `GET /issuers` – lista zarejestrowanych urzędów certyfikacji.
* `POST /issuers` – dodanie nowego wystawcy.

### 4. Diagnostyka (`/health`)
* `GET /health` – sprawdzenie stanu aplikacji i łączności z PostgreSQL (zwraca kod 200 lub 503).

---

## Format danych JSON i kody błędów

### Przykładowy payload tworzenia certyfikatu (`POST /certificates`):
```json
{
  "domain": "twojadomena.pl",
  "valid_until": "2027-06-30",
  "issuer_id": 1
}
```

### Przykładowa odpowiedź błędu walidacji (`400 Bad Request`):
```json
{
  "detail": "Błąd walidacji danych wejściowych",
  "errors": [
    {
      "type": "string_too_short",
      "loc": ["body", "domain"],
      "msg": "String should have at least 3 characters"
    }
  ]
}
```

### Przykładowa odpowiedź braku zasobu (`404 Not Found`):
```json
{
  "detail": "Certyfikat o podanym ID nie istnieje"
}
```

---

## Wykorzystanie narzędzi AI

Zgodnie z polityką projektu:
* Narzędzia AI zostały wykorzystane jako wsparcie przy:
  * konfiguracji środowiska venv oraz struktury FastAPI,
  * przygotowaniu bazy pod wygląd strony w CSS oraz skryptu JavaScript (SPA),
  * konfiguracji handlera błędów walidacji Pydantic (zamiana kodu 422 na 400),
  * przygotowaniu zestawu testów automatycznych w pytest.
