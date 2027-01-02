/**
 * Setting the scene through the API, which is quicker than the UI for data a test only needs to
 * exist. Requests go through the page's context, so they share its session cookie. Bodies use
 * the types generated from the backend, so a changed API fails the type check here too.
 */
import type { APIRequestContext } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { TIME_ZONE } from "./dates";

type Schemas = components["schemas"];

/** First-run setup's code: each test's server is started with it (see server.ts). */
export const SETUP_CODE = "e2e55-setup";

/** The account each test signs in as. */
export const OWNER = {
  displayName: "Sam Tester",
  username: "sam",
  password: "correct horse battery staple",
} as const;

// The server refuses state-changing requests without this header (its CSRF protection).
const CSRF_HEADER = { "X-Requested-With": "openvitae-e2e" };

async function call<T>(
  request: APIRequestContext,
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  data?: unknown,
): Promise<T> {
  const response = await request.fetch(url, { method, data, headers: CSRF_HEADER });
  if (!response.ok()) {
    throw new Error(`${method} ${url} answered ${response.status()}: ${await response.text()}`);
  }
  return (await response.json()) as T;
}

/** First-run setup through the API. The context that sends it is signed in afterwards. */
export async function createOwner(request: APIRequestContext, { acceptTerms = true } = {}): Promise<void> {
  const body: Schemas["SetupIn"] = {
    setup_code: SETUP_CODE,
    username: OWNER.username,
    display_name: OWNER.displayName,
    password: OWNER.password,
    timezone: TIME_ZONE,
    accept_terms: acceptTerms,
  };
  await call(request, "POST", "/api/v1/auth/setup", body);
  // Straight to the app, past the welcome steps (the sign-in test goes through them), with
  // every part of it shown rather than a new account's few.
  await call(request, "PATCH", "/api/v1/profile", { onboarded: true, hidden_features: [], hidden_metrics: [] });
}

/** Uploads a recording as the import dialog would. */
export async function uploadRecording(request: APIRequestContext, name: string, content: string) {
  const response = await request.post("/api/v1/activity-files", {
    headers: CSRF_HEADER,
    multipart: { files: { name, mimeType: "application/octet-stream", buffer: Buffer.from(content) } },
  });
  if (!response.ok()) throw new Error(`upload answered ${response.status()}: ${await response.text()}`);
  return (await response.json()) as Schemas["UploadResult"];
}

export function updateProfile(request: APIRequestContext, changes: Schemas["ProfileUpdate"]) {
  return call<Schemas["ProfileOut"]>(request, "PATCH", "/api/v1/profile", changes);
}

export function createFood(
  request: APIRequestContext,
  food: Pick<Schemas["FoodIn"], "name" | "calories"> & Partial<Schemas["FoodIn"]>,
) {
  return call<Schemas["FoodOut"]>(request, "POST", "/api/v1/foods", food);
}

export function addFoodEntry(request: APIRequestContext, entry: Schemas["EntryIn"]) {
  return call<Schemas["EntryOut"]>(request, "POST", "/api/v1/food-entries", entry);
}

export function addMeasurements(request: APIRequestContext, readings: Schemas["MeasurementIn"][]) {
  return call<Schemas["MeasurementOut"][]>(request, "POST", "/api/v1/measurements", readings);
}

export function listMeasurements(request: APIRequestContext, metric: string) {
  const query = new URLSearchParams({ metric });
  return call<Schemas["MeasurementOut"][]>(request, "GET", `/api/v1/measurements?${query}`);
}

export function listSupplements(request: APIRequestContext) {
  return call<Schemas["SupplementOut"][]>(request, "GET", "/api/v1/supplements");
}

export function createSupplement(
  request: APIRequestContext,
  supplement: Pick<Schemas["SupplementIn"], "name" | "dose" | "unit"> & Partial<Schemas["SupplementIn"]>,
) {
  return call<Schemas["SupplementOut"]>(request, "POST", "/api/v1/supplements", supplement);
}

export function addIntake(request: APIRequestContext, intake: Schemas["IntakeIn"]) {
  return call<Schemas["IntakeOut"]>(request, "POST", "/api/v1/supplements/intakes", intake);
}

export function listExercises(request: APIRequestContext) {
  return call<Schemas["ExerciseOut"][]>(request, "GET", "/api/v1/exercises");
}

/** A new exercise; what's left out takes the server's defaults. */
export function createExercise(
  request: APIRequestContext,
  exercise: Pick<Schemas["ExerciseIn"], "name"> & Partial<Schemas["ExerciseIn"]>,
) {
  return call<Schemas["ExerciseOut"]>(request, "POST", "/api/v1/exercises", exercise);
}

export function updateExercise(request: APIRequestContext, id: string, changes: Schemas["ExerciseUpdate"]) {
  return call<Schemas["ExerciseOut"]>(request, "PATCH", `/api/v1/exercises/${id}`, changes);
}

export function createTemplate(request: APIRequestContext, template: Schemas["TemplateIn"]) {
  return call<Schemas["TemplateOut"]>(request, "POST", "/api/v1/templates", template);
}

export function getWorkout(request: APIRequestContext, activityId: string) {
  return call<Schemas["WorkoutOut"]>(request, "GET", `/api/v1/workouts/${activityId}`);
}

export function createActivity(request: APIRequestContext, activity: Schemas["ActivityIn"]) {
  return call<Schemas["ActivityOut"]>(request, "POST", "/api/v1/activities", activity);
}

export function getActivity(request: APIRequestContext, id: string) {
  return call<Schemas["ActivityOut"]>(request, "GET", `/api/v1/activities/${id}`);
}

export function createMilestone(request: APIRequestContext, milestone: Schemas["MilestoneIn"]) {
  return call<Schemas["MilestoneOut"]>(request, "POST", "/api/v1/milestones", milestone);
}

export function setUpCoach(request: APIRequestContext, settings: Schemas["CoachSettingsIn"]) {
  return call<Schemas["CoachSettingsOut"]>(request, "PUT", "/api/v1/coach/settings", settings);
}

export function createSlot(request: APIRequestContext, slot: Schemas["SlotIn"]) {
  return call<Schemas["SlotOut"]>(request, "POST", "/api/v1/schedule", slot);
}

export function listSchedule(request: APIRequestContext) {
  return call<Schemas["SlotOut"][]>(request, "GET", "/api/v1/schedule");
}

export function createPlanned(request: APIRequestContext, planned: Schemas["PlannedIn"][]) {
  return call<Schemas["PlannedOut"][]>(request, "POST", "/api/v1/planned-workouts", planned);
}

export function addSymptom(request: APIRequestContext, symptom: Schemas["SymptomIn"]) {
  return call<Schemas["SymptomOut"]>(request, "POST", "/api/v1/symptoms", symptom);
}

export function listPlanned(request: APIRequestContext, query: Record<string, string> = {}) {
  const params = new URLSearchParams(query);
  return call<Schemas["PlannedOut"][]>(request, "GET", `/api/v1/planned-workouts?${params}`);
}

export function listRaces(request: APIRequestContext) {
  return call<Schemas["RaceOut"][]>(request, "GET", "/api/v1/races");
}

export function listPlans(request: APIRequestContext) {
  return call<Schemas["PlanOut"][]>(request, "GET", "/api/v1/plans");
}

export function logWorkout(request: APIRequestContext, workout: Schemas["WorkoutIn"]) {
  return call<Schemas["WorkoutOut"]>(request, "POST", "/api/v1/workouts", workout);
}

export function createGear(request: APIRequestContext, gear: Schemas["GearIn"]) {
  return call<Schemas["GearOut"]>(request, "POST", "/api/v1/gear", gear);
}

export function createTechnique(request: APIRequestContext, technique: Partial<Schemas["TechniqueIn"]> & { name: string }) {
  return call<Schemas["TechniqueOut"]>(request, "POST", "/api/v1/techniques", technique);
}
