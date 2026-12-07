import os
import requests

BASE_URL = os.getenv("API_URL", "http://localhost:8000")
ADMIN_USER = os.getenv("TEST_ADMIN_USER", "admin")
ADMIN_PASSWORD = os.getenv("TEST_ADMIN_PASSWORD", "Admin123")
SYSTEM_USER = os.getenv("TEST_SYSTEM_USER", "system")
SYSTEM_PASSWORD = os.getenv("TEST_SYSTEM_PASSWORD", "SystemTest123")

_cached_system_token: str | None = None


def get_auth_headers(extra: dict | None = None) -> dict:
    """Rejestruje (jesli nie istnieje) i loguje konto 'system' dla testow automatycznych."""
    global _cached_system_token
    if _cached_system_token is None:
        requests.post(
            f"{BASE_URL}/auth/register",
            json={"username": SYSTEM_USER, "password": SYSTEM_PASSWORD}
        )
        res = requests.post(
            f"{BASE_URL}/auth/login",
            json={"username": SYSTEM_USER, "password": SYSTEM_PASSWORD}
        )
        assert res.status_code == 200
        _cached_system_token = res.json()["access_token"]

    headers = {"Authorization": f"Bearer {_cached_system_token}"}
    if extra:
        headers.update(extra)
    return headers


# sprawdzenie czy backend dziala i odpowiada z baza
def test_healthcheck():
    res = requests.get(f"{BASE_URL}/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "healthy"


# test logowania poprawnego oraz blednego hasla
def test_login_success_and_wrong_password():
    res_ok = requests.post(
        f"{BASE_URL}/auth/login",
        json={"username": ADMIN_USER, "password": ADMIN_PASSWORD}
    )
    assert res_ok.status_code == 200
    assert "access_token" in res_ok.json()

    res_bad = requests.post(
        f"{BASE_URL}/auth/login",
        json={"username": ADMIN_USER, "password": "zle-haslo"}
    )
    assert res_bad.status_code == 401


# walidacja sily hasla przy rejestracji
def test_register_weak_password():
    for weak_pw in ["krotkie", "brakduzej1", "BRAKMALEJ1", "BrakCyfry"]:
        res = requests.post(
            f"{BASE_URL}/auth/register",
            json={"username": "nowyuser", "password": weak_pw}
        )
        assert res.status_code == 400


# tryb read-only: bez tokena modyfikacje i historia musza zwracac 401
def test_readonly_unauthorized_without_token():
    assert requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "bez-tokena.pl", "valid_until": "2027-01-01"}
    ).status_code == 401

    assert requests.put(
        f"{BASE_URL}/certificates/1",
        json={"domain": "bez-tokena.pl"}
    ).status_code == 401

    assert requests.delete(f"{BASE_URL}/certificates/1").status_code == 401
    assert requests.get(f"{BASE_URL}/history").status_code == 401


# pobieranie listy certyfikatow (publiczne w trybie read-only)
def test_get_certificates_list():
    res = requests.get(f"{BASE_URL}/certificates")
    assert res.status_code == 200
    assert isinstance(res.json(), list)


# pobieranie jednego istniejacego certyfikatu
def test_get_certificate_detail():
    headers = get_auth_headers()
    created = requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "seed-test.pl", "valid_until": "2027-01-01"},
        headers=headers
    ).json()
    cert_id = created["id"]

    res = requests.get(f"{BASE_URL}/certificates/{cert_id}")
    assert res.status_code == 200
    assert res.json()["id"] == cert_id

    # sprzatanie po tescie
    requests.delete(f"{BASE_URL}/certificates/{cert_id}", headers=headers)


# proba pobrania rekordu ktory nie istnieje
def test_get_certificate_not_found():
    res = requests.get(f"{BASE_URL}/certificates/999999")
    assert res.status_code == 404


# poprawne dodanie nowego certyfikatu
def test_create_certificate():
    headers = get_auth_headers({"X-User": "tomek"})
    payload = {
        "domain": "testowa-domena.pl",
        "valid_until": "2027-10-15",
        "issuer_id": 1
    }
    res = requests.post(f"{BASE_URL}/certificates",
                        json=payload, headers=headers)
    assert res.status_code == 201
    data = res.json()
    assert data["domain"] == "testowa-domena.pl"

    # sprzatanie po tescie
    requests.delete(f"{BASE_URL}/certificates/{data['id']}", headers=headers)


# walidacja bledu - za krotka domena powinna dac kod 400
def test_create_certificate_short_domain():
    headers = get_auth_headers()
    payload = {
        "domain": "ab",
        "valid_until": "2027-10-15"
    }
    res = requests.post(f"{BASE_URL}/certificates", json=payload, headers=headers)
    assert res.status_code == 400


# walidacja bledu - niepoprawny format daty powinien dac kod 400
def test_create_certificate_invalid_date():
    headers = get_auth_headers()
    payload = {
        "domain": "poprawna-domena.pl",
        "valid_until": "nie-data"
    }
    res = requests.post(f"{BASE_URL}/certificates", json=payload, headers=headers)
    assert res.status_code == 400


# walidacja bledu - nieistniejacy wystawca
def test_create_certificate_wrong_issuer():
    headers = get_auth_headers()
    payload = {
        "domain": "domena.pl",
        "valid_until": "2027-10-15",
        "issuer_id": 999999
    }
    res = requests.post(f"{BASE_URL}/certificates", json=payload, headers=headers)
    assert res.status_code == 400


# poprawna edycja certyfikatu (na tymczasowym rekordzie, bez psucia danych startowych)
def test_update_certificate():
    headers = get_auth_headers({"X-User": "admin"})
    created = requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "do-edycji.pl", "valid_until": "2027-01-01"},
        headers=headers
    ).json()
    cert_id = created["id"]

    payload = {"domain": "zmieniona-domena.pl"}
    res = requests.put(f"{BASE_URL}/certificates/{cert_id}",
                       json=payload, headers=headers)
    assert res.status_code == 200
    assert res.json()["domain"] == "zmieniona-domena.pl"

    # sprzatanie po tescie
    requests.delete(f"{BASE_URL}/certificates/{cert_id}", headers=headers)


# walidacja bledu przy edycji - za krotka domena powinna dac kod 400
def test_update_certificate_invalid_domain():
    headers = get_auth_headers()
    created = requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "do-walidacji.pl", "valid_until": "2027-01-01"},
        headers=headers
    ).json()
    cert_id = created["id"]

    res = requests.put(
        f"{BASE_URL}/certificates/{cert_id}",
        json={"domain": "ab"},
        headers=headers
    )
    assert res.status_code == 400

    # sprzatanie po tescie
    requests.delete(f"{BASE_URL}/certificates/{cert_id}", headers=headers)


# walidacja bledu przy edycji - nieistniejacy wystawca powinien dac kod 400
def test_update_certificate_wrong_issuer():
    headers = get_auth_headers()
    created = requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "do-walidacji-issuer.pl", "valid_until": "2027-01-01"},
        headers=headers
    ).json()
    cert_id = created["id"]

    res = requests.put(
        f"{BASE_URL}/certificates/{cert_id}",
        json={"issuer_id": 999999},
        headers=headers
    )
    assert res.status_code == 400

    # sprzatanie po tescie
    requests.delete(f"{BASE_URL}/certificates/{cert_id}", headers=headers)


# proba edycji nieistniejacego certyfikatu
def test_update_certificate_not_found():
    headers = get_auth_headers()
    res = requests.put(f"{BASE_URL}/certificates/999999",
                       json={"domain": "brak.pl"},
                       headers=headers)
    assert res.status_code == 404


# proba usuniecia nieistniejacego certyfikatu
def test_delete_certificate_not_found():
    headers = get_auth_headers()
    res = requests.delete(f"{BASE_URL}/certificates/999999", headers=headers)
    assert res.status_code == 404


# tworzymy rekord i zaraz go usuwamy zeby sprawdzic delete
def test_delete_certificate():
    headers = get_auth_headers()
    created = requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "temp-usun.pl", "valid_until": "2028-01-01"},
        headers=headers
    ).json()
    cert_id = created["id"]

    res_del = requests.delete(f"{BASE_URL}/certificates/{cert_id}", headers=headers)
    assert res_del.status_code == 200

    # sprawdzamy czy na pewno juz go nie ma
    res_get = requests.get(f"{BASE_URL}/certificates/{cert_id}")
    assert res_get.status_code == 404


# pobranie listy wystawcow (publiczne w trybie read-only)
def test_get_issuers():
    res = requests.get(f"{BASE_URL}/issuers")
    assert res.status_code == 200
    assert isinstance(res.json(), list)


# walidacja bledu przy dodawaniu wystawcy - za krotka nazwa powinna dac kod 400
def test_create_issuer_invalid_name():
    headers = get_auth_headers()
    res = requests.post(f"{BASE_URL}/issuers", json={"name": "A"}, headers=headers)
    assert res.status_code == 400


# usuwanie wystawcy (tworzymy tymczasowego, usuwamy, sprawdzamy 404 dla braku)
def test_delete_issuer():
    headers = get_auth_headers()
    created = requests.post(
        f"{BASE_URL}/issuers",
        json={"name": "Temp Issuer CA", "website": "https://temp.ca"},
        headers=headers
    )
    assert created.status_code == 201
    issuer_id = created.json()["id"]

    res_del = requests.delete(f"{BASE_URL}/issuers/{issuer_id}", headers=headers)
    assert res_del.status_code == 200

    res_missing = requests.delete(f"{BASE_URL}/issuers/999999", headers=headers)
    assert res_missing.status_code == 404


# pobranie calej historii zmian (wymaga logowania)
def test_get_history():
    headers = get_auth_headers()
    res = requests.get(f"{BASE_URL}/history", headers=headers)
    assert res.status_code == 200
    assert isinstance(res.json(), list)


# historia dla certyfikatu ktory nie istnieje
def test_get_certificate_history_not_found():
    headers = get_auth_headers()
    res = requests.get(f"{BASE_URL}/certificates/999999/history", headers=headers)
    assert res.status_code == 404


# test zmiany od klienta - sprawdzamy czy dodanie, edycja i usuniecie tworza wpisy w historii dla zalogowanego usera
def test_history_logging_on_changes():
    headers = get_auth_headers()

    # 1. tworzymy nowy certyfikat specjalnie pod ten test
    new_cert = requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "startowa-do-historii.pl", "valid_until": "2027-05-01"},
        headers=headers
    ).json()
    cert_id = new_cert["id"]

    # 2. zmieniamy domene jako zalogowany uzytkownik
    res_update = requests.put(
        f"{BASE_URL}/certificates/{cert_id}",
        json={"domain": "nowa-nazwa-audyt.pl"},
        headers=headers
    )
    assert res_update.status_code == 200

    # 3. pobieramy historie tego jednego rekordu
    res_hist = requests.get(
        f"{BASE_URL}/certificates/{cert_id}/history",
        headers=headers
    )
    assert res_hist.status_code == 200
    entries = res_hist.json()

    # najnowszy wpis musi byc z naszej edycji, a autorem musi byc zalogowany uzytkownik z tokena JWT
    assert len(entries) >= 2
    ostatni = entries[0]
    assert ostatni["action"] == "UPDATED"
    assert ostatni["changed_by"] == SYSTEM_USER
    assert "nowa-nazwa-audyt.pl" in ostatni["domain"]

    # 4. usuwamy certyfikat i sprawdzamy wpis DELETED w ogolnym audit logu
    res_del = requests.delete(
        f"{BASE_URL}/certificates/{cert_id}",
        headers=headers
    )
    assert res_del.status_code == 200

    all_history = requests.get(f"{BASE_URL}/history", headers=headers).json()
    deleted_entries = [
        h for h in all_history
        if h["action"] == "DELETED"
        and h["changed_by"] == SYSTEM_USER
        and h["domain"] == "nowa-nazwa-audyt.pl"
    ]
    assert len(deleted_entries) >= 1
