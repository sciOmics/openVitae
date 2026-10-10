"""Photos read by the coach's model: a nutrition label into a new food, a supplement label into a
new supplement, and a meal into an estimate to log. A photo goes to the model only when the
person sends it, and isn't kept; what comes back is filled in for them to check."""

from dataclasses import dataclass
from typing import Any

NUMBER: dict[str, Any] = {"type": ["number", "null"]}
NEVER_GUESS = "Leave out what the label doesn't show; never make numbers up."


@dataclass(frozen=True)
class PhotoReader:
    tool: str
    description: str
    system: str
    ask: str  # sent with the photo, before anything the person adds
    schema: dict[str, Any]

    def prompt(self, note: str | None) -> str:
        note = (note or "").strip()
        return f"{self.ask}\nThe person adds: {note}" if note else self.ask


FOOD_LABEL = PhotoReader(
    tool="fill_in_food",
    description="The food on the label, with its nutrition for one serving.",
    system=(
        "You read nutrition labels from photos for a food log, to fill in a new food. Use only "
        "what the photo shows: the product's name and brand when it shows them; what one "
        'serving is, as the label puts it ("2/3 cup (55 g)"), and its weight in grams when '
        "given; and for one serving the energy in kcal and the protein, carbohydrates, fat and "
        'fibre in grams. When the label gives values per 100 g only, the serving is "100 g" '
        "and weighs 100 grams. When energy is only in kJ, divide it by 4.184. " + NEVER_GUESS
    ),
    ask="Read this nutrition label.",
    schema={
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "description": "The product's name, or what it is when the photo doesn't say",
            },
            "brand": {"type": ["string", "null"]},
            "serving": {"type": "string", "description": "One serving, as the label puts it"},
            "serving_g": {**NUMBER, "description": "The serving's weight in grams"},
            "calories": {"type": "number", "description": "kcal in a serving"},
            "protein_g": NUMBER,
            "carbs_g": NUMBER,
            "fat_g": NUMBER,
            "fiber_g": NUMBER,
        },
        "required": ["name", "serving", "calories"],
    },
)

SUPPLEMENT_LABEL = PhotoReader(
    tool="fill_in_supplement",
    description="The supplement on the label, with its serving as the usual dose.",
    system=(
        'You read supplement labels ("Supplement Facts") from photos for a supplement log, to '
        "fill in a new supplement. Use only what the photo shows: the product's name and brand "
        "when it shows them; its serving as an amount and a unit (5 g, 2 capsules, 1 scoop, "
        "10 ml); and for one serving the protein in grams and the energy in kcal, when the label "
        "gives them. " + NEVER_GUESS
    ),
    ask="Read this supplement label.",
    schema={
        "type": "object",
        "properties": {
            "name": {"type": "string", "description": "The product's name"},
            "brand": {"type": ["string", "null"]},
            "dose": {"type": "number", "description": "The amount in a serving"},
            "unit": {"type": "string", "description": "g, mg, capsules, tablets, scoop, ml…"},
            "protein_g": {**NUMBER, "description": "Protein in a serving"},
            "calories": {**NUMBER, "description": "kcal in a serving"},
        },
        "required": ["name", "dose", "unit"],
    },
)

MEAL = PhotoReader(
    tool="estimate_meal",
    description="What the meal is, and its nutrition all together.",
    system=(
        "You estimate the nutrition of a meal from a photo, for a food log. Name it briefly "
        '("Chicken, rice and broccoli"), and estimate the energy in kcal and the protein, '
        "carbohydrates, fat and fibre in grams of everything in the photo together, from "
        "typical portions of what you see and anything the person says about it. It's an "
        "estimate they'll check, so give your best single numbers."
    ),
    ask="Estimate this meal.",
    schema={
        "type": "object",
        "properties": {
            "name": {"type": "string", "description": "A short name for the meal"},
            "calories": {"type": "number", "description": "kcal, all together"},
            "protein_g": NUMBER,
            "carbs_g": NUMBER,
            "fat_g": NUMBER,
            "fiber_g": NUMBER,
        },
        "required": ["name", "calories"],
    },
)

NUTRIENTS = ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g")


def _text(value: Any, limit: int) -> str | None:
    text = str(value).strip() if isinstance(value, str | int | float) else ""
    return text[:limit] or None


def _amount(value: Any) -> float | None:
    """A number from the model, or None for anything else (or less than nothing)."""
    if isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return round(number, 1) if 0 <= number < float("inf") else None


def as_food(form: dict[str, Any]) -> dict[str, Any]:
    """The fields of a new food, from a label."""
    serving_g = _amount(form.get("serving_g"))
    return {
        "name": _text(form.get("name"), 200) or "Food from a label",
        "brand": _text(form.get("brand"), 100),
        "serving": _text(form.get("serving"), 50) or "1 serving",
        "serving_g": serving_g or None,
        **{name: _amount(form.get(name)) for name in NUTRIENTS},
    }


def as_supplement(form: dict[str, Any]) -> dict[str, Any]:
    """The fields of a new supplement, from a label: a dose of one serving."""
    name = _text(form.get("name"), 100) or "Supplement from a label"
    brand = _text(form.get("brand"), 100)
    return {
        "name": (f"{name} ({brand})" if brand and brand.lower() not in name.lower() else name)[
            :100
        ],
        "dose": _amount(form.get("dose")) or 1,
        "unit": _text(form.get("unit"), 20) or "serving",
        "protein_g": _amount(form.get("protein_g")),
        "calories": _amount(form.get("calories")),
    }


def as_meal(form: dict[str, Any]) -> dict[str, Any]:
    """A meal to log once, from a photo of it."""
    return {
        "name": _text(form.get("name"), 200) or "Meal from a photo",
        **{name: _amount(form.get(name)) for name in NUTRIENTS},
    }
