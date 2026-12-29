from fastapi.testclient import TestClient


def test_journal_entries_newest_first(owner_client: TestClient):
    c = owner_client
    url = "/api/v1/journal"
    first = c.post(url, json={"date": "2026-10-15", "text": "Light-headed turning quickly"})
    assert first.status_code == 201
    c.post(url, json={"date": "2026-10-17", "text": "Better: 2 of 10"})
    c.post(url, json={"date": "2026-10-17", "text": "Napped in the afternoon"})
    listed = c.get(url).json()
    assert [e["text"] for e in listed] == [
        "Better: 2 of 10",
        "Napped in the afternoon",  # a day's entries in the order they were written
        "Light-headed turning quickly",
    ]
    only = c.get(url, params={"start": "2026-10-16", "end": "2026-10-17"}).json()
    assert len(only) == 2

    entry_id = first.json()["id"]
    edited = c.patch(f"{url}/{entry_id}", json={"text": "Light-headed when turning quickly"})
    assert edited.json()["text"] == "Light-headed when turning quickly"
    assert c.patch(f"{url}/{entry_id}", json={"text": ""}).status_code == 422
    assert c.patch(f"{url}/{entry_id}", json={"date": None}).status_code == 422
    assert c.delete(f"{url}/{entry_id}").status_code == 204
    assert len(c.get(url).json()) == 2


def test_an_unknown_entry_is_not_found(owner_client: TestClient):
    missing = "/api/v1/journal/0190b0a0-0000-7000-8000-000000000000"
    assert owner_client.patch(missing, json={"text": "x"}).status_code == 404
