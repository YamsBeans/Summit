/**
 * Bars for Profile's activity chart: one per week for 3 and 6 months, one
 * per month for a year (52 weekly bars would be a pixel wide on a phone).
 */
export type ActivityRange = "3M" | "6M" | "1Y";
export const ACTIVITY_RANGES: ActivityRange[] = ["3M", "6M", "1Y"];

export type Bucket = {
  /** YYYY-MM-DD of the bucket's first day (a Sunday, or the 1st). */
  key: string;
  /** Short axis label ("Sep 13", or "Jan"). */
  label: string;
  /** Header text when the bar is tapped ("week of Sep 13", "March 2026"). */
  title: string;
};

const SPEC: Record<ActivityRange, { unit: "week" | "month"; count: number; labelEvery: number; words: string }> = {
  "3M": { unit: "week", count: 13, labelEvery: 3, words: "last 3 months" },
  "6M": { unit: "week", count: 26, labelEvery: 6, words: "last 6 months" },
  "1Y": { unit: "month", count: 12, labelEvery: 3, words: "last 12 months" },
};

export function rangeWords(range: ActivityRange): string {
  return SPEC[range].words;
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function bucketStart(d: Date, unit: "week" | "month"): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), unit === "month" ? 1 : d.getDate());
  if (unit === "week") out.setDate(out.getDate() - out.getDay());
  return out;
}

/** The bars, oldest first, ending with the current week or month. */
export function activityBuckets(range: ActivityRange, today: Date = new Date()): Bucket[] {
  const { unit, count } = SPEC[range];
  const last = bucketStart(today, unit);
  const out: Bucket[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = unit === "week"
      ? new Date(last.getFullYear(), last.getMonth(), last.getDate() - i * 7)
      : new Date(last.getFullYear(), last.getMonth() - i, 1);
    const short = d.toLocaleDateString("en-US", unit === "week" ? { month: "short", day: "numeric" } : { month: "short" });
    out.push({
      key: ymd(d),
      label: short,
      title: unit === "week" ? `week of ${short}` : d.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    });
  }
  return out;
}

/** Which bucket a workout date (YYYY-MM-DD) falls in. */
export function bucketKeyFor(sessionDate: string, range: ActivityRange): string {
  const [y, m, d] = sessionDate.slice(0, 10).split("-").map(Number);
  return ymd(bucketStart(new Date(y, m - 1, d), SPEC[range].unit));
}

/** Whether bar `i` of `n` gets an axis label (counted back from the newest). */
export function showsLabel(range: ActivityRange, i: number, n: number): boolean {
  return (n - 1 - i) % SPEC[range].labelEvery === 0;
}
