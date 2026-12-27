from datetime import date, datetime, timezone
from decimal import Decimal
import logging
from typing import List, Optional
from sqlalchemy.orm import Session
from app.db.models.tanker_report import TankerDailyReport, TankerReportEditRequest
from app.db.models.vehicle import Vehicle
from app.db.models.user import User
from app.db.models.audit_log import AuditLog
from app.schemas.tanker_report import TankerReportCreate, TankerReportUpdate
from app.core.exceptions import NotFoundException, BadRequestException, ConflictException
from app.services.tanker_pricing import freight_amount, kl_freight_rate
from app.services.route_point_service import resolve_tanker_route

logger = logging.getLogger(__name__)

def calculate_freight(report: TankerDailyReport) -> None:
    if report.tonnage is not None:
        report.freight = float(freight_amount(report.tonnage, Decimal(str(report.rate)), report.rtkm))
        return
    category, rate = kl_freight_rate(report.volume_kl, report.rtkm)
    report.rate = float(rate) if category == "BFDZ" else 0.0
    report.rate_per_kl = float(rate) if category == "FDZ" else None
    distance = report.rtkm if category == "BFDZ" else 1
    report.freight = float(freight_amount(report.volume_kl, rate, distance))
    report.bfdz = report.freight if category == "BFDZ" else None
    report.fdz = report.freight if category == "FDZ" else None

def create_tanker_report(db: Session, data: TankerReportCreate, user_id: int) -> TankerDailyReport:
    vehicle = db.query(Vehicle).filter(Vehicle.id == data.vehicle_id).first()
    if not vehicle:
        raise NotFoundException("Specified vehicle not found")
        
    ul_point, rtkm = data.ul_point, data.rtkm
    if data.loading_point_id or data.unloading_point_id:
        ul_point, rtkm = resolve_tanker_route(db, data.loading_point_id, data.unloading_point_id)

    firm_name = vehicle.firm.name.strip().casefold() if vehicle.firm else ""
    is_ton_trip = firm_name in {"city fuels bullet", "city fules bullet"}
    volume_kl = None
    rate = data.rate
    rate_per_kl = None
    bfdz = None
    fdz = None
    if is_ton_trip:
        if data.tonnage is None or rate <= 0:
            raise BadRequestException("Enter the tonnage and Ton freight rate")
        freight = freight_amount(data.tonnage, Decimal(str(rate)), rtkm)
    else:
        volume_kl = data.volume_kl if data.volume_kl is not None else vehicle.volume_kl
        if volume_kl is None:
            raise BadRequestException("Enter the selected vehicle's volume in KL")
        category, configured_rate = kl_freight_rate(volume_kl, rtkm)
        if category == "BFDZ":
            rate = float(configured_rate)
            freight = freight_amount(volume_kl, configured_rate, rtkm)
            bfdz = float(freight)
        else:
            rate = 0.0
            rate_per_kl = float(configured_rate)
            freight = freight_amount(volume_kl, configured_rate)
            fdz = float(freight)
        vehicle.volume_kl = volume_kl

    hsd_amount = data.hsd_amount
    if hsd_amount is None:
        hsd_amount = round(data.hsd_ltr * data.hsd_rate, 2)

    report = TankerDailyReport(
        report_date=data.report_date,
        vehicle_id=data.vehicle_id,
        driver_id=data.driver_id,
        ul_point=ul_point,
        rtkm=rtkm,
        rate=rate,
        volume_kl=volume_kl,
        tonnage=data.tonnage if is_ton_trip else None,
        rate_per_kl=rate_per_kl,
        bfdz=bfdz,
        fdz=fdz,
        freight=float(freight),
        pump=data.pump,
        hsd_ltr=data.hsd_ltr,
        hsd_rate=data.hsd_rate,
        hsd_amount=hsd_amount,
        khuraki=data.khuraki,
        created_by=user_id
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    
    audit = AuditLog(user_id=user_id, action="CREATE_TANKER_REPORT", entity_type="tanker_report", entity_id=report.id)
    db.add(audit)
    db.commit()
    return report

def get_tanker_reports(
    db: Session,
    skip: int = 0,
    limit: int = 100,
    month: Optional[int] = None,
    year: Optional[int] = None,
    vehicle_id: Optional[int] = None,
    driver_id: Optional[int] = None,
    ul_point: Optional[str] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None
) -> List[TankerDailyReport]:
    query = db.query(TankerDailyReport)
    
    if month and year:
        from sqlalchemy import extract
        query = query.filter(
            extract('month', TankerDailyReport.report_date) == month,
            extract('year', TankerDailyReport.report_date) == year
        )
    elif year:
        from sqlalchemy import extract
        query = query.filter(extract('year', TankerDailyReport.report_date) == year)
        
    if vehicle_id:
        query = query.filter(TankerDailyReport.vehicle_id == vehicle_id)
        
    if driver_id:
        query = query.filter(TankerDailyReport.driver_id == driver_id)
        
    if ul_point:
        query = query.filter(TankerDailyReport.ul_point.ilike(f"%{ul_point}%"))
        
    if date_from:
        query = query.filter(TankerDailyReport.report_date >= date_from)
        
    if date_to:
        query = query.filter(TankerDailyReport.report_date <= date_to)
        
    return query.order_by(TankerDailyReport.report_date.desc()).offset(skip).limit(limit).all()

def get_pump_suggestions(db: Session) -> list[dict]:
    rows = (
        db.query(TankerDailyReport.pump, TankerDailyReport.hsd_rate, TankerDailyReport.hsd_ltr)
        .filter(TankerDailyReport.pump.is_not(None))
        .order_by(TankerDailyReport.created_at.desc(), TankerDailyReport.id.desc())
    )
    pumps = {}
    for name, rate, litres in rows:
        name = name.strip()
        if not name:
            continue
        pump = pumps.setdefault(name.casefold(), {"name": name, "hsd_rate": None})
        if pump["hsd_rate"] is None and litres > 0 and rate > 0:
            pump["hsd_rate"] = rate
    return sorted(pumps.values(), key=lambda pump: pump["name"].casefold())


def get_tanker_report_by_id(db: Session, report_id: int) -> TankerDailyReport:
    report = db.query(TankerDailyReport).filter(TankerDailyReport.id == report_id).first()
    if not report:
        raise NotFoundException("Tanker report entry not found")
    return report

def update_tanker_report(db: Session, report_id: int, data: TankerReportUpdate, user_id: int) -> TankerDailyReport:
    report = get_tanker_report_by_id(db, report_id)
    update_data = data.model_dump(exclude_unset=True)
    
    update_data.pop("freight", None)
    if {"loading_point_id", "unloading_point_id"}.intersection(update_data):
        route, distance = resolve_tanker_route(
            db, update_data.pop("loading_point_id", None), update_data.pop("unloading_point_id", None)
        )
        update_data.update(ul_point=route, rtkm=distance)
    pricing_fields = {"rtkm", "rate", "rate_per_kl", "volume_kl", "tonnage"}
    pricing_changed = bool(pricing_fields.intersection(update_data))
    vehicle_changed = "vehicle_id" in update_data and update_data["vehicle_id"] != report.vehicle_id

    if pricing_changed or vehicle_changed:
        if report.tonnage is None and (
            report.volume_kl is None or (report.bfdz is not None and report.fdz is not None)
        ):
            raise BadRequestException("Freight on historical reports is fixed")
        if update_data.get("rtkm", report.rtkm) is None or update_data.get("rate", report.rate) is None:
            raise BadRequestException("RTKM and rate are required for freight")
        vehicle = db.get(Vehicle, update_data.get("vehicle_id", report.vehicle_id))
        if vehicle is None:
            raise NotFoundException("Specified vehicle not found")
        firm_name = vehicle.firm.name.strip().casefold() if vehicle.firm else ""
        if firm_name in {"city fuels bullet", "city fules bullet"}:
            tonnage = update_data.get("tonnage", None if vehicle_changed else report.tonnage)
            rate = update_data.get("rate", report.rate)
            if tonnage is None or rate <= 0:
                raise BadRequestException("Enter the tonnage and Ton freight rate")
            update_data.update(tonnage=tonnage, volume_kl=None, rate_per_kl=None, bfdz=None, fdz=None)
        else:
            volume = update_data.get("volume_kl", vehicle.volume_kl if vehicle_changed else report.volume_kl)
            if volume is None:
                raise BadRequestException("Enter the selected vehicle's volume in KL")
            update_data.update(tonnage=None, volume_kl=volume)

    for key, value in update_data.items():
        setattr(report, key, value)

    if pricing_changed or vehicle_changed:
        calculate_freight(report)
    if "hsd_ltr" in update_data or "hsd_rate" in update_data or "hsd_amount" in update_data:
        report.hsd_amount = round(report.hsd_ltr * report.hsd_rate, 2) if "hsd_amount" not in update_data else report.hsd_amount
        
    audit = AuditLog(user_id=user_id, action="UPDATE_TANKER_REPORT", entity_type="tanker_report", entity_id=report.id)
    db.add(audit)
    return report


def request_tanker_edit(db: Session, report_id: int, data: TankerReportUpdate, user_id: int):
    report = get_tanker_report_by_id(db, report_id)
    changes = data.model_dump(mode="json", exclude_unset=True, exclude={"freight"})
    if not changes:
        raise BadRequestException("Enter at least one report change")
    request = TankerReportEditRequest(
        report_id=report.id, requested_by=user_id, changes=changes,
        report_updated_at=report.updated_at,
    )
    db.add(request)
    db.commit()
    db.refresh(request)
    request_id, report_id = request.id, request.report_id
    try:
        from app.services.notification_service import send_push_notification_to_admins

        send_push_notification_to_admins(
            db,
            "Tanker Report Edit Requested",
            f"The Master requested changes to tanker report #{report_id}.",
            {
                "type": "tanker_report_edit_requested",
                "request_id": str(request_id),
                "report_id": str(report_id),
            },
        )
    except Exception:
        db.rollback()
        logger.exception("Failed to notify admins about tanker edit request %s", request_id)
    return request


def review_tanker_edit(db: Session, request_id: int, decision: str, user_id: int):
    request = db.get(TankerReportEditRequest, request_id, with_for_update=True)
    if request is None:
        raise NotFoundException("Tanker edit request not found")
    if request.status != "PENDING":
        raise ConflictException("This edit request has already been reviewed")
    if decision == "approve":
        report = db.get(TankerDailyReport, request.report_id, with_for_update=True)
        if report is None or report.updated_at != request.report_updated_at:
            raise ConflictException("The report changed after this request was submitted")
        changes = TankerReportUpdate.model_validate(request.changes)
        update_tanker_report(db, report.id, changes, user_id)
    request.status = "APPROVED" if decision == "approve" else "REJECTED"
    request.reviewed_by = user_id
    request.reviewed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(request)
    return request

def delete_tanker_report(db: Session, report_id: int, user_id: int) -> None:
    report = get_tanker_report_by_id(db, report_id)
    db.delete(report)
    db.commit()
    
    audit = AuditLog(user_id=user_id, action="DELETE_TANKER_REPORT", entity_type="tanker_report", entity_id=report_id)
    db.add(audit)
    db.commit()
