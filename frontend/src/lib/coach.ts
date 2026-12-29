/** Names for what the coach looked up, by tool. */
const TOOL_LABELS: Record<string, string> = {
  get_profile: "your profile",
  list_types_and_metrics: "your kinds of training and metrics",
  list_activities: "activities",
  get_activity: "an activity",
  weekly_report: "a weekly report",
  training_load: "training load",
  recovery: "recovery",
  measurement_series: "measurements",
  latest_measurements: "latest measurements",
  running_records: "running records",
  goals_and_milestones: "goals and milestones",
  plan: "the plan",
  list_journal: "the journal",
  list_symptoms: "symptoms",
  symptom_context: "what came before a symptom",
  running: "running",
  series: "a chart's values",
  martial_arts: "martial arts",
  list_techniques: "the technique library",
  strength_trends: "strength trends",
  strength_progress: "an exercise's progress",
};

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name.replaceAll("_", " ");
}

/** "Looked at a weekly report and training load", each tool once, in order. */
export function lookedAt(names: string[]): string | null {
  const labels = [...new Set(names.map(toolLabel))];
  if (labels.length === 0) return null;
  const listed =
    labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  return `Looked at ${listed}`;
}
