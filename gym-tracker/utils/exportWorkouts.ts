import { Platform, Share } from "react-native";
import { db } from "@/backend/db";
import { buildWorkoutCsv, exportFileName } from "@/utils/csvExport";
import type { UnitSystem } from "@/utils/units";

/** Reads every finished workout and builds the CSV. Throws on a failed read. */
export async function workoutHistoryCsv(userId: string, unit: UnitSystem, distanceUnit: "km" | "mi") {
  const { data: sessions, error: sErr } = await db.getWorkoutSessions(userId);
  if (sErr) throw new Error(sErr.message ?? "Couldn't load your workouts");
  const list = (sessions ?? []) as any[];
  const { data: exercises, error: eErr } = await db.getBatchSessionExercises(list.map((s) => s.session_id));
  if (eErr) throw new Error(eErr.message ?? "Couldn't load your workouts");
  const { data: sets, error: setErr } = await db.getBatchSessionExerciseSets(
    ((exercises ?? []) as any[]).map((e) => e.session_exercise_id),
  );
  if (setErr) throw new Error(setErr.message ?? "Couldn't load your workouts");
  return {
    ...buildWorkoutCsv({ sessions: list, exercises: exercises ?? [], sets: sets ?? [], unit, distanceUnit }),
    workouts: list.length,
  };
}

export const NATIVE_SHARE_LIMIT = 400_000;

/**
 * Hands the CSV to the user. On web it downloads as a .csv file (with a BOM
 * so Excel reads accents and "×" correctly). On iOS/Android it opens the
 * share sheet with the CSV text, which can be saved to Files/Drive, mailed
 * or pasted into a spreadsheet; a real file attachment there would need
 * expo-file-system + expo-sharing.
 */
export async function deliverCsv(csv: string, fileName: string = exportFileName()): Promise<void> {
  if (Platform.OS === "web") {
    const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  // The share sheet carries the text itself, and Android drops (or crashes
  // on) payloads near 1 MB. Say so instead of failing silently.
  if (csv.length > NATIVE_SHARE_LIMIT) {
    throw new Error("Your history is too large to share from the phone. Open Summit in a web browser and export from Settings there to download the full file.");
  }
  await Share.share({ message: csv, title: fileName });
}
