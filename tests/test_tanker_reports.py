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
    assert data["bfdz"] == 15802.55
    assert data["fdz"] is None
    assert data["freight"] == data["bfdz"]
    assert data["hsd_amount"] == 4500.0
    assert data["khuraki"] == 500.0

    next_trip = {
        "report_date": "2026-08-24",
        "vehicle_id": vehicle_id,
        "ul_point": "Pakuria KSK",
        "rtkm": 40,
        "rate": 2,
        "rate_per_kl": 50,
    }
    response = client.post("/api/v1/tanker-reports", headers=master_headers, json=next_trip)
    assert response.status_code == 201
    assert response.json()["volume_kl"] == 20
    assert response.json()["freight"] == 3911.55

    response = client.post(
        "/api/v1/tanker-reports", headers=master_headers, json={**next_trip, "volume_kl": 25}
    )
    assert response.status_code == 201
    assert response.json()["freight"] == 4889.44
    vehicle = client.get(f"/api/v1/vehicles/{vehicle_id}", headers=master_headers)
    assert vehicle.json()["volume_kl"] == 25
    original = client.get(f'/api/v1/tanker-reports/{data["id"]}', headers=master_headers)
    assert original.json()["volume_kl"] == 20
    assert original.json()["freight"] == data["freight"]

    report_url = f'/api/v1/tanker-reports/{data["id"]}'
    proposed = client.patch(report_url, headers=master_headers, json={"rtkm": 40})
    assert proposed.status_code == 202
    assert client.get(report_url, headers=master_headers).json()["freight"] == 15802.55

    review_url = f'/api/v1/tanker-reports/edit-requests/{proposed.json()["id"]}/decision'
    assert client.post(review_url, headers=master_headers, json={"decision": "approve"}).status_code == 403
    approval = client.post(review_url, headers=admin_headers, json={"decision": "approve"})
    assert approval.status_code == 200
    assert approval.json()["status"] == "APPROVED"
    revised = client.get(report_url, headers=master_headers).json()
    assert revised["bfdz"] is None
    assert revised["fdz"] == 3911.55

    proposed = client.patch(report_url, headers=master_headers, json={"rtkm": 50})
    assert proposed.status_code == 202
    review_url = f'/api/v1/tanker-reports/edit-requests/{proposed.json()["id"]}/decision'
    rejection = client.post(review_url, headers=admin_headers, json={"decision": "reject"})
    assert rejection.status_code == 200
    assert rejection.json()["status"] == "REJECTED"
    assert client.get(report_url, headers=master_headers).json()["freight"] == 3911.55


def test_export_tanker_reports_excel(client, master_headers, admin_headers):
    # Both master and admin can export/read
    response = client.get("/api/v1/tanker-reports/export", headers=admin_headers)
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

    m_response = client.get("/api/v1/tanker-reports/export", headers=master_headers)
    assert m_response.status_code == 200


def test_rate_matrix_and_partial_tanker_entry(client, master_headers, admin_headers):
    matrix_url = "/api/v1/tanker-reports/rate-matrix"
    bands = [{"category": "FDZ", "min_kl": 12, "max_kl": 14, "rate": 200}]
    assert client.put(matrix_url, headers=admin_headers, json=bands).status_code == 403
    assert client.put(matrix_url, headers=master_headers, json=bands).status_code == 200
    firm = client.post("/api/v1/firms", headers=master_headers, json={"name": "Rate Matrix Firm"})
    vehicle = client.post("/api/v1/vehicles", headers=master_headers, json={
        "firm_id": firm.json()["id"], "vehicle_number": "MATRIX-01", "vehicle_class": "Tanker",
    })
    payload = {"vehicle_id": vehicle.json()["id"], "pump": "Test Pump", "hsd_ltr": 10, "hsd_rate": 95}
    url = "/api/v1/tanker-reports"
    partial = client.post(url, headers=master_headers, json=payload)
    assert partial.status_code == 201
    assert partial.json()["freight"] == 0
    assert partial.json()["hsd_amount"] == 950

    trip = client.post(url, headers=master_headers, json={**payload, "rtkm": 40, "volume_kl": 12})
    assert trip.status_code == 201
    assert trip.json()["fdz"] == 2400
    bands[0]["rate"] = 225
    assert client.put(matrix_url, headers=master_headers, json=bands).status_code == 200
    saved = client.get(f'{url}/{trip.json()["id"]}', headers=master_headers)
    assert saved.json()["fdz"] == 2400
