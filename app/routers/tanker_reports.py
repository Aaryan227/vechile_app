from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.db.models.user import User
from app.core.dependencies import get_current_admin, get_current_master, get_current_master_or_admin
from app.schemas.tanker_report import (
    TankerEditDecision, TankerEditRequestResponse, TankerReportCreate,
    TankerReportUpdate, TankerReportResponse,
)
from app.db.models.tanker_report import TankerReportEditRequest
from app.core.exceptions import NotFoundException
from app.services.tanker_pricing import TankerRateBand, get_rate_bands, save_rate_bands
from app.services import tanker_report_service, export_service, vehicle_service

router = APIRouter(prefix="/tanker-reports", tags=["Tanker Daily Reports"])

def populate_tanker_response(db: Session, report) -> TankerReportResponse:
    res = TankerReportResponse.model_validate(report)
    if report.vehicle:
        res.vehicle_number = report.vehicle.vehicle_number
    if report.driver:
        res.driver_name = report.driver.name
    return res

@router.post("", response_model=TankerReportResponse, status_code=status.HTTP_201_CREATED)
def create_tanker_report(
    data: TankerReportCreate,
    db: Session = Depends(get_db),
    master: User = Depends(get_current_master)
):
    """Master endpoint to log a new tanker daily report."""
    vehicle_service.get_vehicle_by_id(db, data.vehicle_id)
    report = tanker_report_service.create_tanker_report(db, data, master.id)
    return populate_tanker_response(db, report)

@router.get("/export")
def export_tanker_reports(
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    vehicle_id: Optional[int] = None,
    ul_point: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_master_or_admin)
):
    """Export tanker daily reports to Excel (Master and Admin monitors)."""
    reports = tanker_report_service.get_tanker_reports(
        db, skip=0, limit=10000, month=month, year=year, vehicle_id=vehicle_id, ul_point=ul_point
    )
    excel_stream = export_service.export_tanker_reports_to_excel(reports)
    filename = f"Tanker_Daily_Report_{month or 'all'}_{year or 'all'}.xlsx"
    headers = {'Content-Disposition': f'attachment; filename="{filename}"'}
    return StreamingResponse(
        excel_stream,
        headers=headers,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )

@router.get("", response_model=List[TankerReportResponse])
def list_tanker_reports(
    skip: int = 0,
    limit: int = 100,
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    vehicle_id: Optional[int] = None,
    ul_point: Optional[str] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_master_or_admin)
):
    """List tanker daily reports (Master operations and Admin monitors)."""
    reports = tanker_report_service.get_tanker_reports(
        db, skip=skip, limit=limit, month=month, year=year,
        vehicle_id=vehicle_id, ul_point=ul_point,
        date_from=date_from, date_to=date_to
    )
    return [populate_tanker_response(db, r) for r in reports]

@router.get("/pump-suggestions")
def list_pump_suggestions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_master),
):
    """List recorded pumps with their latest rate from a refuelling entry."""
    return tanker_report_service.get_pump_suggestions(db)


@router.get("/rate-matrix", response_model=List[TankerRateBand])
def get_tanker_rate_matrix(db: Session = Depends(get_db), master: User = Depends(get_current_master)):
    return get_rate_bands(db)


@router.put("/rate-matrix", response_model=List[TankerRateBand])
def update_tanker_rate_matrix(
    bands: List[TankerRateBand],
    db: Session = Depends(get_db),
    master: User = Depends(get_current_master),
):
    return save_rate_bands(db, bands)


@router.get("/{report_id}", response_model=TankerReportResponse)
def get_tanker_report(
    report_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_master_or_admin)
):
    """Get single tanker report (Master and Admin monitors)."""
    report = tanker_report_service.get_tanker_report_by_id(db, report_id)
    return populate_tanker_response(db, report)

@router.get("/edit-requests/pending", response_model=List[TankerEditRequestResponse])
def list_pending_tanker_edits(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin),
):
    return db.query(TankerReportEditRequest).filter_by(status="PENDING").order_by(
        TankerReportEditRequest.created_at.desc()
    ).all()


@router.get("/edit-requests/{request_id}", response_model=TankerEditRequestResponse)
def get_tanker_edit(
    request_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin),
):
    request = db.get(TankerReportEditRequest, request_id)
    if request is None:
        raise NotFoundException("Tanker edit request not found")
    return request


@router.post("/edit-requests/{request_id}/decision", response_model=TankerEditRequestResponse)
def review_tanker_edit(
    request_id: int,
    data: TankerEditDecision,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin),
):
    return tanker_report_service.review_tanker_edit(db, request_id, data.decision, current_user.id)


@router.patch("/{report_id}", response_model=TankerEditRequestResponse, status_code=status.HTTP_202_ACCEPTED)
def update_tanker_report(
    report_id: int,
    data: TankerReportUpdate,
    db: Session = Depends(get_db),
    master: User = Depends(get_current_master)
):
    """Submit proposed changes for Admin approval."""
    return tanker_report_service.request_tanker_edit(db, report_id, data, master.id)

@router.delete("/{report_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tanker_report(
    report_id: int,
    db: Session = Depends(get_db),
    master: User = Depends(get_current_master)
):
    """Master endpoint to delete a tanker report."""
    tanker_report_service.delete_tanker_report(db, report_id, master.id)
