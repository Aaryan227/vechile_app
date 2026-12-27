from typing import List, Optional
from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.db.models.user import User
from app.core.dependencies import get_current_master, get_current_user
from app.core.exceptions import BadRequestException
from app.db.models.route_point import RoutePair, RoutePoint
from app.schemas.route_point import RoutePointCreate, RoutePointUpdate, RoutePointResponse
from app.services import route_point_service

router = APIRouter(prefix="/route-points", tags=["Route & Loading Points"])


class RoutePairInput(BaseModel):
    loading_id: int = Field(gt=0)
    unloading_id: int = Field(gt=0)
    rtkm: float = Field(gt=0, allow_inf_nan=False)


@router.get("/pairs", response_model=List[RoutePairInput])
def list_route_pairs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_master),
):
    return db.query(RoutePair).all()


@router.put("/pairs", response_model=RoutePairInput)
def save_route_pair(
    data: RoutePairInput,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_master),
):
    loading = db.get(RoutePoint, data.loading_id)
    unloading = db.get(RoutePoint, data.unloading_id)
    if loading is None or loading.point_type not in {"LOADING", "BOTH"}:
        raise BadRequestException("Select a valid loading point")
    if unloading is None or unloading.point_type not in {"UNLOADING", "BOTH"}:
        raise BadRequestException("Select a valid unloading point")
    db.merge(RoutePair(**data.model_dump()))
    db.commit()
    return data

@router.get("", response_model=List[RoutePointResponse])
def list_route_points(
    point_type: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    points = route_point_service.get_route_points(db, point_type=point_type)
    return [RoutePointResponse.model_validate(p) for p in points]

@router.post("", response_model=RoutePointResponse, status_code=status.HTTP_201_CREATED)
def create_or_update_route_point(
    data: RoutePointCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    point = route_point_service.get_or_create_route_point(db, data)
    return RoutePointResponse.model_validate(point)

@router.patch("/{point_id}", response_model=RoutePointResponse)
def update_route_point(
    point_id: int,
    data: RoutePointUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    point = route_point_service.update_route_point(db, point_id, data)
    return RoutePointResponse.model_validate(point)
