# Food

**More → Food** logs what you eat, meal by meal, against daily targets for calories and macronutrients. It's optional: nothing else in openVitae needs it, though the energy balance gets much better with it.

<img src="images/food.png" width="300" alt="A day of food: totals against targets, then breakfast and lunch">

The arrows at the top move between days. Each meal (breakfast, lunch, dinner and snacks) lists what you had with its calories. Tap an entry to change how many servings you had or which meal it was, or to remove it.

### The same again

- **An empty meal you had the day before** shows **Same as yesterday**, with what was in it: one tap logs it all again, with the same servings and numbers.
- **A meal's ⋯ menu** can copy that meal from the day before at any time, or **Save as a meal…**: its foods are kept together under a name, such as "Usual breakfast", to add again in one go from **Meals** (below).

## Adding food

**Add**, or the **+** on a meal, opens a dialog with five ways in:

<img src="images/add-food.png" width="300" alt="The Add food dialog on its New tab">

- **Recent:** the foods you've logged most over the last 60 days, with the servings you had last time. Usually the quickest.
- **Search:** your own foods by name or brand. When none match, **Search USDA FoodData Central** looks the words up among generic foods (rice, apples, chicken breast and so on), per 100 g. Only your search words are sent. Picking a result fills in a new food for you to check.
- **Meals:** your saved meals. Tap one to pick all its foods; take off any you didn't have today. The trash can deletes a saved meal (what you logged with it stays).
- **New:** a food you'll have again: its name, brand, what one serving is ("1 cup", "1 bar", "100 g") and the numbers for one serving. It's kept for next time.
- **Quick:** a one-off entry with a name and its numbers, kept nowhere else.

Tap foods to pick them: several at once if you like, from any tab. They gather at the top, each with its servings (tap **×** to take one off), with the total, and **Add** logs them all to the meal. Tapping a picked food again takes it off. A new food or a quick entry made while others are picked joins them. The numbers are copied into each entry, so editing or deleting a food later never changes what you already logged.

<img src="images/add-several.png" width="300" alt="Two recent foods picked, with their servings and the total, ready to add">

Without a connection, foods from **Recent** and **Search** (the ones kept on your phone) and **Quick** entries are kept on the phone and sent later; they're listed under the day until then. New foods need a connection.

### Barcodes

**Scan a barcode**, at the top of Add food (from Food or from Home), uses the camera. On the **New** tab you can also type a packet's barcode and tap **Look up**. A barcode you've saved before finds your own food, ready to add. One that isn't known anywhere opens the New tab with its barcode filled in. Otherwise only the barcode is sent to Open Food Facts, and what it knows fills in the new food: per serving when the packet says what a serving is, per 100 g otherwise. Always check it against the packet before saving.

Scanning works in current browsers on iPhone and Android, including on phones without Google's services. The first scan loads the barcode reader, which takes a moment.

### From a photo

With the [coach](coach.md) set up with a model that takes images, two more buttons appear:

- **Read a label** (New): photograph the nutrition label, and the model fills in the new food.
- **Estimate from a photo** (Quick): photograph your meal, and the model names it and estimates its numbers. Add a few words about anything the photo won't show, such as "cooked in butter" or "half the plate".

The photo is shrunk on your phone and sent only to your coach's model, and it isn't kept. Nothing is saved until you check the numbers and tap Save or Add.

## Photos of your meals

The camera button beside each meal adds a photo of it: take one, or choose one from your library. Its photos show in a row under the meal; tap one to see it large, move it to another meal, or delete it.

Each photo is made smaller on your phone (1600 pixels on its longer side) before it's sent, and the server keeps it without the details a camera writes into a photo, such as where it was taken. Photos need a connection to be saved. They aren't sent to the coach; to have the coach estimate a meal from a photo, use **Estimate from a photo** above.

## Recipes

<img src="images/recipe.png" width="300" alt="A recipe: its servings, ingredients and what one serving comes to">

**Food → Recipes** is for dishes you make: a recipe adds up its ingredients and divides by the servings it makes.

- Ingredients come from your foods, by the serving or in grams when a serving's weight is known. **Something else** adds an ingredient with just a name and its numbers.
- A recipe can go into another recipe, such as a sauce into a lasagne.
- You log a recipe like any food, by the serving. Search finds it, marked "recipe".
- When you change a food, the recipes with it in them follow. What you've already logged keeps its numbers.

## Targets and totals

**Targets** sets your daily calories, protein, carbohydrate and fat; the bars at the top fill toward them. The day's totals also count:

- supplements with nutrition, such as protein shakes, in proportion to the amount taken;
- fuel taken during the day's activities (gels on a long run, say).

## Energy balance

<img src="images/energy-balance.png" width="300" alt="Energy balance: an estimate of what you burn, and eaten and burned per week">

**Food → Energy balance** compares what you eat with what your watch says you burn, week by week, alongside your weight trend.

Its headline is an estimate of what you actually burn a day, worked out from the last four weeks: your average intake, adjusted by how your weight trend moved (a kilogram is roughly 7,700 kcal). It needs food logged on at least 21 of the last 28 days, and weigh-ins on at least 4 of them, and it tells you which is missing. Log whole days: days with nothing logged are left out, but a half-logged day looks like a day you barely ate.

A watch's estimate of what you burn can be well off, so the two numbers often differ. Over a few weeks, the estimate from your own intake and weight is usually the more useful one for setting your calorie target.
