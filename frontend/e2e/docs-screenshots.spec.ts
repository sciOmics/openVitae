/**
 * The user guide's screenshots (docs/guide/images), taken at phone size from made-up data: the
 * server's own demo data, plus a plan, a race, a template, a recipe and a recording. Not part of
 * the test run; to make them again:
 *
 *   DOCS_SCREENSHOTS=1 pnpm e2e --project=chromium e2e/docs-screenshots.spec.ts
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { request, type Page } from "@playwright/test";
import { createTemplate, listExercises, setUpCoach, updateProfile } from "./support/api";
import { localDate, TIME_ZONE } from "./support/dates";
import { expect, test } from "./support/fixtures";

const FRONTEND_DIR = path.resolve(import.meta.dirname, "..");
const BACKEND_DIR = path.resolve(FRONTEND_DIR, "../backend");
const IMAGES_DIR = path.resolve(FRONTEND_DIR, "../docs/guide/images");
const HEADERS = { "X-Requested-With": "openvitae-e2e" };

test.skip(!process.env.DOCS_SCREENSHOTS, "Set DOCS_SCREENSHOTS=1 to make the user guide's screenshots");
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: "light" });

async function post(page: Page, url: string, data: unknown) {
  const response = await page.request.post(url, { headers: HEADERS, data });
  expect(response.ok(), `${url}: ${await response.text()}`).toBe(true);
  return response.json();
}

/** A made-up morning run as a GPX file: a loop of about 8 km with a few hills, starting easy. */
function loopRun(): Buffer {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - 2);
  start.setUTCHours(18, 5, 0, 0);
  const [originLat, originLon] = [45.81, 6.93]; // the tests' made-up place
  const metresPerDegree = 111_195;
  const points: string[] = [];
  let distance = 0;
  for (let t = 0; t <= 47 * 60; t += 2) {
    distance += 2 * (3.05 + 0.2 * Math.sin(t / 290) - (t < 300 ? 0.35 * (1 - t / 300) : 0));
    const angle = (2 * Math.PI * distance) / 8400;
    const radius = 1250 * (1 + 0.16 * Math.sin(3 * angle));
    const lat = originLat + (radius * Math.sin(angle)) / metresPerDegree;
    const lon = originLon + (1.35 * radius * (1 - Math.cos(angle))) / (metresPerDegree * Math.cos((originLat * Math.PI) / 180));
    const ele = 420 + 18 * Math.sin(2 * angle) + 6 * Math.sin(7 * angle);
    const hr = Math.round(126 + 22 * Math.min(1, t / 600) + 4 * Math.sin(2 * angle));
    const time = new Date(start.getTime() + t * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    points.push(
      `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><ele>${ele.toFixed(1)}</ele><time>${time}</time>` +
        `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr><gpxtpx:cad>86</gpxtpx:cad>` +
        "</gpxtpx:TrackPointExtension></extensions></trkpt>",
    );
  }
  return Buffer.from(
    '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="openVitae guide" ' +
      'xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">' +
      `<trk><name>Lakeside loop</name><type>running</type><trkseg>${points.join("")}</trkseg></trk></gpx>`,
  );
}

/** A stand-in for a language model: it looks at the weekly report, then answers. */
async function standInModel() {
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const chat = JSON.parse(body) as { tools?: unknown[]; messages: { role: string }[] };
      const looked = chat.messages.some((m) => m.role === "tool");
      const message =
        chat.tools && !looked
          ? {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "c1", type: "function", function: { name: "weekly_report", arguments: "{}" } }],
            }
          : {
              role: "assistant",
              content:
                "A solid week: four runs, including a long run of about 19 km at an easy heart rate, " +
                "two strength sessions and a BJJ class. Your load is in your usual range, so next " +
                "week can build a little, with the long run a kilometre or two longer.",
            };
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ choices: [{ message }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

test("the user guide's screenshots", async ({ page, baseURL }) => {
  test.setTimeout(300_000);
  mkdirSync(IMAGES_DIR, { recursive: true });
  const shot = async (name: string) => {
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(700); // charts finish drawing
    await page.screenshot({ path: path.join(IMAGES_DIR, `${name}.png`) });
  };

  // The server's own made-up data.
  const scratch = mkdtempSync(path.join(tmpdir(), "openvitae-guide-"));
  const zip = path.join(scratch, "demo.zip");
  // Up to yesterday where the browser is, like everything else in these tests.
  execFileSync("uv", ["run", "--quiet", "openvitae", "demo", "--zip", zip], {
    cwd: BACKEND_DIR,
    env: { ...process.env, OPENVITAE_DATA_DIR: scratch, TZ: TIME_ZONE },
  });
  const imported = await page.request.post("/api/v1/import?dry_run=false", {
    headers: HEADERS,
    multipart: { file: { name: "demo.zip", mimeType: "application/zip", buffer: readFileSync(zip) } },
  });
  expect((await imported.json()).applied).toBe(true);

  // A recording, a template, a recipe, a race and a plan to go with it.
  const uploaded = await page.request.post("/api/v1/activity-files", {
    headers: HEADERS,
    multipart: { files: { name: "lakeside-loop.gpx", mimeType: "application/gpx+xml", buffer: loopRun() } },
  });
  const recording = ((await uploaded.json()) as { outcomes: { activity_id: string }[] }).outcomes[0];
  const library = new Map((await listExercises(page.request)).map((e) => [e.name, e.id]));
  const line = (name: string, reps: number, load?: number) => ({
    exercise_id: library.get(name)!,
    reps,
    ...(load ? { load_kg: load, load_unit: "kg" as const } : {}),
  });
  await updateProfile(page.request, { suggest_next: true }); // the guide shows Up next
  await createTemplate(page.request, {
    name: "Upper",
    activity_type: "strength",
    rotation_group: "Strength",
    archived: false,
    items: [
      line("Bench press", 5, 65),
      line("Bench press", 5, 65),
      line("Bench press", 5, 65),
      line("Barbell row", 6, 60),
      line("Barbell row", 6, 60),
      line("Overhead press", 5, 40),
      line("Pull-up", 7),
    ],
  });
  const foods = new Map(
    ((await (await page.request.get("/api/v1/foods")).json()) as { name: string; id: string }[]).map((f) => [f.name, f.id]),
  );
  await post(page, "/api/v1/recipes", {
    name: "Chicken rice bowl",
    serving: "1 bowl",
    makes: 2,
    ingredients: [
      { food_id: foods.get("Chicken breast"), servings: 2 },
      { food_id: foods.get("Cooked rice"), servings: 2 },
      { food_id: foods.get("Green salad"), servings: 1 },
      { name: "Teriyaki sauce", calories: 90, carbs_g: 16 },
    ],
  });
  const race = await post(page, "/api/v1/races", {
    name: "Riverside Half",
    date: localDate(45),
    distance_m: 21_097.5,
    status: "registered",
    goal_time_s: 6300,
  });
  const plan = await post(page, "/api/v1/plans", { name: "Half marathon build", goal_race_id: race.id });
  const week = [
    [1, "run", "Easy run", 7000],
    [3, "run", "Tempo run", 9000],
    [5, "run", "Long run", 18_000],
    [8, "run", "Easy run", 7000],
    [10, "run", "Tempo run", 10_000],
    [12, "run", "Long run", 20_000],
  ] as const;
  await post(
    page,
    "/api/v1/planned-workouts",
    week.map(([days, type, title, metres]) => ({
      plan_id: plan.id,
      date: localDate(days),
      type,
      title,
      target_distance_m: metres,
    })),
  );

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hello, Demo" })).toBeVisible();
  await shot("home");

  await page.goto("/activities");
  await shot("activities");
  await page.goto(`/activities/${recording.activity_id}`);
  await shot("activity");

  await page.goto("/activities");
  await page.getByText("Plan", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Plan" })).toBeVisible();
  await shot("plan");

  await page.goto("/workouts");
  await shot("workouts");
  await page.getByRole("link", { name: "Edit Upper" }).click();
  await expect(page.getByRole("heading", { name: "Edit template" })).toBeVisible();
  await shot("template");
  await page.goto("/workouts");
  await page.locator(".mantine-Card-root", { hasText: "Upper" }).getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("Bench press").first()).toBeVisible();
  // One set rated, and the next just ticked, its "how hard?" choices open.
  await page.getByRole("button", { name: "Mark set 1 of Bench press done" }).click();
  await page.getByRole("group", { name: "How hard was set 1 of Bench press?" }).getByRole("button", { name: "2 left" }).click();
  await page.getByRole("button", { name: "Mark set 2 of Bench press done" }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot("workout-session");
  await page.goto("/workouts/trends");
  await shot("strength-trends");

  await page.goto("/body");
  await shot("body");
  await page.goto("/supplements");
  await shot("supplements");

  await page.goto("/food");
  await page.getByRole("button", { name: "The day before" }).click();
  await shot("food");
  await page.goto("/food/balance");
  await shot("energy-balance");
  await page.goto("/food/recipes");
  await page.getByRole("button", { name: /Chicken rice bowl/ }).click();
  await shot("recipe");

  await page.goto("/report");
  await shot("weekly-report");
  await page.goto("/insights");
  await shot("load-and-recovery");
  await page.goto("/running");
  await shot("running");
  await page.goto("/goals");
  await shot("goals");
  await page.goto("/races");
  await shot("races");
  await page.request.patch(`/api/v1/races/${race.id}`, { headers: HEADERS, data: { block_weeks: 12 } });
  await page.goto(`/races/${race.id}/block`);
  await expect(page.getByText(/^Week \d+ of 12$/)).toBeVisible();
  await shot("race-block");

  // The coach, with a stand-in model, and the photo buttons it brings to Food.
  const model = await standInModel();
  try {
    await setUpCoach(page.request, {
      provider: "openai",
      base_url: model.url,
      model: "local-model",
      shared: ["profile", "training", "body", "plans"],
      ask: [],
      weekly_review: false,
    });
    await page.goto("/coach");
    await page.getByLabel("Your question").fill("How did this week go?");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/A solid week/)).toBeVisible();
    await shot("coach");
    await page.goto("/food");
    await page.getByRole("button", { name: "Add to lunch" }).click();
    await page.getByRole("dialog", { name: "Add food" }).getByText("New", { exact: true }).click();
    await shot("add-food");
  } finally {
    model.server.close();
  }

  // Two recent foods picked to add together.
  await page.goto("/food");
  await page.getByRole("button", { name: "Add to lunch" }).click();
  const adding = page.getByRole("dialog", { name: "Add food" });
  await adding.locator('button[aria-pressed="false"]').first().click();
  await adding.locator('button[aria-pressed="false"]').first().click();
  await expect(adding.getByRole("group", { name: "To add" })).toContainText("2 foods");
  await shot("add-several");
  await page.keyboard.press("Escape");

  await page.goto("/settings");
  await shot("settings");

  // Someone else on the server, and an invite waiting to be used.
  const invite = (await post(page, "/api/v1/people/invites", { name: "Alex", days: 7 })) as { token: string };
  const other = await request.newContext({ baseURL, extraHTTPHeaders: HEADERS });
  const joined = await other.post("/api/v1/auth/join", {
    data: { token: invite.token, username: "alex", display_name: "Alex Rivera", password: "a long passphrase here" },
  });
  expect(joined.ok(), await joined.text()).toBe(true);
  await other.dispose();
  await post(page, "/api/v1/people/invites", { name: "Jordan", days: 7 });
  await page.goto("/settings/people");
  await expect(page.getByRole("group", { name: "Alex Rivera" })).toBeVisible();
  await shot("people");
  await page.goto("/settings/data");
  await page.getByRole("button", { name: "From another app…" }).click();
  const sheet = page.getByRole("dialog", { name: "From another app" });
  const chooser = page.waitForEvent("filechooser");
  await sheet.getByRole("button", { name: "Choose a file…" }).click();
  const csv = ["Date,Weight (lb),Body Fat %", `${localDate(-120)},183.6,24.2`, `${localDate(-119)},183.2,`].join("\n");
  await (await chooser).setFiles({ name: "scale-export.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await sheet.getByRole("button", { name: "Check" }).click();
  await expect(sheet.getByText(/Adds 3 readings/)).toBeVisible();
  // Tall enough for the whole dialog, rather than wherever checking left it scrolled.
  await page.setViewportSize({ width: 390, height: 960 });
  await shot("measurements-import");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press("Escape");

  // A rough night before a hard session: Home suggests swapping it.
  await post(page, "/api/v1/measurements", [
    { metric: "hrv", value: 34, date: localDate() },
    { metric: "resting_hr", value: 52, date: localDate() },
    { metric: "sleep_duration", value: 5.6, date: localDate() },
  ]);
  await post(page, "/api/v1/planned-workouts", [
    { plan_id: plan.id, date: localDate(), type: "run", title: "Intervals", target_distance_m: 8000 },
  ]);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Readiness" }).getByText("Take it easy")).toBeVisible();
  await shot("readiness");

  await page.request.patch("/api/v1/profile", { headers: HEADERS, data: { onboarded: false } });
  await page.goto("/");
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  await shot("welcome");

  // A 256-colour palette: as sharp, at under half the size.
  execFileSync("uv", ["run", "--quiet", "--no-project", "--with", "pillow==11.3.0", "python", "scripts/shrink-guide-images.py", IMAGES_DIR], {
    cwd: path.resolve(FRONTEND_DIR, ".."),
  });
});
