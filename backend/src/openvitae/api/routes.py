from fastapi import APIRouter

from openvitae.api import (
    activities,
    auth,
    catalog,
    charts,
    coach,
    connections,
    data,
    exercises,
    food,
    fuel,
    fuel_taken,
    gear,
    goals,
    health,
    insights,
    measurements,
    notifications,
    planning,
    profile,
    recipes,
    recordings,
    records,
    supplements,
    symptoms,
    templates,
    tokens,
    two_factor,
    workouts,
)

v1_router = APIRouter(prefix="/v1")
for module in (
    auth,
    two_factor,
    tokens,
    profile,
    catalog,
    activities,
    recordings,
    records,
    gear,
    measurements,
    exercises,
    templates,
    workouts,
    supplements,
    food,
    recipes,
    fuel,
    fuel_taken,
    symptoms,
    planning,
    goals,
    insights,
    charts,
    coach,
    connections,
    notifications,
    data,
):
    v1_router.include_router(module.router)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(v1_router)
