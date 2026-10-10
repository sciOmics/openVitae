/** "Your best", "2nd best", "3rd best"… for a rank among your runs (1 = the record). */
export function rankLabel(rank: number | null | undefined): string | null {
  if (rank == null) return null;
  if (rank === 1) return "Your best";
  const suffix = rank % 100 >= 11 && rank % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[rank % 10] ?? "th");
  return `${rank}${suffix} best`;
}
