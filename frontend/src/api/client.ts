import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

export type User = components["schemas"]["UserOut"];
export type AuthStatus = components["schemas"]["AuthStatus"];
export type SetupBody = components["schemas"]["SetupIn"];
export type JoinBody = components["schemas"]["JoinIn"];
export type ResetBody = components["schemas"]["PasswordResetIn"];
export type Person = components["schemas"]["PersonOut"];
export type AccountLink = components["schemas"]["AccountLinkOut"];
export type NewAccountLink = components["schemas"]["NewAccountLinkOut"];
export type LoginBody = components["schemas"]["LoginIn"];
export type LoginResult = components["schemas"]["LoginResult"];
export type PasswordChangeBody = components["schemas"]["PasswordChangeIn"];
export type PasswordAndCodeBody = components["schemas"]["PasswordAndCodeIn"];
export type TwoFactorStatus = components["schemas"]["TwoFactorStatus"];
export type TwoFactorSetup = components["schemas"]["TwoFactorSetup"];
export type AccessToken = components["schemas"]["TokenOut"];
export type AccessTokenInput = components["schemas"]["TokenIn"];
export type NewAccessToken = components["schemas"]["NewToken"];
export type DataKind = components["schemas"]["DataKindOut"];
export type PushDevice = components["schemas"]["DeviceOut"];
export type Profile = components["schemas"]["ProfileOut"];
export type ProfileUpdate = components["schemas"]["ProfileUpdate"];
export type ActivityType = components["schemas"]["ActivityTypeOut"];
export type ActivityTypeInput = components["schemas"]["ActivityTypeIn"];
export type ActivityTypeUpdate = components["schemas"]["ActivityTypeUpdate"];
export type MetricInput = components["schemas"]["MetricIn"];
export type MetricUpdate = components["schemas"]["MetricUpdate"];
export type Activity = components["schemas"]["ActivityOut"];
export type FileOutcome = components["schemas"]["FileOutcome"];
export type UploadResult = components["schemas"]["UploadResult"];
export type Lap = components["schemas"]["LapOut"];
export type ActivityStream = components["schemas"]["StreamOut"];
export type RecordingFile = components["schemas"]["RecordingFile"];
export type GarminStatus = components["schemas"]["GarminStatus"];
export type GarminLogin = components["schemas"]["GarminLoginIn"];
export type GarminSettings = components["schemas"]["GarminSettings"];
export type GarminItem = GarminStatus["left_out"][number];
export type LoadSeries = components["schemas"]["LoadSeries"];
export type LoadDay = components["schemas"]["LoadDay"];
export type LoadWeek = components["schemas"]["LoadWeek"];
export type RecoveryMetric = components["schemas"]["RecoveryMetric"];
export type RecoveryPoint = components["schemas"]["RecoveryPoint"];
export type BestEffort = components["schemas"]["EffortOut"];
export type DistanceRecords = components["schemas"]["DistanceRecords"];
export type WeekReport = components["schemas"]["WeekReport"];
export type WeekNumber = components["schemas"]["WeekNumber"];
export type SymptomContext = components["schemas"]["SymptomContext"];
export type WeekRunning = components["schemas"]["WeekRunning"];
export type StrengthTrends = components["schemas"]["StrengthTrends"];
export type StrengthRecord = components["schemas"]["StrengthRecord"];
export type StrengthWeek = components["schemas"]["StrengthWeek"];
export type RunningInsights = components["schemas"]["RunningInsights"];
export type GarminInsights = components["schemas"]["GarminInsights"];
export type RunningWeek = components["schemas"]["RunningWeek"];
export type EfficiencyPoint = components["schemas"]["EfficiencyPoint"];
export type ActivityAnalysis = components["schemas"]["ActivityAnalysis"];
export type WeekZones = components["schemas"]["WeekZones"];
export type MartialArtsInsights = components["schemas"]["MartialArtsInsights"];
export type Readiness = components["schemas"]["Readiness"];
export type ReadinessReason = components["schemas"]["Reason"];
export type ReadinessSuggestion = components["schemas"]["Suggestion"];
export type MatWeek = components["schemas"]["MatWeek"];
export type DisciplineSummary = components["schemas"]["DisciplineSummary"];
export type ChartSeries = components["schemas"]["ChartSeries"];
export type SavedChart = components["schemas"]["ChartOut"];
export type ChartInput = components["schemas"]["ChartIn"];
export type ChartUpdate = components["schemas"]["ChartUpdate"];
export type CoachSettings = components["schemas"]["CoachSettingsOut"];
export type CoachSettingsInput = components["schemas"]["CoachSettingsIn"];
export type CoachMessage = components["schemas"]["CoachMessageOut"];
export type CoachPending = components["schemas"]["PendingOut"];
export type LogProposal = components["schemas"]["LogProposal"];
export type ProposedSet = components["schemas"]["ProposedSet"];
export type ProposedActivity = components["schemas"]["ProposedActivity"];
export type PlanDraft = components["schemas"]["PlanDraft"];
export type DraftedWorkout = components["schemas"]["DraftedWorkout"];
/** A workout the coach drafted, to start or save as a template. */
export type CoachWorkout = components["schemas"]["WorkoutDraft"];
export type Food = components["schemas"]["FoodOut"];
export type FoodInput = components["schemas"]["FoodIn"];
export type FoodEntry = components["schemas"]["EntryOut"];
export type FoodEntryInput = components["schemas"]["EntryIn"];
export type FoodEntryUpdate = components["schemas"]["EntryUpdate"];
export type RecentFood = components["schemas"]["RecentFood"];
export type NutritionDay = components["schemas"]["NutritionDay"];
export type NutritionTargets = components["schemas"]["Targets"];
export type EnergyBalance = components["schemas"]["EnergyBalance"];
export type EnergyDay = components["schemas"]["EnergyDay"];
export type ActivityFuel = components["schemas"]["ActivityFuel"];
export type FuelTakenInput = components["schemas"]["TakenIn"];
export type BarcodeResult = components["schemas"]["BarcodeResult"];
export type MealEstimate = components["schemas"]["MealEstimate"];
export type Recipe = components["schemas"]["RecipeOut"];
export type RecipeInput = components["schemas"]["RecipeIn"];
export type Ingredient = components["schemas"]["IngredientOut"];
export type IngredientInput = components["schemas"]["IngredientIn"];
export type SavedMeal = components["schemas"]["SavedMealOut"];
export type SavedMealInput = components["schemas"]["SavedMealIn"];
export type NotificationSettings = components["schemas"]["NotificationsOut"];
export type NotificationsInput = components["schemas"]["NotificationsIn"];
export type ActivityInput = components["schemas"]["ActivityIn"];
export type ActivityUpdate = components["schemas"]["ActivityUpdate"];
export type Gear = components["schemas"]["GearOut"];
export type GearInput = components["schemas"]["GearIn"];
export type GearUpdate = components["schemas"]["GearUpdate"];
export type Metric = components["schemas"]["MetricOut"];
export type Measurement = components["schemas"]["MeasurementOut"];
export type MeasurementInput = components["schemas"]["MeasurementIn"];
export type MeasurementUpdate = components["schemas"]["MeasurementUpdate"];
export type SeriesPoint = components["schemas"]["SeriesPoint"];
export type MetricLatest = components["schemas"]["MetricSummary"];
export type Exercise = components["schemas"]["ExerciseOut"];
export type ExerciseInput = components["schemas"]["ExerciseIn"];
export type ExerciseUpdate = components["schemas"]["ExerciseUpdate"];
export type WorkoutTemplate = components["schemas"]["TemplateOut"];
export type TemplateInput = components["schemas"]["TemplateIn"];
export type TemplateItemInput = components["schemas"]["TemplateItemIn"];
export type PrefillSet = components["schemas"]["PrefillSet"];
export type Workout = components["schemas"]["WorkoutOut"];
export type WorkoutInput = components["schemas"]["WorkoutIn"];
export type SetInput = components["schemas"]["SetIn"];
export type LoggedSet = components["schemas"]["SetOut"];
export type ExerciseProgress = components["schemas"]["ExerciseProgress"];
export type SessionSummary = components["schemas"]["SessionSummary"];
export type PersonalRecord = components["schemas"]["PersonalRecord"];
export type Supplement = components["schemas"]["SupplementOut"];
export type SupplementInput = components["schemas"]["SupplementIn"];
export type SupplementUpdate = components["schemas"]["SupplementUpdate"];
export type Intake = components["schemas"]["IntakeOut"];
export type SupplementDay = components["schemas"]["Day"];
export type Race = components["schemas"]["RaceOut"];
export type RaceInput = components["schemas"]["RaceIn"];
export type RaceUpdate = components["schemas"]["RaceUpdate"];
export type RaceBlock = components["schemas"]["RaceBlock"];
export type BlockWeek = components["schemas"]["BlockWeek"];
export type TrainingPlan = components["schemas"]["PlanOut"];
export type PlanInput = components["schemas"]["PlanIn"];
export type PlanUpdate = components["schemas"]["PlanUpdate"];
export type PlannedWorkout = components["schemas"]["PlannedOut"];
export type PlannedInput = components["schemas"]["PlannedIn"];
export type PlannedUpdate = components["schemas"]["PlannedUpdate"];
export type PlannedStatus = PlannedWorkout["status"];
export type ScheduleSlot = components["schemas"]["SlotOut"];
export type SlotInput = components["schemas"]["SlotIn"];
export type SlotUpdate = components["schemas"]["SlotUpdate"];
export type Goal = components["schemas"]["GoalOut"];
export type GoalInput = components["schemas"]["GoalIn"];
export type GoalUpdate = components["schemas"]["GoalUpdate"];
export type Milestone = components["schemas"]["MilestoneOut"];
export type MilestoneInput = components["schemas"]["MilestoneIn"];
export type MilestoneUpdate = components["schemas"]["MilestoneUpdate"];
export type FuelProduct = components["schemas"]["FuelOut"];
export type FuelInput = components["schemas"]["FuelIn"];
export type FuelUpdate = components["schemas"]["FuelUpdate"];
export type Symptom = components["schemas"]["SymptomOut"];
export type SymptomInput = components["schemas"]["SymptomIn"];
export type SymptomUpdate = components["schemas"]["SymptomUpdate"];
export type JournalEntry = components["schemas"]["JournalEntryOut"];
export type JournalEntryInput = components["schemas"]["JournalEntryIn"];
export type JournalEntryUpdate = components["schemas"]["JournalEntryUpdate"];
export type Technique = components["schemas"]["TechniqueOut"];
export type TechniqueDetail = components["schemas"]["TechniqueDetail"];
export type TechniqueInput = components["schemas"]["TechniqueIn"];
export type TechniqueUpdate = components["schemas"]["TechniqueUpdate"];
export type TechniqueKind = NonNullable<TechniqueInput["kind"]>;
export type TechniqueLevel = NonNullable<TechniqueInput["level"]>;
export type OutlineEntry = components["schemas"]["OutlineEntry"];
export type Covered = components["schemas"]["CoveredOut"];
export type CoveredInput = components["schemas"]["CoveredIn"];
export type Block = Covered["block"];
export type SessionPlan = components["schemas"]["SessionPlanOut"];
export type SessionPlanInput = components["schemas"]["SessionPlanIn"];
export type SessionPlanItemInput = components["schemas"]["SessionPlanItemIn"];
export type TechniqueSystem = components["schemas"]["SystemOut"];
export type TechniqueSystemInput = components["schemas"]["SystemIn"];
export type BagWorkout = components["schemas"]["BagWorkoutOut"];
export type BagWorkoutInput = components["schemas"]["BagWorkoutIn"];

/**
 * Typed client for the openVitae API. Paths, request bodies and responses are checked against
 * `schema.d.ts`, which is generated from the backend (`scripts/gen-api.sh`).
 */
export const api = createClient<paths>({
  // The backend rejects state-changing requests without this header (CSRF protection).
  headers: { "X-Requested-With": "openvitae" },
});

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function describeError(error: unknown, response: Response): string {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    // FastAPI validation errors: [{ loc, msg, ... }]
    return detail.map((item: { msg?: string }) => item.msg ?? "Invalid value").join("; ");
  }
  return `${response.status} ${response.statusText}`.trim();
}

/** Resolve an API call to its data, or throw an ApiError so TanStack Query reports it. */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok || error !== undefined) {
    throw new ApiError(response.status, describeError(error, response));
  }
  return data as T;
}
