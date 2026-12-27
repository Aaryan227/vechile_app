from decimal import Decimal, ROUND_HALF_UP

from app.core.exceptions import BadRequestException


def kl_freight_rate(volume_kl: float, rtkm: float) -> tuple[str, Decimal]:
    """Return the applicable freight category and configured rate."""
    if rtkm <= 40:
        if 12 <= volume_kl <= 14:
            return "BFDZ", Decimal("3.808411")
        if volume_kl >= 19:
            return "BFDZ", Decimal("2.974878")
    else:
        if 12 <= volume_kl <= 14:
            return "FDZ", Decimal("145.090208")
        if volume_kl >= 18:
            return "FDZ", Decimal("195.577599")
    raise BadRequestException("No rate configured for this vehicle volume")


def freight_amount(quantity: float, rate: Decimal, distance: float = 1) -> Decimal:
    amount = Decimal(str(quantity)) * rate * Decimal(str(distance))
    return amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
