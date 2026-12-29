from datetime import date, datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

class TankerReportBase(BaseModel):
    report_date: date
    vehicle_id: int
    driver_id: Optional[int] = None
    ul_point: str = Field('', max_length=311)
    rtkm: float = Field(0.0, ge=0, allow_inf_nan=False)
    rate: float = Field(0.0, ge=0, allow_inf_nan=False)
    freight: Optional[float] = None
    pump: Optional[str] = None
    hsd_ltr: float = 0.0
    hsd_rate: float = 0.0
    hsd_amount: Optional[float] = None
    khuraki: float = 0.0

class TankerReportCreate(TankerReportBase):
    loading_point_id: Optional[int] = Field(None, gt=0)
    unloading_point_id: Optional[int] = Field(None, gt=0)
    report_date: date = Field(default_factory=date.today)
    volume_kl: Optional[float] = Field(None, gt=0, allow_inf_nan=False)
    rate_per_kl: Optional[float] = Field(None, ge=0, allow_inf_nan=False)
    tonnage: Optional[float] = Field(None, gt=0, allow_inf_nan=False)

class TankerReportUpdate(BaseModel):
    loading_point_id: Optional[int] = Field(None, gt=0)
    unloading_point_id: Optional[int] = Field(None, gt=0)
    volume_kl: Optional[float] = Field(None, gt=0, allow_inf_nan=False)
    tonnage: Optional[float] = Field(None, gt=0, allow_inf_nan=False)
    report_date: Optional[date] = None
    vehicle_id: Optional[int] = None
    driver_id: Optional[int] = None
    ul_point: Optional[str] = None
    rtkm: Optional[float] = Field(None, ge=0, allow_inf_nan=False)
    rate: Optional[float] = Field(None, ge=0, allow_inf_nan=False)
    rate_per_kl: Optional[float] = Field(None, ge=0, allow_inf_nan=False)
    freight: Optional[float] = None
    pump: Optional[str] = None
    hsd_ltr: Optional[float] = None
    hsd_rate: Optional[float] = None
    hsd_amount: Optional[float] = None
    khuraki: Optional[float] = None

class TankerReportResponse(TankerReportBase):
    id: int
    volume_kl: Optional[float] = None
    rate_per_kl: Optional[float] = None
    bfdz: Optional[float] = None
    fdz: Optional[float] = None
    tonnage: Optional[float] = None
    freight: float
    hsd_amount: float
    created_by: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    vehicle_number: Optional[str] = None
    driver_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class TankerEditDecision(BaseModel):
    decision: Literal["approve", "reject"]


class TankerEditRequestResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    report_id: int
    requested_by: Optional[int]
    reviewed_by: Optional[int]
    changes: dict
    status: str
    created_at: datetime
    reviewed_at: Optional[datetime]
