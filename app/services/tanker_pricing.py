from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from app.core.exceptions import BadRequestException
from app.db.models.tanker_report import TankerRateMatrix


DEFAULT_BANDS = [
    {"category": "BFDZ", "min_kl": 12, "max_kl": 14, "rate": 3.808411},
    {"category": "BFDZ", "min_kl": 19, "max_kl": None, "rate": 2.974878},
    {"category": "FDZ", "min_kl": 12, "max_kl": 14, "rate": 145.090208},
    {"category": "FDZ", "min_kl": 18, "max_kl": None, "rate": 195.577599},
]


class TankerRateBand(BaseModel):
    category: Literal["BFDZ", "FDZ"]
    min_kl: float = Field(gt=0, allow_inf_nan=False)
    max_kl: float | None = Field(None, gt=0, allow_inf_nan=False)
    rate: float = Field(gt=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def validate_range(self):
        if self.max_kl is not None and self.max_kl < self.min_kl:
            raise ValueError("Maximum KL must be at least minimum KL")
        return self


def get_rate_bands(db: Session) -> list[dict]:
    matrix = db.get(TankerRateMatrix, 1)
    return matrix.bands if matrix else DEFAULT_BANDS


def save_rate_bands(db: Session, bands: list[TankerRateBand]) -> list[dict]:
    if not bands:
        raise BadRequestException("Add at least one rate band")
    for category in ("BFDZ", "FDZ"):
        ordered = sorted((band for band in bands if band.category == category), key=lambda band: band.min_kl)
        for previous, current in zip(ordered, ordered[1:]):
            if previous.max_kl is None or current.min_kl <= previous.max_kl:
                raise BadRequestException(f"{category} KL ranges must not overlap")
    saved = [band.model_dump() for band in bands]
    db.merge(TankerRateMatrix(id=1, bands=saved))
    db.commit()
    return saved


def kl_freight_rate(db: Session, volume_kl: float, rtkm: float) -> tuple[str, Decimal]:
    category = "BFDZ" if rtkm > 40 else "FDZ"
    for band in get_rate_bands(db):
        maximum = band["max_kl"]
        if band["category"] == category and band["min_kl"] <= volume_kl and (maximum is None or volume_kl <= maximum):
            return category, Decimal(str(band["rate"]))
    raise BadRequestException("No rate configured for this vehicle volume")


def freight_amount(quantity: float, rate: Decimal, distance: float = 1) -> Decimal:
    amount = Decimal(str(quantity)) * rate * Decimal(str(distance))
    return amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
