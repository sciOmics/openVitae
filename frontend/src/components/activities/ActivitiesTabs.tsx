import { SegmentedControl } from "@mantine/core";
import { useNavigate } from "react-router";

/** Switch between what you've done (History) and what's coming up (Plan). */
export function ActivitiesTabs({ value }: { value: "/activities" | "/plan" }) {
  const navigate = useNavigate();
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
