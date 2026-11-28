import os
import requests

BASE_URL = os.getenv("API_URL", "http://localhost:8000")


# sprawdzenie czy backend dziala i odpowiada z baza
def test_healthcheck():
    res = requests.get(f"{BASE_URL}/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "healthy"


# pobieranie listy certyfikatow
def test_get_certificates_list():
    res = requests.get(f"{BASE_URL}/certificates")
    assert res.status_code == 200
    assert isinstance(res.json(), list)


# pobieranie jednego istniejacego certyfikatu
def test_get_certificate_detail():
    # bierzemy id pierwszego certyfikatu ktory aktualnie jest w bazie
    certs = requests.get(f"{BASE_URL}/certificates").json()
    if certs:
        cert_id = certs[0]["id"]
    else:
        cert_id = requests.post(
            f"{BASE_URL}/certificates",
            json={"domain": "seed-test.pl", "valid_until": "2027-01-01"}
        ).json()["id"]
    res = requests.get(f"{BASE_URL}/certificates/{cert_id}")
    assert res.status_code == 200
    assert res.json()["id"] == cert_id


# proba pobrania rekordu ktory nie istnieje
def test_get_certificate_not_found():
    res = requests.get(f"{BASE_URL}/certificates/999999")
    assert res.status_code == 404


# poprawne dodanie nowego certyfikatu
def test_create_certificate():
    payload = {
        "domain": "testowa-domena.pl",
        "valid_until": "2027-10-15",
        "issuer_id": 1
    }
    res = requests.post(f"{BASE_URL}/certificates",
                        json=payload, headers={"X-User": "tomek"})
    assert res.status_code == 201
    assert res.json()["domain"] == "testowa-domena.pl"


# walidacja bledu - za krotka domena powinna dac kod 400
def test_create_certificate_short_domain():
    payload = {
        "domain": "ab",
        "valid_until": "2027-10-15"
    }
    res = requests.post(f"{BASE_URL}/certificates", json=payload)
    assert res.status_code == 400


# walidacja bledu - nieistniejacy wystawca
def test_create_certificate_wrong_issuer():
    payload = {
        "domain": "domena.pl",
        "valid_until": "2027-10-15",
        "issuer_id": 999999
    }
    res = requests.post(f"{BASE_URL}/certificates", json=payload)
    assert res.status_code == 400


# poprawna edycja certyfikatu
# poprawna edycja certyfikatu
def test_update_certificate():
    # bierzemy istniejacy certyfikat z bazy
    certs = requests.get(f"{BASE_URL}/certificates").json()
    if certs:
        cert_id = certs[0]["id"]
    else:
        cert_id = requests.post(
            f"{BASE_URL}/certificates",
            json={"domain": "do-edycji.pl", "valid_until": "2027-01-01"}
        ).json()["id"]

    payload = {"domain": "zmieniona-domena.pl"}
    res = requests.put(f"{BASE_URL}/certificates/{cert_id}",
                       json=payload, headers={"X-User": "admin"})
    assert res.status_code == 200
    assert res.json()["domain"] == "zmieniona-domena.pl"


# proba edycji nieistniejacego certyfikatu
def test_update_certificate_not_found():
    res = requests.put(f"{BASE_URL}/certificates/999999",
                       json={"domain": "brak.pl"})
    assert res.status_code == 404


# proba usuniecia nieistniejacego certyfikatu
def test_delete_certificate_not_found():
    res = requests.delete(f"{BASE_URL}/certificates/999999")
    assert res.status_code == 404


# tworzymy rekord i zaraz go usuwamy zeby sprawdzic delete
def test_delete_certificate():
    created = requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "temp-usun.pl", "valid_until": "2028-01-01"}
    ).json()
    cert_id = created["id"]

    res_del = requests.delete(f"{BASE_URL}/certificates/{cert_id}")
    assert res_del.status_code == 200

    # sprawdzamy czy na pewno juz go nie ma
    res_get = requests.get(f"{BASE_URL}/certificates/{cert_id}")
    assert res_get.status_code == 404


# pobranie calej historii zmian
def test_get_history():
    res = requests.get(f"{BASE_URL}/history")
    assert res.status_code == 200
    assert isinstance(res.json(), list)


# historia dla certyfikatu ktory nie istnieje
def test_get_certificate_history_not_found():
    res = requests.get(f"{BASE_URL}/certificates/999999/history")
    assert res.status_code == 404


# test zmiany od klienta - sprawdzamy czy edycja tworzy wpis w historii
def test_history_logging_on_update():
    user = "tester_qa"

    # najpierw tworzymy nowy certyfikat specjalnie pod ten test
    new_cert = requests.post(
        f"{BASE_URL}/certificates",
        json={"domain": "startowa-do-historii.pl", "valid_until": "2027-05-01"},
        headers={"X-User": "tworca"}
    ).json()
    cert_id = new_cert["id"]

    # zmieniamy domene i wysylamy usera w naglowku
    res_update = requests.put(
        f"{BASE_URL}/certificates/{cert_id}",
        json={"domain": "nowa-nazwa-audyt.pl"},
        headers={"X-User": user}
    )
    assert res_update.status_code == 200

    # pobieramy historie tego jednego rekordu
    res_hist = requests.get(f"{BASE_URL}/certificates/{cert_id}/history")
    assert res_hist.status_code == 200
    entries = res_hist.json()

    # najnowszy wpis musi byc z naszej edycji
    assert len(entries) > 0
    ostatni = entries[0]
    assert ostatni["action"] == "UPDATED"
    assert ostatni["changed_by"] == user
    assert "nowa-nazwa-audyt.pl" in ostatni["domain"]
