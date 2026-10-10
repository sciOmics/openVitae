import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router";
import { useAuthStatus } from "./api/auth";
import { AppLayout } from "./components/AppLayout";
import { FullPageError, FullPageLoader } from "./components/FullPageStatus";
import { ActivitiesPage } from "./pages/ActivitiesPage";
import { ActivityFormPage } from "./pages/ActivityFormPage";
import { ExerciseProgressPage } from "./pages/ExerciseProgressPage";
import { ExercisesPage } from "./pages/ExercisesPage";
import { FuelPage } from "./pages/FuelPage";
import { GearPage } from "./pages/GearPage";
import { GoalsPage } from "./pages/GoalsPage";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { MorePage } from "./pages/MorePage";
import { PlanPage } from "./pages/PlanPage";
import { RacesPage } from "./pages/RacesPage";
import { RecordsPage } from "./pages/RecordsPage";
import { WeeklyReportPage } from "./pages/WeeklyReportPage";
import { SchedulePage } from "./pages/SchedulePage";
import { SettingsPage } from "./pages/SettingsPage";
import { SetupPage } from "./pages/SetupPage";
import { SupplementsPage } from "./pages/SupplementsPage";
import { SymptomPage } from "./pages/SymptomPage";
import { SymptomsPage } from "./pages/SymptomsPage";
import { TemplateEditorPage } from "./pages/TemplateEditorPage";
import { WorkoutSessionPage } from "./pages/WorkoutSessionPage";
import { WorkoutsPage } from "./pages/WorkoutsPage";

// Loaded on first visit: it carries the charting library, which most screens don't need.
const BodyPage = lazy(() => import("./pages/BodyPage").then((m) => ({ default: m.BodyPage })));
const EnergyPage = lazy(() => import("./pages/EnergyPage").then((m) => ({ default: m.EnergyPage })));
const FoodPage = lazy(() => import("./pages/FoodPage").then((m) => ({ default: m.FoodPage })));
const RecipesPage = lazy(() => import("./pages/RecipesPage").then((m) => ({ default: m.RecipesPage })));
const WelcomePage = lazy(() => import("./pages/WelcomePage").then((m) => ({ default: m.WelcomePage })));
const CoachPage = lazy(() => import("./pages/CoachPage").then((m) => ({ default: m.CoachPage })));
const ChartsPage = lazy(() => import("./pages/ChartsPage").then((m) => ({ default: m.ChartsPage })));
const MartialArtsPage = lazy(() =>
  import("./pages/MartialArtsPage").then((m) => ({ default: m.MartialArtsPage })),
);
const RunningPage = lazy(() =>
  import("./pages/RunningPage").then((m) => ({ default: m.RunningPage })),
);
const StrengthTrendsPage = lazy(() =>
  import("./pages/StrengthTrendsPage").then((m) => ({ default: m.StrengthTrendsPage })),
);
const InsightsPage = lazy(() =>
  import("./pages/InsightsPage").then((m) => ({ default: m.InsightsPage })),
);
const ActivityPage = lazy(() =>
  import("./pages/ActivityPage").then((m) => ({ default: m.ActivityPage })),
);

/** Picks which screens are reachable: first-run setup, sign-in, or the app itself. */
export function App() {
  const status = useAuthStatus();

  if (status.isPending) return <FullPageLoader />;
  if (status.isError) return <FullPageError error={status.error} onRetry={status.refetch} />;

  const { setup_required: setupRequired, user } = status.data;

  if (setupRequired) {
    return (
      <Routes>
        <Route path="/setup" element={<SetupPage />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<AppLayout user={user} />}>
        <Route index element={<HomePage user={user} />} />
        <Route path="welcome" element={<WelcomePage />} />
        <Route path="activities" element={<ActivitiesPage />} />
        <Route path="activities/new" element={<ActivityFormPage />} />
        <Route path="activities/:activityId" element={<ActivityPage />} />
        <Route path="activities/:activityId/edit" element={<ActivityFormPage />} />
        <Route path="plan" element={<PlanPage />} />
        <Route path="plan/schedule" element={<SchedulePage />} />
        <Route path="races" element={<RacesPage />} />
        <Route path="records" element={<RecordsPage />} />
        <Route path="running" element={<RunningPage />} />
        <Route path="martial-arts" element={<MartialArtsPage />} />
        <Route path="charts" element={<ChartsPage />} />
        <Route path="coach" element={<CoachPage />} />
        <Route path="food" element={<FoodPage />} />
        <Route path="food/balance" element={<EnergyPage />} />
        <Route path="food/recipes" element={<RecipesPage />} />
        <Route path="report" element={<WeeklyReportPage />} />
        <Route path="goals" element={<GoalsPage />} />
        <Route path="insights" element={<InsightsPage />} />
        <Route path="workouts" element={<WorkoutsPage />} />
        <Route path="workouts/session" element={<WorkoutSessionPage key="new" mode="new" />} />
        <Route
          path="workouts/session/edit"
          element={<WorkoutSessionPage key="edit" mode="edit" />}
        />
        <Route path="workouts/templates/new" element={<TemplateEditorPage />} />
        <Route path="workouts/templates/:templateId" element={<TemplateEditorPage />} />
        <Route path="workouts/exercises" element={<ExercisesPage />} />
        <Route path="workouts/trends" element={<StrengthTrendsPage />} />
        <Route path="workouts/exercises/:exerciseId" element={<ExerciseProgressPage />} />
        <Route path="body" element={<BodyPage />} />
        <Route path="more" element={<MorePage />} />
        <Route path="supplements" element={<SupplementsPage />} />
        <Route path="symptoms" element={<SymptomsPage />} />
        <Route path="symptoms/:symptomId" element={<SymptomPage />} />
        <Route path="gear" element={<GearPage />} />
        <Route path="fuel" element={<FuelPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
