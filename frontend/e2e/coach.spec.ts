import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createActivity, listMeasurements, listPlanned, setUpCoach } from "./support/api";
import { localDate } from "./support/dates";
import { expect, test } from "./support/fixtures";
import { expectNoModal, expectToast, openMore, selectOption } from "./support/ui";

type Part = { type: string; text?: string; image_url?: { url: string } };
type ChatRequest = {
  tools?: { function: { name: string } }[];
  tool_choice?: { function?: { name: string } } | string;
  messages: { role: string; content: string | Part[] | null }[];
};

/** What the stand-in model "reads" from any photo, by what it's asked to fill in. */
const PHOTO_FORMS: Record<string, object> = {
  fill_in_food: {
    name: "Oat bar",
    brand: "Hillside",
    serving: "1 bar (40 g)",
    serving_g: 40,
    calories: 172,
    protein_g: 4.2,
    carbs_g: 26.5,
    fat_g: 6.1,
  },
  estimate_meal: {
    name: "Chicken, rice and broccoli",
    calories: 640,
    protein_g: 48,
    carbs_g: 71.5,
    fat_g: 14.2,
    fiber_g: 6,
  },
  fill_in_supplement: { name: "Magnesium glycinate", dose: 2, unit: "capsules" },
};

/** The workout the stand-in model drafts: two exercises from the starter library, one not in it. */
const WORKOUT_FORM = {
  name: "Upper, dumbbells",
  summary: "Presses and hangs.",
  exercises: [
    { exercise: "Dumbbell bench press", sets: 3, reps: 10, weight: 20, note: "Pause at the bottom" },
    { exercise: "Dead hang", sets: 2, seconds: 40 },
    { exercise: "Moon press", sets: 3, reps: 8 },
  ],
};

// A photo to send: one grey pixel.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/** What the stand-in model "reads" from any note. */
const NOTE_FORM = {
  workout: {
    title: "Upper",
    sets: [
      { exercise: "Bench press", sets: 3, reps: 8, weight: 135, unit: "lb" },
      { exercise: "Zercher squat", sets: 2, reps: 5, weight: 60, unit: "kg" },
    ],
  },
  activities: [{ type: "bike", minutes: 20, rpe: 3 }],
  measurements: [{ metric: "body_weight", value: 162.4, unit: "lb" }],
};

/**
 * A stand-in for an OpenAI-compatible model on this computer: it asks for the weekly report,
 * then answers; a request without tools (the connection test) just gets "Ready."
 */
async function fakeModel(
  plan: object = { workouts: [] },
): Promise<{ server: Server; url: string; requests: ChatRequest[] }> {
  const requests: ChatRequest[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const chat = JSON.parse(body) as ChatRequest;
      requests.push(chat);
      const looked = chat.messages.some((m) => m.role === "tool");
      const forced = typeof chat.tool_choice === "object" ? chat.tool_choice.function?.name : undefined;
      const form =
        forced === "propose_log"
          ? NOTE_FORM
          : forced === "propose_plan"
            ? plan
            : forced === "propose_workout"
              ? WORKOUT_FORM
              : (forced && PHOTO_FORMS[forced]) || null;
      const message = form
        ? {
            role: "assistant",
            content: null,
            tool_calls: [{ id: "f1", type: "function", function: { name: forced, arguments: JSON.stringify(form) } }],
          }
        : !chat.tools
        ? { role: "assistant", content: "Ready." }
        : looked
          ? { role: "assistant", content: "You ran 8.0 km this week, all of it easy." }
          : {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "c1", type: "function", function: { name: "weekly_report", arguments: "{}" } }],
            };
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ choices: [{ message }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}/v1`, requests };
}

test("coach: set up with a model on the network, then asked about the week", async ({ page }) => {
  const model = await fakeModel();
  try {
    await createActivity(page.request, {
      type: "run",
      date: localDate(0),
      distance_m: 8000,
      duration_s: 2700,
      rpe: 3,
      extra: {},
    });
    await page.goto("/");
    await openMore(page, "Coach");
    await page.getByRole("link", { name: "Set it up in Settings" }).click();

    const card = page.locator(".mantine-Card-root", { hasText: "What it may look at" });
    await card.getByLabel("Address").fill(model.url);
    await card.getByLabel("Model name").fill("fake-model");
    // A new coach asks about every kind of data; the journal it may never see.
    await expect(card.getByRole("group", { name: "Training" }).getByRole("radio", { name: "Ask" })).toBeChecked();
    await card.getByRole("group", { name: "Journal and symptoms" }).getByText("Never").click();
    await card.getByRole("button", { name: "Save coach" }).click();
    await expectToast(page, "Coach saved");
    await card.getByRole("button", { name: "Test" }).click();
    await expect(card.getByText("Ready.")).toBeVisible();
    // From the keyboard: at phone size the fixed header and tab bar can cover a switch. By the
    // start of its name: WebKit counts a switch's description in it, and the Coach switch under
    // "What you use" is described as "Questions, weekly reviews…".
    const weeklyReview = card.getByRole("switch", { name: /^Weekly review/ });
    await weeklyReview.focus();
    await page.keyboard.press("Space");
    await card.getByRole("button", { name: "Save coach" }).click();
    await expectToast(page, "Coach saved");
    await page.reload();
    await expect(weeklyReview).toBeChecked();

    await openMore(page, "Coach");
    await page.getByLabel("Your question").fill("How was my week?");
    await page.keyboard.press("Enter");
    // It stops to ask before looking at training; allowed always, it isn't asked again.
    const approval = page.getByRole("group", { name: "May the coach look at your training?" });
    await expect(approval).toContainText("To answer, the coach wants to look at your training");
    await approval.getByRole("button", { name: "Always allow" }).click();
    await expect(page.getByText("You ran 8.0 km this week, all of it easy.")).toBeVisible();
    await expect(approval).toHaveCount(0);
    await expect(page.getByText("Looked at a weekly report")).toBeVisible();
    await page.getByRole("button", { name: "Show what was sent" }).click();
    await expect(page.locator("pre", { hasText: "run_distance_m" })).toBeVisible();

    // The model got the instructions and only the tools for what it may see (never symptoms,
    // here), and the connection test sent nothing from the log.
    const asked = model.requests.find((r) => r.tools)!;
    expect(asked.messages[0].content).toContain("You are the coach in openVitae");
    const tools = asked.tools!.map((t) => t.function.name);
    expect(tools).toContain("weekly_report");
    expect(tools).not.toContain("list_symptoms");
    expect(model.requests[0].messages.map((m) => m.content)).toEqual([
      "Reply with one short sentence.",
      "Say that you're ready.",
    ]);

    // Training is now always allowed; the journal stays never.
    await openMore(page, "Settings");
    await page.getByRole("main").getByRole("link", { name: /^Coach/ }).click();
    await expect(card.getByRole("group", { name: "Training" }).getByRole("radio", { name: "Always" })).toBeChecked();
    await expect(
      card.getByRole("group", { name: "Journal and symptoms" }).getByRole("radio", { name: "Never" }),
    ).toBeChecked();
  } finally {
    model.server.close();
  }
});

test("coach: a note read into a workout, a ride and a weigh-in, checked, then logged", async ({ page }) => {
  const model = await fakeModel();
  try {
    await setUpCoach(page.request, {
      provider: "openai",
      base_url: model.url,
      model: "fake-model",
      shared: ["profile", "training", "body", "plans"],
      ask: [],
      weekly_review: false,
    });
    await page.goto("/coach");
    await page.getByRole("button", { name: "Log a note" }).click();
    const dialog = page.getByRole("dialog", { name: "Log from a note" });
    await dialog
      .getByLabel("What did you do?")
      .fill("Bench 3x8 @ 135, zercher squats 2x5 @ 60 kg, then 20 min easy bike. Weighed 162.4 lb");
    await dialog.getByRole("button", { name: "Read it" }).click();

    await expect(dialog.getByText("Bench press: 8 × 135 lb, 3 sets")).toBeVisible();
    await expect(dialog.getByText("Bike ride · 20m · effort 3")).toBeVisible();
    await expect(dialog.getByText(/Body weight: 73\.7 kg/)).toBeVisible();
    await expect(dialog.getByText("Zercher squat isn't in your exercise library: pick the exercise.")).toBeVisible();
    // Nothing is saved until the squat has an exercise from the library.
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await selectOption(page, dialog.getByRole("combobox", { name: /Zercher squat/ }), "Back squat");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expectToast(page, "Logged");
    await expect(dialog).toBeHidden();

    const logged = await page.request.get("/api/v1/activities");
    const types = ((await logged.json()) as { type: string }[]).map((a) => a.type).sort();
    expect(types).toEqual(["bike", "strength"]);
    const weights = await listMeasurements(page.request, "body_weight");
    expect(weights.map((w) => Math.round(w.value * 10) / 10)).toEqual([73.7]);
  } finally {
    model.server.close();
  }
});

test("coach: a draft of the next weeks, picked from, then planned", async ({ page }) => {
  const model = await fakeModel({
    summary: "Two runs building to a long one, with strength in between.",
    workouts: [
      { date: localDate(1), type: "run", title: "Easy run", distance: 8, time_of_day: "morning" },
      { date: localDate(3), type: "strength", title: "Strength" },
      { date: localDate(6), type: "run", title: "Long run", distance: 13.3, notes: "Keep it easy" },
    ],
  });
  try {
    await setUpCoach(page.request, {
      provider: "openai",
      base_url: model.url,
      model: "fake-model",
      shared: ["training", "plans"],
      ask: [],
      weekly_review: false,
    });
    await page.goto("/plan");
    await page.getByRole("button", { name: "Draft" }).click();
    const dialog = page.getByRole("dialog", { name: "Draft with the coach" });
    await dialog.getByLabel("What should it plan?").fill("Two runs and a strength session this week");
    await dialog.getByRole("button", { name: "Draft it" }).click();

    await expect(dialog.getByText("Two runs building to a long one")).toBeVisible();
    await expect(dialog.getByText("Run: Long run · 13.3 km")).toBeVisible();
    await dialog.getByRole("checkbox", { name: /Strength training: Strength/ }).uncheck();
    await dialog.getByRole("button", { name: "Add 2 to the plan" }).click();
    await expectToast(page, "2 workouts added to the plan");
    await expect(dialog).toBeHidden();

    const planned = await listPlanned(page.request);
    expect(planned.map((p) => [p.date, p.title, p.target_distance_m])).toEqual([
      [localDate(1), "Easy run", 8000],
      [localDate(6), "Long run", 13300],
    ]);
    // The model saw recent training and what's planned, and only the request as the question.
    const asked = model.requests.find((r) => typeof r.tool_choice === "object")!;
    expect(asked.messages[0].content).toContain("Recent training, a week at a time");
    expect(asked.messages[1].content).toBe("Two runs and a strength session this week");
  } finally {
    model.server.close();
  }
});

test("coach: a workout drafted, kept as a template, and another started now", async ({ page }) => {
  const model = await fakeModel();
  try {
    await setUpCoach(page.request, {
      provider: "openai",
      base_url: model.url,
      model: "fake-model",
      shared: ["training"],
      ask: [],
      weekly_review: false,
    });
    await page.goto("/workouts");
    await page.getByRole("button", { name: "Ask the coach" }).click();
    const dialog = page.getByRole("dialog", { name: "A workout from the coach" });
    await dialog.getByLabel("What kind of workout?").fill("Upper body with dumbbells");
    await dialog.getByRole("button", { name: "Draft it" }).click();

    await expect(dialog.getByText("Presses and hangs.")).toBeVisible();
    const exercises = dialog.getByRole("list", { name: "Exercises" });
    await expect(exercises.getByRole("listitem").nth(0)).toContainText("Dumbbell bench press · 3 sets of 10 × 20 kg each");
    await expect(exercises.getByRole("listitem").nth(0)).toContainText("Pause at the bottom");
    await expect(exercises.getByRole("listitem").nth(1)).toContainText("Dead hang · 2 sets of 0:40");
    await expect(dialog.getByText("Left out Moon press: it isn't in your exercise library.")).toBeVisible();
    await dialog.getByLabel("Name").fill("Coach upper");
    await dialog.getByRole("button", { name: "Save as template" }).click();
    await expectToast(page, "Coach upper saved");
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Coach upper", { exact: true })).toBeVisible();

    // Another, started at once without keeping it.
    await page.getByRole("button", { name: "Ask the coach" }).click();
    await dialog.getByLabel("What kind of workout?").fill("The same again");
    await dialog.getByRole("button", { name: "Draft it" }).click();
    await dialog.getByRole("button", { name: "Start now" }).click();
    await expect(page).toHaveURL(/\/workouts\/session$/);
    await expect(page.getByRole("heading", { name: "Upper, dumbbells" })).toBeVisible();
    await expect(page.getByText("Pause at the bottom")).toBeVisible();

    // The model saw the library, and only the request as the question.
    const asked = model.requests.find((r) => typeof r.tool_choice === "object")!;
    expect(asked.messages[0].content).toContain("Exercise library (name: counted in; load):");
    expect(asked.messages[1].content).toBe("Upper body with dumbbells");
  } finally {
    model.server.close();
  }
});

test("coach: photos of a label and of a meal fill in food to check, and so does a supplement label", async ({
  page,
}) => {
  const model = await fakeModel();
  try {
    await setUpCoach(page.request, {
      provider: "openai",
      base_url: model.url,
      model: "fake-model",
      shared: ["profile"],
      ask: [],
      weekly_review: false,
    });
    await page.goto("/food");
    await page.getByRole("button", { name: "Add to snacks" }).click();
    const add = page.getByRole("dialog", { name: "Add food" });
    await add.getByText("New", { exact: true }).click();
    await expect(add.getByText("The photo goes to fake-model, and isn't kept.")).toBeVisible();
    const label = page.waitForEvent("filechooser");
    await add.getByRole("button", { name: "Read a label" }).click();
    await (await label).setFiles({ name: "label.png", mimeType: "image/png", buffer: PNG });
    await expect(add.getByLabel("Name")).toHaveValue("Oat bar");
    await expect(add.getByLabel("Serving")).toHaveValue("1 bar (40 g)");
    await expect(add.getByLabel("Carbs")).toHaveValue("26.5 g");
    await expect(add.getByText(/Read from the label by your coach's model/)).toBeVisible();
    await add.getByRole("button", { name: "Save and add" }).click();
    await expect(page.getByRole("region", { name: "Snacks" })).toContainText("Oat bar");

    // A meal, estimated from a photo with a word about it.
    await page.getByRole("button", { name: "Add to dinner" }).click();
    await add.getByText("Quick", { exact: true }).click();
    await add.getByLabel("About the meal").fill("cooked in olive oil");
    const meal = page.waitForEvent("filechooser");
    await add.getByRole("button", { name: "Estimate from a photo" }).click();
    await (await meal).setFiles({ name: "dinner.png", mimeType: "image/png", buffer: PNG });
    await expect(add.getByLabel("Name")).toHaveValue("Chicken, rice and broccoli");
    await add.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("region", { name: "Dinner" })).toContainText("640");

    // The model got the photo, made into a small JPEG on the phone, and the word about it.
    const sent = model.requests.find(
      (r) => typeof r.tool_choice === "object" && r.tool_choice.function?.name === "estimate_meal",
    )!;
    const [text, image] = sent.messages[1].content as Part[];
    expect(text.text).toBe("Estimate this meal.\nThe person adds: cooked in olive oil");
    expect(image.image_url!.url).toMatch(/^data:image\/jpeg;base64,/);

    await page.goto("/supplements");
    await page.getByRole("button", { name: "Add supplement" }).click();
    const form = page.getByRole("dialog", { name: "Add supplement" });
    const bottle = page.waitForEvent("filechooser");
    await form.getByRole("button", { name: "Read the label" }).click();
    await (await bottle).setFiles({ name: "bottle.png", mimeType: "image/png", buffer: PNG });
    await expect(form.getByLabel("Name", { exact: true })).toHaveValue("Magnesium glycinate");
    await expect(form.getByLabel("Usual dose")).toHaveValue("2");
    await form.getByRole("button", { name: "Save" }).click();
    await expectNoModal(page);
    await expect(page.getByText("Magnesium glycinate", { exact: true })).toBeVisible();
  } finally {
    model.server.close();
  }
});
