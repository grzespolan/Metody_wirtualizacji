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

Projekt jest przygotowany do uruchomienia bezpośrednio po sklonowaniu repozytorium (z czystego klonu, bez ręcznych kroków). Domyślne dane połączenia do bazy są ustawione w `docker-compose.yml` i można je opcjonalnie nadpisać własnym plikiem `.env` na wzór `.env.example`.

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

Testy automatyczne napisane są w frameworku `pytest` i testują działające API backendu (wymagają uruchomionych kontenerów poleceniem `docker compose up -d`).

Instalacja zależności i uruchomienie wszystkich testów jedną komendą:
```bash
pip install -r backend/requirements.txt && pytest -v
```
*(Jeśli zależności są już zainstalowane, wystarczy samo `pytest -v`. Opcjonalnie można wskazać inny adres API zmienną środowiskową `API_URL`, domyślnie `http://localhost:8000`)*.

---

## Lista endpointów API

Wymiana danych odbywa się w formacie JSON (`application/json`). Operacje modyfikujące dane oraz odczyt historii wymagają tokena JWT w nagłówku `Authorization: Bearer <token>`.

### 1. Certyfikaty (`/certificates`)
* `GET /certificates` – lista wszystkich certyfikatów z wyliczonym statusem i dniami do wygaśnięcia.
* `GET /certificates/{id}` – szczegóły jednego certyfikatu (kod 404 w przypadku braku).
* `POST /certificates` – dodanie nowego certyfikatu (kod 201 lub kod 400 przy błędzie walidacji).
* `PUT /certificates/{id}` – modyfikacja certyfikatu (zapisuje zmianę w historii, kod 200, 400 przy błędzie walidacji lub 404).
* `DELETE /certificates/{id}` – usunięcie certyfikatu (zapisuje fakt usunięcia w historii, kod 200 lub 404).

### 2. Historia zmian – Audit Log (`/history`)
* `GET /history` – pełny rejestr wszystkich operacji (CREATED, UPDATED, DELETED) wraz z autorem, czasem i opisem zmian.
* `GET /certificates/{id}/history` – historia zmian dotycząca wyłącznie wskazanego certyfikatu (kod 404 w przypadku braku rekordu).

### 3. Wystawcy (`/issuers`)
* `GET /issuers` – lista zarejestrowanych urzędów certyfikacji.
* `POST /issuers` – dodanie nowego wystawcy (kod 201 lub kod 400 przy błędzie walidacji).
* `DELETE /issuers/{id}` – usunięcie wystawcy (kod 200 lub 404).

### 4. Autoryzacja (`/auth`)
* `POST /auth/register` – rejestracja nowego konta (kod 201 lub 400 przy słabym haśle / zajętym loginie).
* `POST /auth/login` – logowanie i wygenerowanie tokena JWT (kod 200 lub 401).
* `GET /auth/me` – dane aktualnie zalogowanego użytkownika (wymaga tokena).

### 5. Diagnostyka (`/health`, `/metrics`)
* `GET /health` – sprawdzenie stanu aplikacji i łączności z PostgreSQL (zwraca kod 200 lub 503).
* `GET /metrics` – metryki aplikacji i zapytań HTTP w formacie Prometheusa.

---

## Format danych JSON i kody błędów

### Przykładowa odpowiedź dla certyfikatu (`GET /certificates` / `GET /certificates/{id}`):
```json
{
  "id": 1,
  "domain": "example.com",
  "valid_until": "2027-06-02",
  "status": "valid",
  "days_left": 180,
  "issuer_id": 1,
  "issuer_name": "Let's Encrypt"
}
```

### Przykładowy payload tworzenia certyfikatu (`POST /certificates`):
```json
{
  "domain": "twojadomena.pl",
  "valid_until": "2027-06-30",
  "issuer_id": 1
}
```

### Przykładowy payload edycji certyfikatu (`PUT /certificates/{id}`):
```json
{
  "domain": "nowadomena.pl",
  "valid_until": "2027-05-01",
  "issuer_id": 2
}
```

### Przykładowa odpowiedź usunięcia certyfikatu (`DELETE /certificates/{id}`):
```json
{
  "message": "Certyfikat o ID 1 został pomyślnie usunięty"
}
```

### Przykładowa odpowiedź historii zmian (`GET /certificates/{id}/history` / `GET /history`):
```json
[
  {
    "id": 2,
    "certificate_id": 1,
    "domain": "nowadomena.pl",
    "action": "UPDATED",
    "changed_by": "admin",
    "details": "Zmieniono (domena: example.com -> nowadomena.pl)",
    "changed_at": "2026-12-04T10:15:30.123456"
  }
]
```

### Przykładowa odpowiedź listy wystawców (`GET /issuers`):
```json
[
  {
    "id": 1,
    "name": "Let's Encrypt",
    "website": "https://letsencrypt.org"
  }
]
```

### Przykładowa odpowiedź diagnostyki (`GET /health`):
```json
{
  "status": "healthy",
  "database": "connected"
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

## Moduły bonusowe

### 1. Monitoring: Prometheus + Grafana
* Backend wystawia metryki HTTP na endpoincie `/metrics` za pomocą `prometheus-fastapi-instrumentator`.
* Prometheus (`prometheus.yml`) pobiera metryki co 5 sekund (`http://localhost:9090/targets`).
* Grafana uruchamia się z automatycznym provisioningiem (`grafana/provisioning/`), podpiętym źródłem danych Prometheus oraz gotowym dashboardem **TLS Monitor - Backend Metrics** (4 panele: statusy HTTP, ruch req/s, czas odpowiedzi, zużycie RAM) pod adresem [http://localhost:3000](http://localhost:3000) (login/hasło: `admin` / `admin`).

### 2. Implementacja w Kubernetes
Manifesty znajdują się w katalogu `k8s/` (zawierają `Secret`, `PersistentVolumeClaim`, `Deployment` z `initContainers` oraz sondami `/health`, a także `Service` typu `ClusterIP` dla bazy i `NodePort` dla aplikacji).

Uruchomienie w lokalnym klastrze (np. Docker Desktop Kubernetes):
```bash
docker build -t tls-backend:latest ./backend
docker build -t tls-frontend:latest ./frontend
kubectl apply -f k8s/
```

Sprawdzenie stanu i udostępnienie aplikacji na hosta:
```bash
kubectl get pods,svc,pvc
kubectl port-forward svc/frontend 30080:80
```
*(Opcjonalnie dla samego API backendu: `kubectl port-forward svc/backend 30800:8000`)*.

---

## Cache (Redis)

Backend wykorzystuje **Redis** (`redis:7-alpine`) do cachowania często odpytywanych endpointów `GET /certificates` oraz `GET /issuers` (TTL 60 sekund).
* Pierwsze zapytanie pobiera dane z PostgreSQL i zapisuje je w Redisie, zwracając nagłówek `X-Cache: MISS`.
* Kolejne zapytania są obsługiwane bezpośrednio z pamięci Redisa, zwracając nagłówek `X-Cache: HIT`.
* Każda modyfikacja danych (`POST`, `PUT`, `DELETE`) automatycznie unieważnia odpowiednie klucze w cache, gwarantując spójność danych.

---

## Autoryzacja i logowanie (JWT + bcrypt)

Aplikacja posiada system kont użytkowników w tabeli `users` (hasła hashowane przez `bcrypt`) oraz autoryzację opartą o tokeny **JWT (`HS256`)** z kluczem `JWT_SECRET` w pliku `.env`:
* **Niezalogowany użytkownik**: może przeglądać listy certyfikatów i wystawców (`GET /certificates`, `GET /issuers`).
* **Zalogowany użytkownik**: po zalogowaniu (`POST /auth/login`) lub rejestracji (`POST /auth/register`, hasło min. 8 znaków, wielka i mała litera oraz cyfra) odblokowuje dodawanie, edycję, usuwanie rekordów oraz podgląd historii zmian (`GET /history`).
* **Integracja z historią zmian**: autor każdej zmiany (`changed_by` w `certificate_history`) jest pobierany bezpośrednio z podpisanego tokena JWT zalogowanego użytkownika.
* Domyślne konto startowe: `admin` / `Admin123`.

---

## Wykorzystanie narzędzi AI

Zgodnie z polityką projektu:
* Narzędzia AI zostały wykorzystane jako wsparcie przy:
  * konfiguracji środowiska venv oraz struktury FastAPI,
  * przygotowaniu bazy pod wygląd strony w CSS oraz skryptu JavaScript (SPA),
  * konfiguracji handlera błędów walidacji Pydantic (zamiana kodu 422 na 400),
  * przygotowaniu i rozbudowie zestawu testów automatycznych w pytest (w tym przypadków błędów i historii zmian) oraz ujednoliceniu kodowania `requirements.txt`,
  * konfiguracji monitoringu (Prometheus + provisioning dashboardu w Grafanie) oraz przygotowaniu manifestów Kubernetes w folderze `k8s/`,
  * integracji warstwy cache z użyciem Redis (`X-Cache: HIT/MISS` i inwalidacja przy zapisie),
  * implementacji logowania JWT (`PyJWT`, `bcrypt`), trybu podglądu dla niezalogowanych oraz powiązaniu zalogowanego użytkownika z historią zmian.
