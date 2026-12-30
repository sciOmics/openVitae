import { expect, test } from "./support/fixtures";
import { addMeasurements, addSymptom, createPlanned, listPlanned } from "./support/api";
import { localDate } from "./support/dates";

/** Four weeks of steady nights (HRV 48 to 56 ms, 7.5 hours), then last night's. */
async function nights(request: Parameters<typeof addMeasurements>[0], hrv: number, sleep: number) {
  const readings = [];
  for (let n = 28; n > 0; n--) {
    readings.push({ metric: "hrv", value: 48 + (n % 3) * 4, date: localDate(-n) });
    readings.push({ metric: "sleep_duration", value: 7.5, date: localDate(-n) });
  }
  readings.push({ metric: "hrv", value: hrv, date: localDate() });
  readings.push({ metric: "sleep_duration", value: sleep, date: localDate() });
  await addMeasurements(request, readings);
}

test("a low HRV says take it easy, and today's intervals swap with an easy run", async ({ page }) => {
  await nights(page.request, 36, 7.25);
  const [intervals, easy] = await createPlanned(page.request, [
    { date: localDate(), time_of_day: "any", type: "run", title: "Intervals" },
    { date: localDate(2), time_of_day: "any", type: "run", title: "Easy run" },
  ]);
  await page.goto("/");

  const card = page.getByRole("region", { name: "Readiness" });
  await expect(card.getByText("Take it easy")).toBeVisible();
  await expect(card.getByText(/HRV 36 ms, under your normal/)).toBeVisible();
  await expect(card.getByText("Slept 7h 15m, usually 7h 30m")).toBeVisible();
  await expect(card.getByRole("img", { name: "Take care" })).toHaveCount(1);
  await expect(card.getByText(/^Swap Intervals with \w+'s Easy run\?$/)).toBeVisible();

  await card.getByRole("button", { name: "Swap" }).click();
  await expect(page.getByText(/Intervals moved to \w+; Easy run is today/)).toBeVisible();
  // Today's session is the easy run now, so there's nothing left to move.
  await expect(card.getByRole("button", { name: "Swap" })).toBeHidden();
  const planned = await listPlanned(page.request);
  expect(planned.find((p) => p.id === intervals.id)?.date).toBe(localDate(2));
  expect(planned.find((p) => p.id === easy.id)?.date).toBe(localDate());
});

test("an illness means rest, and keeping the plan puts the suggestion away", async ({ page }) => {
  await nights(page.request, 52, 7.5);
  await addSymptom(page.request, { kind: "illness", started_on: localDate(-1) });
  await createPlanned(page.request, [
    { date: localDate(), time_of_day: "any", type: "run", tags: ["Long run"] },
  ]);
  await page.goto("/");

  const card = page.getByRole("region", { name: "Readiness" });
  await expect(card.getByText("Rest today")).toBeVisible();
  await expect(card.getByText(/^Illness, since /)).toBeVisible();
  await expect(card.getByText("Move Run to tomorrow?")).toBeVisible();
  await card.getByRole("button", { name: "Keep the plan" }).click();
  await expect(card.getByText("Move Run to tomorrow?")).toBeHidden();
  await page.reload();
  await expect(card.getByText("Rest today")).toBeVisible();
  await expect(card.getByText("Move Run to tomorrow?")).toBeHidden();
});

test("with nothing to judge by, there's no readiness card", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Readiness" })).toHaveCount(0);
});
