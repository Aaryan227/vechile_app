from io import BytesIO

from openpyxl import load_workbook


def test_profit_loss_calculation(client, master_headers):
    # 1. Create firm and vehicle
    f_res = client.post("/api/v1/firms", headers=master_headers, json={"name": "Profit Test Firm"})
    firm_id = f_res.json()["id"]

    v_res = client.post("/api/v1/vehicles", headers=master_headers, json={
        "vehicle_number": "WB22PL1000",
        "vehicle_class": "Tanker",
        "firm_id": firm_id
    })
    vehicle_id = v_res.json()["id"]

    # 2. Add Tanker Trip (Income)
    # BFDZ: 20 KL at 2.974878 per KL-km
    t_res = client.post("/api/v1/tanker-reports", headers=master_headers, json={
        "report_date": "2026-09-29",
        "vehicle_id": vehicle_id,
        "ul_point": "Kolkata Terminal",
        "rtkm": 300.0,
        "rate": 2.0,
        "volume_kl": 20,
        "rate_per_kl": 150,
        "hsd_ltr": 10.0,
        "hsd_rate": 95.0,
        "pump": "kings petroleum",
        "khuraki": 0.0
    })
    assert t_res.status_code == 201
    assert t_res.json()["freight"] == 17849.27

    # 3. Add Expenses (Expenditure)
    # Tyre: 4000, Toll: 1000 -> Total: 5,000
    client.post("/api/v1/expenses", headers=master_headers, json={
        "vehicle_id": vehicle_id,
        "expense_date": "2026-09-29",
        "category": "tyre",
        "amount": 4000.0
    })
    client.post("/api/v1/expenses", headers=master_headers, json={
        "vehicle_id": vehicle_id,
        "expense_date": "2026-09-29",
        "category": "toll",
        "amount": 1000.0
    })

    # 4. Query Profit / Loss endpoint
    pl_res = client.get(f"/api/v1/financials/profit-loss?vehicle_id={vehicle_id}&date_from=2026-09-29&date_to=2026-09-29", headers=master_headers)
    assert pl_res.status_code == 200
    data = pl_res.json()
    assert data["total_income"] == 17849.27
    assert data["total_expenditure"] == 5950.0
    # Income - Expenditure = Profit
    assert data["net_profit"] == 11899.27
    assert data["category_breakdown"]["hsd"] == 950.0
    fleet = client.get(
        "/api/v1/financials/profit-loss?date_from=2026-09-29&date_to=2026-09-29",
        headers=master_headers,
    )
    assert fleet.status_code == 200
    assert fleet.json()["total_expenditure"] == 5950.0
    assert data["profit_status"] == "PROFIT"
    assert data["category_breakdown"]["tyre"] == 4000.0
    assert data["category_breakdown"]["toll"] == 1000.0

    # 5. Query Log Book
    lb_res = client.get(f"/api/v1/financials/log-book?vehicle_id={vehicle_id}", headers=master_headers)
    assert lb_res.status_code == 200
    entries = lb_res.json()["entries"]
    fuel = next(entry for entry in entries if entry["category"] == "hsd")
    assert fuel["entry_type"] == "EXPENDITURE"
    assert fuel["amount"] == 950.0
    trip = next(entry for entry in entries if entry["entry_type"] == "INCOME")
    assert trip["bfdz"] == 17849.27
    assert trip["fdz"] is None
    assert trip["amount"] == 17849.27

    # 6. Export Log Book to Excel
    exp_res = client.get(f"/api/v1/financials/export?vehicle_id={vehicle_id}", headers=master_headers)
    assert exp_res.status_code == 200
    assert exp_res.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    workbook = load_workbook(BytesIO(exp_res.content), read_only=True)
    ledger = workbook["Financial Log Book"]
    assert ledger["B4"].value == 300
    assert ledger["J6"].value == "Trip RTKM"
    assert ledger["E4"].value == 10
    assert ledger["H4"].value == 950
    assert ledger["K6"].value == "Fuel Volume (L)"
    assert ledger["L6"].value == "Fuel Cost (₹)"
    for row in ledger.iter_rows(min_row=7, values_only=True):
        assert row[9] == (300 if row[4] == "INCOME" else None)
        assert row[10:12] == ((10, 950) if row[5] == "Hsd" else (None, None))
        if row[4] == "INCOME":
            assert row[6] == "Trip: Kolkata Terminal | Pump: kings petroleum"
        elif row[5] == "Hsd":
            assert row[6] == "Fuel at kings petroleum"
    assert list(workbook["RTKM by Vehicle"].values) == [
        ("Vehicle Number", "Total RTKM"),
        ("WB22PL1000", 300),
    ]
