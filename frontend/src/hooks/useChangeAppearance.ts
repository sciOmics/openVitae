import { notifications } from "@mantine/notifications";
import { useUpdateProfile } from "../api/profile";
import { setAppearance, useAppearance, type Appearance } from "../lib/appearance";

/** Changes the look at once, and saves it to the profile so every device follows. If it can't
 * be saved, the look goes back. */
export function useChangeAppearance() {
  const appearance = useAppearance();
  const save = useUpdateProfile();
  return (change: Partial<Appearance>) => {
    const before = appearance;
    const next = { ...appearance, ...change };
    setAppearance(next);
    save.mutate(
      { theme: next.theme, discipline_colors: next.disciplineColors },
      {
        onError: (error) => {
          setAppearance(before);
          notifications.show({ color: "red", message: `The look couldn't be saved: ${error.message}` });
        },
      },
    );
  };
}
