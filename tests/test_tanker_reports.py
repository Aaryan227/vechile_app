def test_create_tanker_report_and_auto_calculate(client, master_headers, admin_headers):
    # Create firm first
    f_res = client.post("/api/v1/firms", headers=master_headers, json={"name": "Tanker Test Firm"})
    firm_id = f_res.json()["id"]

    # Create a vehicle under the firm
    v_res = client.post("/api/v1/vehicles", headers=master_headers, json={
        "vehicle_number": "MH04TR1234",
        "vehicle_class": "Tanker",
        "firm_id": firm_id
    })
    assert v_res.status_code == 201
    vehicle_id = v_res.json()["id"]

    # Admin trying to create tanker report should be forbidden (read-only monitor)
    admin_try = client.post("/api/v1/tanker-reports", headers=admin_headers, json={
        "report_date": "2026-08-23",
        "vehicle_id": vehicle_id,
        "ul_point": "Pakuria KSK",
        "rtkm": 265.6,
        "volume_kl": 20,
        "rate_per_kl": 50,
        "rate": 3.559476
    })
    assert admin_try.status_code == 403

    # Master submits tanker report entry
    report_res = client.post("/api/v1/tanker-reports", headers=master_headers, json={
        "report_date": "2026-08-23",
        "vehicle_id": vehicle_id,
        "ul_point": "Pakuria KSK",
        "rtkm": 265.6,
        "volume_kl": 20,
        "rate_per_kl": 50,
        "rate": 3.559476,
        "pump": "Pakuria KSK",
        "hsd_ltr": 50.0,
        "hsd_rate": 90.0,
        "khuraki": 500.0
    })
    assert report_res.status_code == 201
    data = report_res.json()
    assert data["bfdz"] == round(20 * 265.6 * 3.559476, 2)
    assert data["fdz"] == 1000
    assert data["freight"] == data["bfdz"] + data["fdz"]
    assert data["hsd_amount"] == 4500.0
    assert data["khuraki"] == 500.0

    next_trip = {
        "report_date": "2026-08-24",
        "vehicle_id": vehicle_id,
        "ul_point": "Pakuria KSK",
        "rtkm": 100,
        "rate": 2,
        "rate_per_kl": 50,
    }
    response = client.post("/api/v1/tanker-reports", headers=master_headers, json=next_trip)
    assert response.status_code == 201
    assert response.json()["volume_kl"] == 20
    assert response.json()["freight"] == 5000

    response = client.post(
        "/api/v1/tanker-reports", headers=master_headers, json={**next_trip, "volume_kl": 25}
    )
    assert response.status_code == 201
    assert response.json()["freight"] == 6250
    vehicle = client.get(f"/api/v1/vehicles/{vehicle_id}", headers=master_headers)
    assert vehicle.json()["volume_kl"] == 25
    original = client.get(f'/api/v1/tanker-reports/{data["id"]}', headers=master_headers)
    assert original.json()["volume_kl"] == 20
    assert original.json()["freight"] == data["freight"]

def test_export_tanker_reports_excel(client, master_headers, admin_headers):
    # Both master and admin can export/read
    response = client.get("/api/v1/tanker-reports/export", headers=admin_headers)
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

    m_response = client.get("/api/v1/tanker-reports/export", headers=master_headers)
    assert m_response.status_code == 200
