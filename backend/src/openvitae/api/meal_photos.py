"""Photos of meals, a strip of them with each meal on the Food screen. They're kept as resized
JPEGs without their metadata (see services.photos) and only go to the coach when you send one
to be read."""

import datetime as dt
import uuid
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select

from openvitae.api.common import get_owned
from openvitae.api.deps import AppSettings, CurrentUser, DbSession
from openvitae.api.food import MEALS, Meal
from openvitae.ids import uuid7
from openvitae.models import MealPhoto
from openvitae.services.photos import MAX_PHOTO_BYTES, BadPhoto, clean_jpeg, photo_path, remove
from openvitae.services.photos import store as store_photo

router = APIRouter(tags=["food"])


class MealPhotoOut(BaseModel):
    id: uuid.UUID
    date: dt.date
    meal: Meal
    width: int
    height: int
    created_at: dt.datetime


def _out(photo: MealPhoto) -> MealPhotoOut:
    return MealPhotoOut(
        id=photo.id,
        date=photo.local_date,
        meal=photo.meal,  # type: ignore[arg-type]
        width=photo.width,
        height=photo.height,
        created_at=photo.created_at,
    )


@router.get("/meal-photos")
def list_meal_photos(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[dt.date, Query()],
    end: Annotated[dt.date | None, Query()] = None,
) -> list[MealPhotoOut]:
    """The photos from ``start`` to ``end`` (one day when there's no end), by meal, oldest
    first."""
    end = end or start
    if (end - start).days > 400:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="At most 400 days")
    photos = db.scalars(
        select(MealPhoto)
        .where(MealPhoto.user_id == user.id, MealPhoto.local_date.between(start, end))
        .order_by(MealPhoto.local_date, MealPhoto.created_at)
    )
    return sorted(
        (_out(p) for p in photos), key=lambda p: (p.date, MEALS.index(p.meal), p.created_at)
    )


@router.post("/meal-photos", status_code=status.HTTP_201_CREATED)
def add_meal_photo(
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
    photo: Annotated[UploadFile, File(description="A JPEG, at most 3 MB")],
    date: Annotated[dt.date, Form()],
    meal: Annotated[Meal, Form()],
    id: Annotated[uuid.UUID | None, Form(description="To make a retry safe")] = None,
) -> MealPhotoOut:
    if id is not None and (existing := db.get(MealPhoto, id)) is not None:
        if existing.user_id != user.id:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Id already in use")
        return _out(existing)  # a retried request
    data = photo.file.read(MAX_PHOTO_BYTES + 1)
    try:
        cleaned = clean_jpeg(data)
    except BadPhoto as error:
        too_big = len(data) > MAX_PHOTO_BYTES
        code = (
            status.HTTP_413_CONTENT_TOO_LARGE if too_big else status.HTTP_415_UNSUPPORTED_MEDIA_TYPE
        )
        raise HTTPException(code, detail=str(error)) from None
    photo_id = id or uuid7()
    path = photo_path(user.id, date, photo_id)
    record = MealPhoto(
        id=photo_id,
        user_id=user.id,
        local_date=date,
        meal=meal,
        path=path,
        width=cleaned.width,
        height=cleaned.height,
        size=len(cleaned.data),
    )
    store_photo(settings.files_dir, path, cleaned.data)
    db.add(record)
    try:
        db.commit()
    except Exception:
        remove(settings.files_dir, path)
        raise
    return _out(record)


@router.get("/meal-photos/{photo_id}/image", response_class=FileResponse)
def meal_photo_image(
    photo_id: uuid.UUID, user: CurrentUser, db: DbSession, settings: AppSettings
) -> FileResponse:
    photo = get_owned(db, MealPhoto, photo_id, user)
    path = settings.files_dir / photo.path
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="The photo is missing from storage")
    return FileResponse(path, media_type="image/jpeg")


class MealPhotoUpdate(BaseModel):
    date: dt.date | None = None
    meal: Meal | None = None


@router.patch("/meal-photos/{photo_id}")
def update_meal_photo(
    photo_id: uuid.UUID, body: MealPhotoUpdate, user: CurrentUser, db: DbSession
) -> MealPhotoOut:
    """Move a photo to another meal or day."""
    photo = get_owned(db, MealPhoto, photo_id, user)
    if body.date is not None:
        photo.local_date = body.date
    if body.meal is not None:
        photo.meal = body.meal
    db.commit()
    return _out(photo)


@router.delete("/meal-photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_meal_photo(
    photo_id: uuid.UUID, user: CurrentUser, db: DbSession, settings: AppSettings
) -> None:
    photo = get_owned(db, MealPhoto, photo_id, user)
    path = photo.path
    db.delete(photo)
    db.commit()
    remove(settings.files_dir, path)
