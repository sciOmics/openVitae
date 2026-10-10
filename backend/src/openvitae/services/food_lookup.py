"""Finding foods elsewhere: a packaged food or supplement by its barcode in Open Food Facts
(https://openfoodfacts.org), and generic foods by name in USDA FoodData Central
(https://fdc.nal.usda.gov). Only the barcode or the search is sent; what comes back is a food to
confirm, not saved."""

import json
import re
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

from openvitae import __version__

FIELDS = "code,product_name,brands,serving_size,serving_quantity,nutriments"
# What each nutrient is called there.
NUTRIENTS = {
    "calories": "energy-kcal",
    "protein_g": "proteins",
    "carbs_g": "carbohydrates",
    "fat_g": "fat",
    "fiber_g": "fiber",
}

GetJson = Callable[[str], dict[str, Any] | None]


class LookupFailed(Exception):
    """The service couldn't be reached or answered something unreadable."""


def get_json(url: str) -> dict[str, Any] | None:
    """The JSON at ``url``, or None when it isn't there (404)."""
    request = urllib.request.Request(
        url, headers={"User-Agent": f"openVitae/{__version__} (self-hosted fitness log)"}
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return None
        raise LookupFailed(f"answered {error.code}") from error
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise LookupFailed(f"couldn't be reached ({error})") from error


def _asking(service: str, get: GetJson, url: str) -> dict[str, Any] | None:
    try:
        return get(url)
    except LookupFailed as error:
        raise LookupFailed(f"{service} {error}") from error


def _number(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return round(number, 1) if number >= 0 else None


def _product(base_url: str, barcode: str, get: GetJson) -> dict[str, Any] | None:
    """What Open Food Facts knows about a barcode, or None."""
    url = f"{base_url.rstrip('/')}/api/v2/product/{barcode}.json?fields={FIELDS}"
    data = _asking("Open Food Facts", get, url)
    if not data or data.get("status") != 1 or not isinstance(data.get("product"), dict):
        return None
    return data["product"]


def _names(product: dict[str, Any], barcode: str) -> tuple[str, str]:
    """The product's name (or a stand-in) and its first brand."""
    name = (product.get("product_name") or "").strip()
    brand = (product.get("brands") or "").split(",")[0].strip()
    return name or f"Product {barcode}", brand


def look_up(base_url: str, barcode: str, get: GetJson = get_json) -> dict[str, Any] | None:
    """The food for a barcode, as the fields of a new food (per serving when the product says
    what a serving is, else per 100 g), or None when it isn't known."""
    product = _product(base_url, barcode, get)
    if product is None:
        return None
    nutriments = product.get("nutriments") or {}
    serving_g = _number(product.get("serving_quantity"))
    per_serving = serving_g and _number(nutriments.get("energy-kcal_serving")) is not None
    suffix = "_serving" if per_serving else "_100g"
    values = {key: _number(nutriments.get(f"{name}{suffix}")) for key, name in NUTRIENTS.items()}
    if values["calories"] is None:
        return None  # nothing to log with
    name, brand = _names(product, barcode)
    return {
        "name": name[:200],
        "brand": brand[:100] or None,
        "serving": ((product.get("serving_size") or "").strip() or "1 serving")[:50]
        if per_serving
        else "100 g",
        "serving_g": serving_g if per_serving else 100,
        **values,
        "barcode": barcode,
        "source": "openfoodfacts",
    }


# A serving as products put it: "2 capsules", "5 g", "1 scoop (30 g)".
SERVING = re.compile(r"^\s*(\d+(?:[.,]\d+)?)\s*([^\W\d_]{1,20})")


def look_up_supplement(
    base_url: str, barcode: str, get: GetJson = get_json
) -> dict[str, Any] | None:
    """The supplement for a barcode, as the fields of a new supplement: a dose of one serving
    ("2 capsules", "5 g"), with protein and calories per dose when the product has them. None
    when it isn't known."""
    product = _product(base_url, barcode, get)
    if product is None:
        return None
    name, brand = _names(product, barcode)
    serving_g = _number(product.get("serving_quantity"))
    match = SERVING.match(product.get("serving_size") or "")
    if match and float(match[1].replace(",", ".")) > 0:
        dose, unit = float(match[1].replace(",", ".")), match[2].lower()
    elif serving_g:
        dose, unit = serving_g, "g"
    else:
        dose, unit = 1.0, "serving"
    nutriments = product.get("nutriments") or {}

    def per_dose(nutrient: str) -> float | None:
        value = _number(nutriments.get(f"{nutrient}_serving"))
        per_100g = _number(nutriments.get(f"{nutrient}_100g"))
        if value is None and per_100g is not None and serving_g:
            value = round(per_100g * serving_g / 100, 1)
        return value

    return {
        "name": (f"{name} ({brand})" if brand else name)[:100],
        "dose": dose,
        "unit": unit,
        "protein_g": per_dose("proteins"),
        "calories": per_dose("energy-kcal"),
        "barcode": barcode,
    }


# FoodData Central's nutrient numbers, and the generic kinds of food it's searched for (packaged
# foods come by barcode).
USDA_NUTRIENTS = {
    "calories": 1008,
    "protein_g": 1003,
    "carbs_g": 1005,
    "fat_g": 1004,
    "fiber_g": 1079,
}
USDA_ENERGY_KJ = 1062
USDA_KINDS = "Foundation,SR Legacy,Survey (FNDDS)"


def search_usda(
    base_url: str, api_key: str, query: str, get: GetJson = get_json
) -> list[dict[str, Any]]:
    """Generic foods matching ``query``, as the fields of new foods, per 100 g."""
    params = urllib.parse.urlencode(
        {"query": query, "dataType": USDA_KINDS, "pageSize": 15, "api_key": api_key}
    )
    data = _asking("USDA FoodData Central", get, f"{base_url.rstrip('/')}/foods/search?{params}")
    data = data or {}
    found = []
    for item in data.get("foods") or []:
        values: dict[int, float] = {}
        for nutrient in item.get("foodNutrients") or []:
            number = _number(nutrient.get("value"))
            if isinstance(nutrient.get("nutrientId"), int) and number is not None:
                values[nutrient["nutrientId"]] = number
        calories = values.get(USDA_NUTRIENTS["calories"])
        if calories is None and USDA_ENERGY_KJ in values:
            calories = round(values[USDA_ENERGY_KJ] / 4.184, 1)
        name = str(item.get("description") or "").strip()
        if calories is None or not name:
            continue
        found.append(
            {
                "name": name[:1].upper() + name[1:200].lower() if name.isupper() else name[:200],
                "brand": None,
                "serving": "100 g",
                "serving_g": 100,
                "calories": calories,
                **{
                    key: values.get(number)
                    for key, number in USDA_NUTRIENTS.items()
                    if key != "calories"
                },
                "source": "usda",
            }
        )
    return found
