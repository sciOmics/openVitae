import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router";
import { useAuthStatus } from "./api/auth";
import { AppLayout } from "./components/AppLayout";
import { FullPageError, FullPageLoader } from "./components/FullPageStatus";
import { restoreKeptCopy } from "./lib/offlineCache";
import { ActivitiesPage } from "./pages/ActivitiesPage";
import { HomePage } from "./pages/HomePage";
import { JoinPage, ResetPasswordPage, SignedInLinkPage } from "./pages/JoinPage";
import { LoginPage } from "./pages/LoginPage";
import { MorePage } from "./pages/MorePage";
import { SetupPage } from "./pages/SetupPage";
import { WorkoutsPage } from "./pages/WorkoutsPage";
import { TermsPage } from "./pages/TermsPage";

// Loaded on first visit, so the app has less to read when it starts (the offline cache keeps them
// all). The tabs' own screens, sign-in and setup come with the start.
const ActivityFormPage = lazy(() =>
  import("./pages/ActivityFormPage").then((m) => ({ default: m.ActivityFormPage })),
);
const RaceBlockPage = lazy(() => import("./pages/RaceBlockPage").then((m) => ({ default: m.RaceBlockPage })));
const ExerciseProgressPage = lazy(() =>
  import("./pages/ExerciseProgressPage").then((m) => ({ default: m.ExerciseProgressPage })),
);
const ExercisesPage = lazy(() =>
  import("./pages/ExercisesPage").then((m) => ({ default: m.ExercisesPage })),
);
const FuelPage = lazy(() => import("./pages/FuelPage").then((m) => ({ default: m.FuelPage })));
const GearPage = lazy(() => import("./pages/GearPage").then((m) => ({ default: m.GearPage })));
const GoalsPage = lazy(() => import("./pages/GoalsPage").then((m) => ({ default: m.GoalsPage })));
const PlanPage = lazy(() => import("./pages/PlanPage").then((m) => ({ default: m.PlanPage })));
const RacesPage = lazy(() => import("./pages/RacesPage").then((m) => ({ default: m.RacesPage })));
const RecordsPage = lazy(() => import("./pages/RecordsPage").then((m) => ({ default: m.RecordsPage })));
const WeeklyReportPage = lazy(() =>
  import("./pages/WeeklyReportPage").then((m) => ({ default: m.WeeklyReportPage })),
);
const SchedulePage = lazy(() => import("./pages/SchedulePage").then((m) => ({ default: m.SchedulePage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const SettingsSectionPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsSectionPage })),
);
const SupplementsPage = lazy(() =>
  import("./pages/SupplementsPage").then((m) => ({ default: m.SupplementsPage })),
);
const SymptomPage = lazy(() => import("./pages/SymptomPage").then((m) => ({ default: m.SymptomPage })));
const TechniquesPage = lazy(() => import("./pages/TechniquesPage").then((m) => ({ default: m.TechniquesPage })));
const TechniquePage = lazy(() => import("./pages/TechniquePage").then((m) => ({ default: m.TechniquePage })));
const TechniqueSystemPage = lazy(() =>
  import("./pages/TechniqueSystemPage").then((m) => ({ default: m.TechniqueSystemPage })),
);
const BagWorkoutPage = lazy(() => import("./pages/BagWorkoutPage").then((m) => ({ default: m.BagWorkoutPage })));
const BagWorkoutEditorPage = lazy(() =>
  import("./pages/BagWorkoutEditorPage").then((m) => ({ default: m.BagWorkoutEditorPage })),
);
const TechniqueSystemEditorPage = lazy(() =>
  import("./pages/TechniqueSystemEditorPage").then((m) => ({ default: m.TechniqueSystemEditorPage })),
);
const SessionPlanPage = lazy(() => import("./pages/SessionPlanPage").then((m) => ({ default: m.SessionPlanPage })));
const SessionPlanEditorPage = lazy(() =>
  import("./pages/SessionPlanEditorPage").then((m) => ({ default: m.SessionPlanEditorPage })),
);
const JournalPage = lazy(() => import("./pages/JournalPage").then((m) => ({ default: m.JournalPage })));
const TemplateEditorPage = lazy(() =>
  import("./pages/TemplateEditorPage").then((m) => ({ default: m.TemplateEditorPage })),
);
const WorkoutSessionPage = lazy(() =>
  import("./pages/WorkoutSessionPage").then((m) => ({ default: m.WorkoutSessionPage })),
);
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
  const queryClient = useQueryClient();
  // No answer from the server (offline, or it can't be reached): show what's kept on this
  // device instead, if there's anything.
  const unreachable = !status.data && (status.isError || status.fetchStatus === "paused");
  const keptCopy = useQuery({
    queryKey: ["kept-copy"],
    queryFn: () => restoreKeptCopy(queryClient).then(() => true),
    enabled: unreachable,
    networkMode: "always",
    staleTime: Infinity,
    retry: false,
  });

  if (!status.data) {
    if (!unreachable || keptCopy.isFetching) return <FullPageLoader />;
    const error = status.error ?? new Error("No connection, and nothing kept on this phone yet.");
    return <FullPageError error={error} onRetry={status.refetch} />;
  }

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
        <Route path="/join" element={<JoinPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Asked once; a copy kept on the phone from before there were terms says nothing, so isn't asked.
  if (user.terms_accepted === false) return <TermsPage />;

  return (
    <Routes>
      <Route path="/join" element={<SignedInLinkPage username={user.username} />} />
      <Route path="/reset-password" element={<SignedInLinkPage username={user.username} />} />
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
        <Route path="races/:raceId/block" element={<RaceBlockPage />} />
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
        <Route path="martial-arts/techniques" element={<TechniquesPage />} />
        <Route path="martial-arts/techniques/:techniqueId" element={<TechniquePage />} />
        <Route path="martial-arts/plans/new" element={<SessionPlanEditorPage />} />
        <Route path="martial-arts/plans/:planId" element={<SessionPlanPage />} />
        <Route path="martial-arts/plans/:planId/edit" element={<SessionPlanEditorPage />} />
        <Route path="martial-arts/systems/new" element={<TechniqueSystemEditorPage />} />
        <Route path="martial-arts/systems/:systemId" element={<TechniqueSystemPage />} />
        <Route path="martial-arts/systems/:systemId/edit" element={<TechniqueSystemEditorPage />} />
        <Route path="martial-arts/bag/new" element={<BagWorkoutEditorPage />} />
        <Route path="martial-arts/bag/:workoutId" element={<BagWorkoutPage />} />
        <Route path="martial-arts/bag/:workoutId/edit" element={<BagWorkoutEditorPage />} />
        <Route path="journal" element={<JournalPage />} />
        <Route path="symptoms" element={<Navigate to="/journal" replace />} />
        <Route path="symptoms/:symptomId" element={<SymptomPage />} />
        <Route path="gear" element={<GearPage />} />
        <Route path="fuel" element={<FuelPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/:section" element={<SettingsSectionPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
