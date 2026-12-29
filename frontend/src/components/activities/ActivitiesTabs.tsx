import { SegmentedControl } from "@mantine/core";
import { useNavigate } from "react-router";
import { useFeatures } from "../../lib/features";

/** Switch between what you've done (History) and what's coming up (Plan). */
export function ActivitiesTabs({ value }: { value: "/activities" | "/plan" }) {
  const navigate = useNavigate();
  const { on } = useFeatures();
  // With the plan hidden, there's only the history.
  if (!on("plan")) return null;
  return (
    <SegmentedControl
      fullWidth
      value={value}
      onChange={(path) => navigate(path)}
      data={[
        { value: "/activities", label: "History" },
        { value: "/plan", label: "Plan" },
      ]}
    />
  );
}
