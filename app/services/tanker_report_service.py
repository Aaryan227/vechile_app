from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional
from sqlalchemy.orm import Session
from app.db.models.tanker_report import TankerDailyReport
from app.db.models.vehicle import Vehicle
from app.db.models.user import User
from app.db.models.audit_log import AuditLog
from app.schemas.tanker_report import TankerReportCreate, TankerReportUpdate
from app.core.exceptions import NotFoundException, BadRequestException

def calculate_freight(report: TankerDailyReport) -> None:
    volume = Decimal(str(report.volume_kl))
    bfdz = volume * Decimal(str(report.rtkm)) * Decimal(str(report.rate))
    fdz = volume * Decimal(str(report.rate_per_kl))
    bfdz = bfdz.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    fdz = fdz.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    report.bfdz = float(bfdz)
    report.fdz = float(fdz)
    report.freight = float(bfdz + fdz)

def create_tanker_report(db: Session, data: TankerReportCreate, user_id: int) -> TankerDailyReport:
    vehicle = db.query(Vehicle).filter(Vehicle.id == data.vehicle_id).first()
    if not vehicle:
        raise NotFoundException("Specified vehicle not found")
        
    if data.volume_kl is not None:
        vehicle.volume_kl = data.volume_kl
    if vehicle.volume_kl is None:
        raise BadRequestException("Enter the selected vehicle's volume in KL")

    hsd_amount = data.hsd_amount
    if hsd_amount is None:
        hsd_amount = round(data.hsd_ltr * data.hsd_rate, 2)

    report = TankerDailyReport(
        report_date=data.report_date,
        vehicle_id=data.vehicle_id,
        driver_id=data.driver_id,
        ul_point=data.ul_point,
        rtkm=data.rtkm,
        rate=data.rate,
        volume_kl=vehicle.volume_kl,
        rate_per_kl=data.rate_per_kl,
        pump=data.pump,
        hsd_ltr=data.hsd_ltr,
        hsd_rate=data.hsd_rate,
        hsd_amount=hsd_amount,
        khuraki=data.khuraki,
        created_by=user_id
    )
    calculate_freight(report)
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

def get_tanker_report_by_id(db: Session, report_id: int) -> TankerDailyReport:
    report = db.query(TankerDailyReport).filter(TankerDailyReport.id == report_id).first()
    if not report:
        raise NotFoundException("Tanker report entry not found")
    return report

def update_tanker_report(db: Session, report_id: int, data: TankerReportUpdate, user_id: int) -> TankerDailyReport:
    report = get_tanker_report_by_id(db, report_id)
    update_data = data.model_dump(exclude_unset=True)
    
    update_data.pop("freight", None)
    pricing_fields = {"rtkm", "rate", "rate_per_kl"}
    pricing_changed = bool(pricing_fields.intersection(update_data))
    vehicle_changed = "vehicle_id" in update_data and update_data["vehicle_id"] != report.vehicle_id

    if pricing_changed or vehicle_changed:
        if report.volume_kl is None:
            raise BadRequestException("Freight on historical reports is fixed")
        if any(update_data.get(field, getattr(report, field)) is None for field in pricing_fields):
            raise BadRequestException("RTKM and both rates are required for freight")
    if vehicle_changed:
        vehicle = db.get(Vehicle, update_data["vehicle_id"])
        if vehicle is None:
            raise NotFoundException("Specified vehicle not found")
        if vehicle.volume_kl is None:
            raise BadRequestException("Enter the selected vehicle's volume in KL first")
        report.volume_kl = vehicle.volume_kl

    for key, value in update_data.items():
        setattr(report, key, value)

    if pricing_changed or vehicle_changed:
        calculate_freight(report)
    if "hsd_ltr" in update_data or "hsd_rate" in update_data or "hsd_amount" in update_data:
        report.hsd_amount = round(report.hsd_ltr * report.hsd_rate, 2) if "hsd_amount" not in update_data else report.hsd_amount
        
    db.commit()
    db.refresh(report)
    
    audit = AuditLog(user_id=user_id, action="UPDATE_TANKER_REPORT", entity_type="tanker_report", entity_id=report.id)
    db.add(audit)
    db.commit()
    return report

def delete_tanker_report(db: Session, report_id: int, user_id: int) -> None:
    report = get_tanker_report_by_id(db, report_id)
    db.delete(report)
    db.commit()
    
    audit = AuditLog(user_id=user_id, action="DELETE_TANKER_REPORT", entity_type="tanker_report", entity_id=report_id)
    db.add(audit)
    db.commit()
