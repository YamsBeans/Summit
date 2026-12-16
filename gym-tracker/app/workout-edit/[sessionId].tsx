import type { ExerciseType } from "@/backend/types";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { showAlert } from "@/utils/alert";
import { useLocalSearchParams, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { db } from "@/backend/db";
import { useTheme } from "@/theme/ThemeContext";
import { useHeaderTop } from "@/utils/useHeaderTop";
import { useProgressPhotoUrl } from "@/utils/useProgressPhotoUrl";
import ExercisePicker from "@/components/ExercisePicker";
import ProgressPhotoModal from "@/components/ProgressPhotoModal";
import { useUnits, useDistanceUnit, type DistanceUnit } from "@/utils/units";
import { computePace, digitsToSeconds, distanceInputText, formatDigits, resolveDistanceMeters, secondsToDigits } from "@/utils/cardioUtils";
import { formatNumberInput, parseDecimalInput, parseIntInput } from "@/utils/numberInput";
import { createSerialQueue, nextSetNumber, renumberChanges, workingSetNumber } from "@/utils/setNumbers";
import { logError } from "@/utils/log";
import { useCommitOnUnmount } from "@/utils/useCommitOnUnmount";
import { ActionSheet, SheetOption } from "@/components/ActionSheet";
import { RpeOption } from "@/components/RpeOption";
import { goBack } from "@/utils/nav";

type EditSet = {
  session_set_id: number;
  set_number: number;
  /** Stored weight (always lbs). */
  weight_lbs: number | null;
  /** In-progress text typed by the user, in their display unit; null = not being edited. */
  weight: string | null;
  reps: string;
  is_warmup: boolean;
  /** Ticked off. Only completed sets count toward stats and PRs. */
  completed: boolean;
  distance_meters: number | null;
  duration_seconds: number | null;
  /** RPE 6–10 (strength), stored in effort_level. */
  effort_level: number | null;
};

type EditExercise = {
  session_exercise_id: number;
  session_id: number;
  exercise_id: string;
  exercise_name: string;
  exercise_order: number;
  exercise_type: string;
  sets: EditSet[];
};

export default function WorkoutEditScreen() {
  const headerTop = useHeaderTop();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { toDisplay, toStorage, label: unitLabel } = useUnits();
  const { distanceUnit } = useDistanceUnit();

  const sid = parseInt(sessionId ?? "0", 10);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The first load failed: show Try Again instead of a blank, editable workout.
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [sessionNotes, setSessionNotes] = useState("");
  const [exercises, setExercises] = useState<EditExercise[]>([]);
  const loadedExerciseIds = useRef<string[]>([]);
  const exercisesRef = useRef(exercises);
  exercisesRef.current = exercises;
  // Set edits are saved as you go and may have raised or lowered a PR (a
  // 2250 lb typo fixed to 225), so recompute on the way out, however the
  // screen is left, but only if something changed. Wait for saves still in
  // flight (a blur fired as the screen closed) so the rebuild sees them.
  const dirty = useRef(false);
  const setJobs = useRef(createSerialQueue()).current;
  const inFlight = useRef(new Set<Promise<unknown>>());
  const edits = useMemo(() => {
    const track = <A extends any[], R>(fn: (...args: A) => Promise<R>) => (...args: A): Promise<R> => {
      dirty.current = true;
      const p = fn(...args);
      inFlight.current.add(p);
      p.finally(() => inFlight.current.delete(p)).catch(() => {});
      return p;
    };
    return {
      updateSessionExerciseSet: track(db.updateSessionExerciseSet),
      insertSessionExerciseSet: track(db.insertSessionExerciseSet),
      deleteSessionExerciseSet: track(db.deleteSessionExerciseSet),
      deleteSessionExercise: track(db.deleteSessionExercise),
      insertSessionExercise: track(db.insertSessionExercise),
      updateSessionExercise: track(db.updateSessionExercise),
    };
  }, []);
  // Reps typed but not yet saved (weights track this with `weight != null`).
  const dirtyReps = useRef(new Set<number>());
  // Save whatever is still being typed. Done and Back sit outside the
  // ScrollView, so on iOS/Android tapping them doesn't blur the input and
  // the last number typed was lost (and left out of the PR rebuild).
  const flushTypingRef = useRef(() => {});
  flushTypingRef.current = () => {
    for (const ex of exercisesRef.current) {
      for (const s of ex.sets) {
        if (s.weight != null) handleWeightBlur(s);
        if (dirtyReps.current.has(s.session_set_id)) handleRepsBlur(s);
      }
    }
  };
  useEffect(() => () => {
    flushTypingRef.current();
    const touched = [...loadedExerciseIds.current, ...exercisesRef.current.map((e) => e.exercise_id)];
    setTimeout(async () => {
      if (!dirty.current || touched.length === 0) return;
      try {
        await Promise.allSettled([...inFlight.current]);
        const { data } = await db.getUser();
        if (data?.user?.id) await db.rebuildRecords(data.user.id, touched);
      } catch (e) { logError("workoutEdit.rebuildRecords", e); }
    }, 300);
  }, []);

  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const photoSrc = useProgressPhotoUrl(photoUrl);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);

  const [showPicker, setShowPicker] = useState(false);
  const [exerciseOptionsVisible, setExerciseOptionsVisible] = useState(false);
  const [selectedExercise, setSelectedExercise] = useState<EditExercise | null>(null);
  // Set menu (tap a set number): warm-up and RPE, like the logger's.
  const [setMenu, setSetMenu] = useState<{ exerciseId: number; setId: number } | null>(null);

  const pickerModeRef = useRef<"add" | "replace">("add");
  const replaceTargetRef = useRef<EditExercise | null>(null);

  // Load once on open; loadData reads the route param, which doesn't change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadData(); }, []);

  async function loadData() {
    setLoading(true);
    setLoadFailed(false);
    setError(null);
    try {
      await readWorkout();
    } catch (e: any) {
      logError("workoutEdit.load", e);
      setError(e?.message ?? "Failed to load workout");
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  async function readWorkout() {
    const [{ data: session, error: sErr }, { data: exData, error: exErr }] = await Promise.all([
      db.getWorkoutSession(sid),
      db.getSessionExercises(sid),
    ]);
    if (sErr || exErr) {
      setError((sErr ?? exErr)?.message ?? "Failed to load workout");
      setLoadFailed(true);
      return;
    }
    setSessionName(session?.session_name ?? "");
    setSessionNotes(session?.notes ?? "");
    setPhotoUrl(session?.photo_url ?? null);

    const exList: any[] = exData ?? [];
    const exerciseIds = exList.map((e) => e.session_exercise_id);
    const { data: allSets, error: setsErr } = await db.getBatchSessionExerciseSets(exerciseIds);
    // Without this, a failed read showed every exercise with no sets, and
    // Add Set then reused set number 1.
    if (setsErr) {
      setError((setsErr as any)?.message ?? "Failed to load sets");
      setLoadFailed(true);
      return;
    }

    const setsByExercise: Record<number, any[]> = {};
    for (const set of allSets ?? []) {
      (setsByExercise[set.session_exercise_id] ??= []).push(set);
    }

    const enriched: EditExercise[] = exList.map((ex) => ({
      session_exercise_id: ex.session_exercise_id,
      session_id: ex.session_id,
      exercise_id: ex.exercise_id,
      exercise_name: ex.exercise_name,
      exercise_order: ex.exercise_order,
      exercise_type: ex.exercise_type ?? "strength",
      sets: (setsByExercise[ex.session_exercise_id] ?? [])
        .sort((a: any, b: any) => a.set_number - b.set_number)
        .map((s: any): EditSet => ({
          session_set_id: s.session_set_id,
          set_number: s.set_number,
          weight_lbs: s.weight ?? null,
          weight: null,
          reps: s.reps != null ? String(s.reps) : "",
          is_warmup: s.is_warmup,
          completed: s.completed !== false,
          distance_meters: s.distance_meters ?? null,
          duration_seconds: s.duration_seconds ?? null,
          effort_level: s.effort_level ?? null,
        })),
    }));

    setExercises(enriched);
    loadedExerciseIds.current = enriched.map((e) => e.exercise_id);
  }

  async function handleDone() {
    flushTypingRef.current();
    const trimmedName = sessionName.trim();
    if (!trimmedName) {
      setError("Workout name cannot be empty.");
      return;
    }
    setSaving(true);
    const { error: err } = await db.updateWorkoutSession(sid, {
      session_name: trimmedName,
      notes: sessionNotes.trim() || null,
    });
    setSaving(false);
    if (err) {
      setError((err as any).message ?? "Failed to save");
      return;
    }
    goBack(router, "/profile");
  }

  // ── Photo editing ────────────────────────────────────

  async function handlePhoto(uri: string) {
    setPhotoUploading(true);
    const { data: userData } = await db.getUser();
    const userId = userData?.user?.id;
    if (userId) {
      const { url, error: uploadError } = await db.uploadProgressPhoto(userId, sid, uri);
      if (uploadError) {
        showAlert("Upload Failed", uploadError);
        setPhotoUploading(false);
        setShowPhotoModal(false);
        return;
      }
      const { error: linkError } = await db.updateSessionPhotoUrl(sid, url);
      if (linkError) {
        showAlert("Photo Not Saved", (linkError as any)?.message ?? "The photo uploaded but couldn't be added to this workout. Try again.");
        setPhotoUploading(false);
        setShowPhotoModal(false);
        return;
      }
      setPhotoUrl(url);
    } else {
      // offline — store local URI
      const { error: linkError } = await db.updateSessionPhotoUrl(sid, uri);
      if (linkError) {
        showAlert("Photo Not Saved", (linkError as any)?.message ?? "Couldn't save the photo. Try again.");
        setPhotoUploading(false);
        setShowPhotoModal(false);
        return;
      }
      setPhotoUrl(uri);
    }
    setPhotoUploading(false);
    setShowPhotoModal(false);
  }

  async function handleRemovePhoto() {
    showAlert("Remove Photo", "Remove the progress photo from this workout?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          const { error: err } = await db.updateSessionPhotoUrl(sid, null);
          if (err) {
            setError((err as any)?.message ?? "Couldn't remove the photo");
            return;
          }
          setPhotoUrl(null);
        },
      },
    ]);
  }

  // ── Set editing ──────────────────────────────────────

  function updateSetLocal(sessionSetId: number, field: "weight" | "reps", value: string) {
    if (field === "reps") dirtyReps.current.add(sessionSetId);
    setExercises((prev) =>
      prev.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) =>
          s.session_set_id === sessionSetId ? { ...s, [field]: value } : s
        ),
      }))
    );
  }

  function patchSet(sessionSetId: number, patch: Partial<EditSet>) {
    setExercises((prev) =>
      prev.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => (s.session_set_id === sessionSetId ? { ...s, ...patch } : s)),
      }))
    );
  }

  async function handleWeightBlur(set: EditSet) {
    if (set.weight == null) return; // untouched
    const val = parseDecimalInput(set.weight);
    // Weights are stored in lbs; only write when the shown value really changed
    // so viewing a workout in kg never rewrites it with a rounded number.
    if (val === toDisplay(set.weight_lbs)) {
      patchSet(set.session_set_id, { weight: null });
      return;
    }
    const lbs = toStorage(val);
    patchSet(set.session_set_id, { weight_lbs: lbs, weight: null });
    const { error: err } = await edits.updateSessionExerciseSet(set.session_set_id, { weight: lbs });
    if (err) setError((err as any)?.message ?? "Failed to save set");
  }

  async function handleRepsBlur(set: EditSet) {
    dirtyReps.current.delete(set.session_set_id);
    const reps = parseIntInput(set.reps);
    patchSet(set.session_set_id, { reps: formatNumberInput(reps) });
    const { error: err } = await edits.updateSessionExerciseSet(set.session_set_id, { reps });
    if (err) setError((err as any)?.message ?? "Failed to save set");
  }

  async function handleCardioChange(set: EditSet, distance_meters: number | null, duration_seconds: number | null) {
    if (distance_meters === set.distance_meters && duration_seconds === set.duration_seconds) return;
    patchSet(set.session_set_id, { distance_meters, duration_seconds });
    const pace_sec_per_km = distance_meters && duration_seconds ? computePace(distance_meters, duration_seconds) : null;
    const { error: err } = await edits.updateSessionExerciseSet(set.session_set_id, { distance_meters, duration_seconds, pace_sec_per_km });
    if (err) setError((err as any)?.message ?? "Failed to save set");
  }

  // Adds and removes run one at a time per exercise, each from the latest
  // sets, so a renumber can't race the next add.
  const currentSets = (exerciseId: number) =>
    exercisesRef.current.find((e) => e.session_exercise_id === exerciseId)?.sets ?? [];
  // Apply a change to the ref straight away as well as to state. The next
  // queued job starts in a microtask, before React re-renders, so reading a
  // ref that only caught up on render let two quick Add Sets both save set 4.
  const applyExercises = (fn: (prev: EditExercise[]) => EditExercise[]) => {
    exercisesRef.current = fn(exercisesRef.current);
    setExercises(fn);
  };
  // A weight still being typed (shown text) wins over the stored one.
  const shownWeightLbs = (st: EditSet) => {
    if (st.weight == null) return st.weight_lbs;
    const typed = parseDecimalInput(st.weight);
    if (typed == null) return null;
    // Unchanged display text (225 lb shown as 102.1 kg) keeps the stored
    // value instead of drifting to 225.09 lb, as handleWeightBlur does.
    if (typed === toDisplay(st.weight_lbs)) return st.weight_lbs;
    return toStorage(typed);
  };
  const addSetGuard = useRef(0);

  const handleAddSet = (exercise: EditExercise) => {
    // Same 300 ms tap guard as the logger and routine editor.
    const now = Date.now();
    if (now - addSetGuard.current < 300) return;
    addSetGuard.current = now;
    // Add Set doesn't blur the box being typed in (keyboardShouldPersistTaps),
    // so save it first; the copy below reads the typed text either way.
    flushTypingRef.current();
    return addSetJob(exercise);
  };

  const addSetJob = (exercise: EditExercise) => setJobs(exercise.session_exercise_id, async () => {
    const sets = currentSets(exercise.session_exercise_id);
    const nextSetNum = nextSetNumber(sets);
    // Copy the last working set's numbers, like the logger. An empty set used
    // to be added already ticked, so it counted in history and Sets totals.
    const src = [...sets].reverse().find((st) => !st.is_warmup && (
      shownWeightLbs(st) != null || st.reps !== "" || st.distance_meters != null || st.duration_seconds != null
    ));
    const copied = {
      weight: src ? shownWeightLbs(src) : null,
      reps: src && src.reps !== "" ? parseIntInput(src.reps) : null,
      distance_meters: src?.distance_meters ?? null,
      duration_seconds: src?.duration_seconds ?? null,
    };
    const { data: newSet, error: err } = await edits.insertSessionExerciseSet({
      session_exercise_id: exercise.session_exercise_id,
      set_number: nextSetNum,
      ...copied,
      pace_sec_per_km: copied.distance_meters && copied.duration_seconds
        ? computePace(copied.distance_meters, copied.duration_seconds) : null,
      is_warmup: false,
      completed: !!src,
    });
    if (err || !newSet) {
      setError((err as any)?.message ?? "Failed to add set");
      return;
    }
    const editSet: EditSet = {
      session_set_id: newSet.session_set_id,
      set_number: nextSetNum,
      weight_lbs: copied.weight,
      weight: null,
      reps: copied.reps != null ? String(copied.reps) : "",
      is_warmup: false,
      completed: !!src,
      distance_meters: copied.distance_meters,
      duration_seconds: copied.duration_seconds,
      effort_level: null,
    };
    applyExercises((prev) =>
      prev.map((ex) =>
        ex.session_exercise_id === exercise.session_exercise_id
          ? { ...ex, sets: [...ex.sets, editSet] }
          : ex
      )
    );
  });

  const handleRemoveSet = (exercise: EditExercise, set: EditSet) => setJobs(exercise.session_exercise_id, async () => {
    const { error: err } = await edits.deleteSessionExerciseSet(set.session_set_id);
    if (err) {
      setError((err as any).message ?? "Failed to remove set");
      return;
    }
    const remaining = currentSets(exercise.session_exercise_id).filter((s) => s.session_set_id !== set.session_set_id);
    const changes = renumberChanges(remaining);
    const renumbered = new Map(changes.map((c) => [c.set.session_set_id, c.set_number]));
    applyExercises((prev) =>
      prev.map((ex) =>
        ex.session_exercise_id === exercise.session_exercise_id
          ? {
            ...ex,
            sets: ex.sets
              .filter((s) => s.session_set_id !== set.session_set_id)
              .map((s) => (renumbered.has(s.session_set_id) ? { ...s, set_number: renumbered.get(s.session_set_id)! } : s)),
          }
          : ex
      )
    );
    for (const c of changes) {
      const { error: numErr } = await edits.updateSessionExerciseSet(c.set.session_set_id, { set_number: c.set_number });
      if (numErr) logError("workoutEdit.renumber", numErr);
    }
  });

  async function handleToggleCompleted(set: EditSet) {
    const completed = !set.completed;
    patchSet(set.session_set_id, { completed });
    const { error: err } = await edits.updateSessionExerciseSet(set.session_set_id, { completed });
    if (err) {
      patchSet(set.session_set_id, { completed: !completed });
      setError((err as any)?.message ?? "Failed to save set");
    }
  }

  // Warm-up / RPE from the set menu. Shown at once, put back if the save fails.
  async function handleSetFlags(set: EditSet, patch: { is_warmup?: boolean; effort_level?: number | null }) {
    const before = { is_warmup: set.is_warmup, effort_level: set.effort_level };
    patchSet(set.session_set_id, patch);
    const { error: err } = await edits.updateSessionExerciseSet(set.session_set_id, patch);
    if (err) {
      patchSet(set.session_set_id, before);
      setError((err as any)?.message ?? "Failed to save set");
    }
  }

  // ── Exercise editing ──────────────────────────────────

  function closeExerciseOptions() {
    setExerciseOptionsVisible(false);
  }

  async function handleRemoveExercise(exercise: EditExercise) {
    closeExerciseOptions();
    const { error: err } = await edits.deleteSessionExercise(exercise.session_exercise_id);
    if (err) {
      setError((err as any).message ?? "Failed to remove exercise");
      return;
    }
    setExercises((prev) =>
      prev.filter((ex) => ex.session_exercise_id !== exercise.session_exercise_id)
    );
  }

  async function handleAddExercise(exercise: { id: string; name: string; exercise_type?: string; category?: string }) {
    setShowPicker(false);
    // After the highest order, not the count: removing one exercise and
    // adding another gave two the same order, so they swapped on reload.
    const nextOrder = exercises.reduce((m, e) => Math.max(m, e.exercise_order ?? 0), 0) + 1;
    // Same type inference as the live workout screen, so a run added here
    // gets distance/time fields instead of weight/reps.
    const exType = (exercise.exercise_type ?? (exercise.category === "cardio" ? "cardio" : exercise.category === "stretching" ? "stretching" : "strength")) as "strength" | "cardio" | "stretching";
    const { data: newEx, error: err } = await edits.insertSessionExercise({
      session_id: sid,
      exercise_id: exercise.id,
      exercise_name: exercise.name,
      exercise_order: nextOrder,
      notes: null,
      exercise_type: exType,
    });
    if (err || !newEx) {
      setError((err as any)?.message ?? "Failed to add exercise");
      return;
    }
    setExercises((prev) => [
      ...prev,
      {
        session_exercise_id: newEx.session_exercise_id,
        session_id: sid,
        exercise_id: exercise.id,
        exercise_name: exercise.name,
        exercise_order: nextOrder,
        exercise_type: exType,
        sets: [],
      },
    ]);
  }

  async function handleReplaceExercise(exercise: { id: string; name: string; exercise_type?: ExerciseType }) {
    const target = replaceTargetRef.current;
    if (!target) return;
    setShowPicker(false);
    const exType = (exercise.exercise_type ?? target.exercise_type ?? "strength") as ExerciseType;
    const { error: err } = await edits.updateSessionExercise(target.session_exercise_id, {
      exercise_id: exercise.id,
      exercise_name: exercise.name,
      exercise_type: exType,
    });
    if (err) {
      setError((err as any).message ?? "Failed to replace exercise");
      replaceTargetRef.current = null;
      return;
    }
    // Strength numbers mean nothing on a run (and vice versa): clear them so
    // they don't count as completed sets or volume under the new exercise.
    // The live logger already did this; this screen kept the old numbers.
    const kindChanged = ((target.exercise_type ?? "strength") === "cardio") !== (exType === "cardio");
    const toClear = kindChanged
      ? (exercisesRef.current.find((e) => e.session_exercise_id === target.session_exercise_id)?.sets ?? [])
      : [];
    for (const st of toClear) dirtyReps.current.delete(st.session_set_id);
    setExercises((prev) =>
      prev.map((ex) =>
        ex.session_exercise_id === target.session_exercise_id
          ? {
            ...ex, exercise_id: exercise.id, exercise_name: exercise.name, exercise_type: exType,
            sets: kindChanged
              ? ex.sets.map((st) => ({ ...st, weight_lbs: null, weight: null, reps: "", completed: false, distance_meters: null, duration_seconds: null }))
              : ex.sets,
          }
          : ex
      )
    );
    replaceTargetRef.current = null;
    const results = await Promise.all(toClear.map((st) => edits.updateSessionExerciseSet(st.session_set_id, {
      completed: false, weight: null, reps: null,
      distance_meters: null, duration_seconds: null, pace_sec_per_km: null,
    })));
    const failed = results.find((r) => r.error);
    if (failed) setError((failed.error as any)?.message ?? "Failed to clear the old sets");
  }

  // ── Render ────────────────────────────────────────────

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (loadFailed) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 24 }]}>
        <Ionicons name="cloud-offline-outline" size={40} color={colors.textTertiary} />
        <Text style={{ color: colors.text, fontSize: 17, fontWeight: "700", marginTop: 12 }}>Couldn&apos;t load this workout</Text>
        {!!error && (
          <Text style={{ color: colors.textSecondary, fontSize: 14, marginTop: 6, textAlign: "center" }}>{error}</Text>
        )}
        <Pressable
          onPress={loadData}
          style={({ pressed }) => [{ marginTop: 18, backgroundColor: colors.primary, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 10 }, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
        >
          <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>Try Again</Text>
        </Pressable>
        <Pressable onPress={() => goBack(router, "/profile")} style={{ marginTop: 14 }} accessibilityRole="button" hitSlop={8}>
          <Text style={{ color: colors.primary, fontSize: 15, fontWeight: "600" }}>Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* Header */}
      <View style={[styles.header, { paddingTop: headerTop, borderBottomColor: colors.border, backgroundColor: colors.background }]}>
        <Pressable
          onPress={() => goBack(router, "/profile")}
          hitSlop={8}
          style={({ pressed }) => [pressed && { opacity: 0.5 }]}
        >
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Edit Workout</Text>
        <Pressable
          onPress={handleDone}
          hitSlop={8}
          disabled={saving}
          style={({ pressed }) => [pressed && { opacity: 0.5 }]}
        >
          <Text style={[styles.doneBtn, { color: saving ? colors.textTertiary : colors.primary }]}>
            {saving ? "Saving…" : "Done"}
          </Text>
        </Pressable>
      </View>

      {/* Errors sit under the header, not at the top of the list, so a failed
          set save further down is seen. Tap to dismiss. */}
      {error ? (
        <Pressable
          onPress={() => setError(null)}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.dangerLight }}
          accessibilityRole="button"
          accessibilityLabel={`${error}. Dismiss`}
        >
          <Ionicons name="alert-circle" size={16} color={colors.danger} />
          <Text style={{ flex: 1, color: colors.danger, fontSize: 13 }}>{error}</Text>
          <Ionicons name="close" size={16} color={colors.danger} />
        </Pressable>
      ) : null}

      <ScrollView
        contentContainerStyle={{ paddingBottom: 100 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Name + notes */}
        <View style={[styles.metaSection, { borderBottomColor: colors.border }]}>
          <TextInput
            style={[styles.nameInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground }]}
            value={sessionName}
            onChangeText={setSessionName}
            placeholder="Workout name"
            placeholderTextColor={colors.textTertiary}
            maxLength={80}
          />
          <TextInput
            style={[styles.notesInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground }]}
            value={sessionNotes}
            onChangeText={setSessionNotes}
            placeholder="Notes (optional)"
            placeholderTextColor={colors.textTertiary}
            multiline
            maxLength={500}
          />
          {/* Progress photo */}
          {photoUrl ? (
            <View>
              <Image source={{ uri: photoSrc ?? undefined }} style={styles.photoPreview} resizeMode="contain" />
              <View style={styles.photoActions}>
                <Pressable
                  style={[styles.photoBtn, { backgroundColor: colors.surfaceSecondary }]}
                  onPress={() => setShowPhotoModal(true)}
                >
                  <Ionicons name="camera-outline" size={15} color={colors.textSecondary} />
                  <Text style={[styles.photoBtnText, { color: colors.textSecondary }]}>Change</Text>
                </Pressable>
                <Pressable
                  style={[styles.photoBtn, { backgroundColor: colors.dangerLight }]}
                  onPress={handleRemovePhoto}
                >
                  <Ionicons name="trash-outline" size={15} color={colors.danger} />
                  <Text style={[styles.photoBtnText, { color: colors.danger }]}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable
              style={[styles.addPhotoBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
              onPress={() => setShowPhotoModal(true)}
            >
              <Ionicons name="camera-outline" size={18} color={colors.primary} />
              <Text style={[styles.addPhotoBtnText, { color: colors.primary }]}>Add Progress Photo</Text>
            </Pressable>
          )}

        </View>

        {/* Exercise list */}
        {exercises.map((ex) => (
          <View key={ex.session_exercise_id} style={[styles.exerciseBlock, { borderBottomColor: colors.border }]}>
            {/* Exercise header */}
            <View style={styles.exerciseHeader}>
              <Text style={[styles.exerciseName, { color: colors.primary }]} numberOfLines={1}>
                {ex.exercise_name}
              </Text>
              <Pressable
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={`${ex.exercise_name} options`}
                onPress={() => {
                  setSelectedExercise(ex);
                  setExerciseOptionsVisible(true);
                }}
                style={({ pressed }) => [pressed && { opacity: 0.5 }]}
              >
                <Ionicons name="ellipsis-horizontal" size={20} color={colors.textSecondary} />
              </Pressable>
            </View>

            {/* Column headers */}
            {ex.sets.length > 0 && (
              <View style={styles.setHeaderRow}>
                <Text style={[styles.setColLabel, { color: colors.textTertiary, width: 28, textAlign: "center" }]}>SET</Text>
                <Text style={[styles.setColLabel, { color: colors.textTertiary, flex: 1, textAlign: "center" }]}>
                  {ex.exercise_type === "cardio" ? `DIST (${distanceUnit})` : unitLabel.toUpperCase()}
                </Text>
                <Text style={[styles.setColLabel, { color: colors.textTertiary, flex: 1, textAlign: "center" }]}>
                  {ex.exercise_type === "cardio" ? "TIME" : "REPS"}
                </Text>
                <View style={{ width: 32, alignItems: "center" }}>
                  <Ionicons name="checkmark" size={14} color={colors.textTertiary} />
                </View>
                <View style={{ width: 28 }} />
              </View>
            )}

            {/* Sets */}
            {ex.sets.map((set, idx) => (
              <View key={set.session_set_id} style={[styles.setRow, !set.completed && { opacity: 0.55 }]}>
                <Pressable
                  onPress={() => setSetMenu({ exerciseId: ex.session_exercise_id, setId: set.session_set_id })}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`${set.is_warmup ? "Warm-up set" : `Set ${workingSetNumber(ex.sets, idx)}`}${set.effort_level != null ? `, RPE ${set.effort_level}` : ""}. Set options`}
                  style={({ pressed }) => [
                    styles.setNumBadge,
                    { backgroundColor: set.is_warmup ? colors.warningLight : colors.surfaceSecondary },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <Text style={[styles.setNumText, { color: set.is_warmup ? colors.warning : colors.textSecondary }]}>
                    {set.is_warmup ? "W" : workingSetNumber(ex.sets, idx)}
                  </Text>
                  {set.effort_level != null && ex.exercise_type !== "cardio" && (
                    <Text style={[styles.setRpeText, { color: colors.primary }]}>@{set.effort_level}</Text>
                  )}
                </Pressable>
                {ex.exercise_type === "cardio" ? (
                  <CardioEditInputs
                    set={set}
                    distanceUnit={distanceUnit}
                    colors={colors}
                    onCommit={(dist, dur) => handleCardioChange(set, dist, dur)}
                  />
                ) : (
                  <>
                  <TextInput
                    style={[styles.setInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground, flex: 1 }]}
                    value={set.weight ?? formatNumberInput(toDisplay(set.weight_lbs))}
                    onChangeText={(v) => updateSetLocal(set.session_set_id, "weight", v)}
                    onBlur={() => handleWeightBlur(set)}
                    accessibilityLabel={`${set.is_warmup ? "Warm-up set" : `Set ${workingSetNumber(ex.sets, idx)}`} weight in ${unitLabel}`}
                    placeholder="—"
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="decimal-pad"
                    selectTextOnFocus
                  />
                  <TextInput
                    style={[styles.setInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground, flex: 1 }]}
                    value={set.reps}
                    onChangeText={(v) => updateSetLocal(set.session_set_id, "reps", v)}
                    onBlur={() => handleRepsBlur(set)}
                    accessibilityLabel={`${set.is_warmup ? "Warm-up set" : `Set ${workingSetNumber(ex.sets, idx)}`} reps`}
                    placeholder="—"
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="number-pad"
                    selectTextOnFocus
                  />
                  </>
                )}
                <Pressable
                  hitSlop={6}
                  onPress={() => handleToggleCompleted(set)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: set.completed }}
                  accessibilityLabel={set.completed ? "Set done. Tap to mark not done" : "Set not done. Tap to mark done"}
                  style={({ pressed }) => [
                    styles.doneBox,
                    set.completed
                      ? { backgroundColor: colors.success, borderColor: colors.success }
                      : { borderColor: colors.border, backgroundColor: colors.inputBackground },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  {set.completed && <Ionicons name="checkmark" size={16} color="#fff" />}
                </Pressable>
                <Pressable
                  hitSlop={8}
                  onPress={() => handleRemoveSet(ex, set)}
                  accessibilityRole="button"
                  accessibilityLabel="Remove set"
                  style={({ pressed }) => [{ width: 28, alignItems: "center" }, pressed && { opacity: 0.5 }]}
                >
                  <Ionicons name="remove-circle-outline" size={20} color={colors.danger} />
                </Pressable>
              </View>
            ))}

            {/* Add set */}
            <Pressable
              style={({ pressed }) => [styles.addSetRow, pressed && { opacity: 0.5 }]}
              onPress={() => handleAddSet(ex)}
            >
              <Ionicons name="add" size={15} color={colors.primary} />
              <Text style={[styles.addSetText, { color: colors.primary }]}>Add Set</Text>
            </Pressable>
          </View>
        ))}

        {/* Add exercise */}
        <Pressable
          style={({ pressed }) => [
            styles.addExerciseBtn,
            { borderColor: colors.border, backgroundColor: colors.surface },
            pressed && { opacity: 0.7 },
          ]}
          onPress={() => {
            pickerModeRef.current = "add";
            setShowPicker(true);
          }}
        >
          <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
          <Text style={[styles.addExerciseText, { color: colors.primary }]}>Add Exercise</Text>
        </Pressable>
      </ScrollView>

      {/* Exercise options bottom sheet */}
      <Modal
        visible={exerciseOptionsVisible}
        transparent
        animationType="slide"
        onRequestClose={closeExerciseOptions}
      >
        <Pressable style={modalStyles.overlay} onPress={closeExerciseOptions}>
          <Pressable style={[modalStyles.sheet, { backgroundColor: colors.surface }]} onPress={() => {}}>
            <View style={[modalStyles.handle, { backgroundColor: colors.border }]} />
            <Text style={[modalStyles.title, { color: colors.textSecondary }]} numberOfLines={1}>
              {selectedExercise?.exercise_name}
            </Text>

            <Pressable
              style={[modalStyles.option, { borderBottomColor: colors.border }]}
              onPress={() => {
                pickerModeRef.current = "replace";
                replaceTargetRef.current = selectedExercise;
                closeExerciseOptions();
                setShowPicker(true);
              }}
            >
              <View style={[modalStyles.iconWrap, { backgroundColor: colors.primaryLight }]}>
                <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
              </View>
              <Text style={[modalStyles.optionLabel, { color: colors.text }]}>Replace Exercise</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>

            <Pressable
              style={[modalStyles.option, { borderBottomColor: colors.border }]}
              onPress={() => {
                if (selectedExercise) handleRemoveExercise(selectedExercise);
              }}
            >
              <View style={[modalStyles.iconWrap, { backgroundColor: colors.dangerLight }]}>
                <Ionicons name="trash-outline" size={16} color={colors.danger} />
              </View>
              <Text style={[modalStyles.optionLabel, { color: colors.danger }]}>Remove Exercise</Text>
            </Pressable>

            <Pressable
              style={[modalStyles.cancel, { backgroundColor: colors.surfaceSecondary }]}
              onPress={closeExerciseOptions}
            >
              <Text style={[modalStyles.cancelText, { color: colors.text }]}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Set options (tap a set number) */}
      {(() => {
        const menuEx = setMenu ? exercises.find((e) => e.session_exercise_id === setMenu.exerciseId) : undefined;
        const menuIdx = menuEx ? menuEx.sets.findIndex((x) => x.session_set_id === setMenu!.setId) : -1;
        const menuSet = menuEx && menuIdx >= 0 ? menuEx.sets[menuIdx] : undefined;
        const close = () => setSetMenu(null);
        return (
          <ActionSheet
            visible={!!menuSet}
            onClose={close}
            title={menuSet && menuEx ? `${menuEx.exercise_name} · ${menuSet.is_warmup ? "Warm-up" : `Set ${workingSetNumber(menuEx.sets, menuIdx)}`}` : undefined}
          >
            {menuSet && (
              <SheetOption
                emoji="🔥"
                tone="warning"
                label={menuSet.is_warmup ? "Remove Warmup" : "Mark as Warmup"}
                onPress={() => { close(); handleSetFlags(menuSet, { is_warmup: !menuSet.is_warmup }); }}
              />
            )}
            {menuSet && menuEx?.exercise_type !== "cardio" && (
              <RpeOption
                value={menuSet.effort_level}
                onPick={(rpe) => { close(); handleSetFlags(menuSet, { effort_level: rpe }); }}
              />
            )}
            {menuSet && menuEx && (
              <SheetOption
                icon="trash-outline"
                tone="danger"
                label="Remove Set"
                last
                onPress={() => { close(); handleRemoveSet(menuEx, menuSet); }}
              />
            )}
          </ActionSheet>
        );
      })()}

      {/* Progress Photo Modal */}
      <ProgressPhotoModal
        visible={showPhotoModal}
        isUploading={photoUploading}
        onPhoto={handlePhoto}
        onSkip={() => setShowPhotoModal(false)}
      />

      {/* Exercise Picker */}
      <ExercisePicker
        visible={showPicker}
        onSelect={(exercise) => {
          if (pickerModeRef.current === "replace") {
            pickerModeRef.current = "add";
            handleReplaceExercise(exercise);
          } else {
            handleAddExercise(exercise);
          }
        }}
        onClose={() => {
          pickerModeRef.current = "add";
          replaceTargetRef.current = null;
          setShowPicker(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  doneBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 56,
    paddingBottom: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: "700", textAlign: "center" },
  doneBtn: { fontSize: 16, fontWeight: "700", minWidth: 50, textAlign: "right" },

  metaSection: {
    padding: 16,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  nameInput: {
    borderWidth: 1, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 16, fontWeight: "600",
  },
  notesInput: {
    borderWidth: 1, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, minHeight: 72, textAlignVertical: "top",
  },

  exerciseBlock: {
    paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  exerciseHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  exerciseName: { flex: 1, fontSize: 15, fontWeight: "700", marginRight: 8 },

  setHeaderRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6, paddingHorizontal: 2 },
  setColLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.4 },

  setRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  setNumBadge: {
    width: 28, height: 28, borderRadius: 6,
    alignItems: "center", justifyContent: "center",
  },
  setNumText: { fontSize: 12, fontWeight: "700" },
  setRpeText: { fontSize: 9, fontWeight: "700", marginTop: -1 },
  setInput: {
    // minWidth 0 lets flex shrink web inputs below their intrinsic width.
    minWidth: 0,
    borderWidth: 1, borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 8,
    fontSize: 15, textAlign: "center",
  },

  addSetRow: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingVertical: 8, paddingHorizontal: 2,
  },
  addSetText: { fontSize: 14, fontWeight: "600" },

  addExerciseBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 8, marginHorizontal: 16, marginTop: 20,
    paddingVertical: 14, borderRadius: 12, borderWidth: 1,
  },
  addExerciseText: { fontSize: 15, fontWeight: "700" },

  photoPreview: {
    width: "100%", aspectRatio: 3 / 4,
    borderRadius: 10, overflow: "hidden",
    backgroundColor: "#000",
  },
  photoActions: {
    flexDirection: "row", gap: 8, marginTop: 8,
  },
  photoBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, paddingVertical: 9, borderRadius: 8,
  },
  photoBtnText: { fontSize: 14, fontWeight: "600" },
  addPhotoBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 8, paddingVertical: 12, borderRadius: 10, borderWidth: 1,
  },
  addPhotoBtnText: { fontSize: 14, fontWeight: "600" },
});

const modalStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 34, paddingTop: 12 },
  handle: { width: 36, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 12 },
  title: { fontSize: 13, fontWeight: "600", paddingHorizontal: 20, paddingBottom: 10 },
  option: {
    flexDirection: "row", alignItems: "center", gap: 14,
    paddingVertical: 14, paddingHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconWrap: { width: 34, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  optionLabel: { flex: 1, fontSize: 16, fontWeight: "500" },
  cancel: {
    marginHorizontal: 16, marginTop: 10, paddingVertical: 14,
    borderRadius: 12, alignItems: "center",
  },
  cancelText: { fontSize: 16, fontWeight: "600" },
});

// ─── Cardio set inputs (distance + h:mm:ss) ─────────────────────────────────
// Cardio sets used to show as weight/reps here, so a past run couldn't be
// corrected at all.

function CardioEditInputs({
  set, distanceUnit, colors, onCommit,
}: {
  set: EditSet;
  distanceUnit: DistanceUnit;
  colors: any;
  onCommit: (distanceMeters: number | null, durationSeconds: number | null) => void;
}) {
  const shownDist = distanceInputText(set.distance_meters, distanceUnit);
  const [dist, setDist] = useState(shownDist);
  const [digits, setDigits] = useState(() => secondsToDigits(set.duration_seconds));

  useEffect(() => { setDist(shownDist); }, [shownDist]);
  useEffect(() => { setDigits(secondsToDigits(set.duration_seconds)); }, [set.duration_seconds]);

  const commit = () => {
    // Keep the stored meters when the visible distance wasn't touched.
    const meters = resolveDistanceMeters(dist, set.distance_meters, distanceUnit);
    const secs = digitsToSeconds(digits);
    onCommit(meters, secs > 0 ? secs : null);
  };
  useCommitOnUnmount(commit);

  const inputStyle = [styles.setInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground, flex: 1 }];
  return (
    <>
      <TextInput
        style={inputStyle}
        value={dist}
        onChangeText={setDist}
        onBlur={commit}
        placeholder="0.00"
        placeholderTextColor={colors.textTertiary}
        keyboardType="decimal-pad"
        selectTextOnFocus
        accessibilityLabel={`Set ${set.set_number} distance in ${distanceUnit}`}
      />
      <TextInput
        style={inputStyle}
        value={formatDigits(digits)}
        onChangeText={(t) => setDigits(t.replace(/\D/g, "").replace(/^0+/, "").slice(0, 6))}
        onBlur={commit}
        placeholder="00:00:00"
        placeholderTextColor={colors.textTertiary}
        keyboardType="number-pad"
        accessibilityLabel={`Set ${set.set_number} duration`}
      />
    </>
  );
}
