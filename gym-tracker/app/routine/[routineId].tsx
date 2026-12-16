import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { db } from "@/backend/db";
import { useCommitOnUnmount } from "@/utils/useCommitOnUnmount";
import { useTheme } from "@/theme/ThemeContext";
import { useHeaderTop } from "@/utils/useHeaderTop";
import { useGuardedPress } from "@/utils/pressGuard";
import ExercisePicker from "@/components/ExercisePicker";
import ConfirmModal from "@/components/ConfirmModal";
import { useActiveWorkout } from "@/utils/ActiveWorkoutContext";
import { useUnits, useDistanceUnit } from "@/utils/units";
import { formatNumberInput, parseDecimalInput, parseIntInput } from "@/utils/numberInput";
import { createSerialQueue, nextSetNumber, renumberChanges, workingSetNumber } from "@/utils/setNumbers";
import { logError } from "@/utils/log";
import { showAlert } from "@/utils/alert";
import { loadBarWeight, usesBarbell, warmupPlan } from "@/utils/warmups";
import { digitsToSeconds, formatDigits, formatDistance, formatDuration, kmToMeters, metersToDisplay, milesToMeters, secondsToDigits } from "@/utils/cardioUtils";
import { goBack } from "@/utils/nav";

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function RoutineScreen() {
  const headerTop = useHeaderTop();
  const router = useRouter();
  const {
    routineId: routineIdParam,
    routineName: routineNameParam,
    description: descriptionParam,
    mode: modeParam,
  } = useLocalSearchParams<{ routineId: string; routineName: string; description?: string; mode?: string }>();
  const routineId = parseInt(routineIdParam, 10);
  const { colors } = useTheme();
  const { label: unitLabel, unit, toDisplay, toStorage } = useUnits();
  const { distanceUnit } = useDistanceUnit();

  const scrollRef = useRef<ScrollView>(null);

  // ── Mode ──
  const [isEditing, setIsEditing] = useState(modeParam === "edit");

  // ── Display state (view mode shows these) ──
  const [displayName, setDisplayName] = useState(routineNameParam ?? "Routine");
  const [displayDesc, setDisplayDesc] = useState(descriptionParam ?? "");

  // ── Edit state (edit mode uses these) ──
  const [editableName, setEditableName] = useState(routineNameParam ?? "Routine");
  const [editableDesc, setEditableDesc] = useState(descriptionParam ?? "");

  // ── Data ──
  const [exercises, setExercises] = useState<any[]>([]);
  const [exerciseSets, setExerciseSets] = useState<Record<number, any[]>>({});
  const { activeWorkout } = useActiveWorkout();
  const [showInProgress, setShowInProgress] = useState(false);
  const exerciseSetsRef = useRef(exerciseSets);
  exerciseSetsRef.current = exerciseSets;
  const setJobs = useRef(createSerialQueue()).current;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ── UI flags ──
  const [showExercisePicker, setShowExercisePicker] = useState(false);
  const [showDeleteRoutine, setShowDeleteRoutine] = useState(false);
  const [startingWorkout, setStartingWorkout] = useState(false);
  const [exerciseOptionsVisible, setExerciseOptionsVisible] = useState(false);
  const [selectedExerciseForOptions, setSelectedExerciseForOptions] = useState<any>(null);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);

  const exercisePickerModeRef = useRef<"add" | "replace">("add");
  const replaceTargetRef = useRef<any>(null);

  // ─── Data loading ─────────────────────────────────────────────────────────

  const isEditingRef = useRef(isEditing);
  isEditingRef.current = isEditing;

  // Once loaded, coming back to the screen refreshes quietly. A full-screen
  // spinner on every focus lost the scroll position.
  const loadedRef = useRef(false);
  // A first load that failed shows Try Again, not an empty routine with an
  // enabled Start Routine.
  const [loadFailed, setLoadFailed] = useState(false);
  const loadData = async () => {
    if (!loadedRef.current) setLoading(true);
    setLoadFailed(false);
    setError(null);
    const [{ data: exData, error: exErr }, { data: routines }] = await Promise.all([
      db.getRoutineExercises(routineId),
      db.getRoutines(),
    ]);
    if (exErr) {
      setError(exErr.message);
      if (!loadedRef.current) setLoadFailed(true);
      setLoading(false);
      return;
    }
    // The name and description came only from the route params, so after a
    // rename a web reload showed the old name, and saving the name alone
    // wrote the stale description back. Use the saved routine when we have it.
    const saved = (routines ?? []).find((r: any) => r.routine_id === routineId);
    if (saved && !isEditingRef.current) {
      const name = saved.routine_name ?? "Routine";
      const desc = saved.description ?? "";
      setDisplayName(name);
      setDisplayDesc(desc);
      setEditableName(name);
      setEditableDesc(desc);
    }
    const exs = exData ?? [];
    setExercises(exs);

    const setsResults = await Promise.all(
      exs.map((ex: any) => db.getRoutineExerciseSets(ex.routine_exercise_id))
    );
    // A failed read used to show the exercise with no sets, and Add Set then
    // reused set number 1.
    const setsErr = setsResults.find((r: any) => r.error)?.error;
    if (setsErr) {
      setError(setsErr.message ?? "Failed to load sets");
      if (!loadedRef.current) setLoadFailed(true);
      setLoading(false);
      return;
    }
    const setsMap: Record<number, any[]> = {};
    exs.forEach((ex: any, i: number) => {
      setsMap[ex.routine_exercise_id] = setsResults[i].data ?? [];
    });
    setExerciseSets(setsMap);
    loadedRef.current = true;
    setLoading(false);
  };

  // Stable, so the set callbacks below (and the memoized rows) don't change
  // on every render.
  const reloadSetsForExercise = useCallback(async (routineExerciseId: number) => {
    const { data } = await db.getRoutineExerciseSets(routineExerciseId);
    exerciseSetsRef.current = { ...exerciseSetsRef.current, [routineExerciseId]: data ?? [] };
    setExerciseSets((prev) => ({ ...prev, [routineExerciseId]: data ?? [] }));
  }, []);

  // Reload on focus; loadData reads the route param, which doesn't change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { loadData(); }, []));

  // ─── Mode transitions ──────────────────────────────────────────────────────

  const enterEditMode = () => {
    setViewMenuOpen(false);
    setEditableName(displayName);
    setEditableDesc(displayDesc);
    setIsEditing(true);
  };

  const exitEditMode = () => {
    if (modeParam === "edit") {
      goBack(router);
    } else {
      // Revert unsaved name/desc changes and return to view
      setEditableName(displayName);
      setEditableDesc(displayDesc);
      setIsEditing(false);
    }
  };

  /** Saves only the fields that changed. False if the save failed. */
  const handleSaveNameDesc = async (): Promise<boolean> => {
    const trimmedName = editableName.trim();
    if (!trimmedName) return true;
    const trimmedDesc = editableDesc.trim();
    const updates: { routine_name?: string; description?: string | null } = {};
    if (trimmedName !== displayName) updates.routine_name = trimmedName;
    if (trimmedDesc !== displayDesc) updates.description = trimmedDesc || null;
    if (Object.keys(updates).length === 0) return true;
    const { error: err } = await db.updateRoutine(routineId, updates);
    if (err) { setError(err.message); return false; }
    setDisplayName(trimmedName);
    setDisplayDesc(trimmedDesc);
    return true;
  };

  const handleDoneEditing = async () => {
    // Stay in edit mode if the save failed (e.g. offline), so the typed name
    // isn't thrown away.
    if (!(await handleSaveNameDesc())) return;
    // Dismiss keyboard so any focused TextInput fires its onBlur before we switch modes
    Keyboard.dismiss();
    setIsEditing(false);
  };

  // ─── Exercise handlers ─────────────────────────────────────────────────────

  const handleAddExercise = useGuardedPress(async (exercise: any) => {
    setShowExercisePicker(false);
    const exType = exercise.exercise_type ?? exercise.category ?? 'strength';
    const { error: err } = await db.insertRoutineExercise({
      routine_id: routineId,
      exercise_id: exercise.id,
      exercise_name: exercise.name,
      exercise_order: exercises.length === 0 ? 1 : Math.max(...exercises.map((e) => e.exercise_order)) + 1,
      exercise_type: exType,
    });
    if (err) { setError(err.message); return; }
    await loadData();
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 150);
  });

  const handleRemoveExercise = useGuardedPress(async (routineExerciseId: number) => {
    const { error: err } = await db.deleteRoutineExercise(routineExerciseId);
    if (err) { setError(err.message); return; }
    setExercises((prev) => prev.filter((e) => e.routine_exercise_id !== routineExerciseId));
    setExerciseSets((prev) => {
      const next = { ...prev };
      delete next[routineExerciseId];
      return next;
    });
    // Re-read so the offline copy used to start this routine drops it too.
    db.getRoutineExercises(routineId).catch(() => {});
  });

  const openExerciseOptions = useCallback((ex: any) => {
    // Blur a target still being typed so it saves before a menu action
    // (Warm-up Sets reads it); taps reach the menu with the box focused.
    Keyboard.dismiss();
    setSelectedExerciseForOptions(ex);
    setExerciseOptionsVisible(true);
  }, []);

  const closeExerciseOptions = useCallback(() => {
    setExerciseOptionsVisible(false);
    setSelectedExerciseForOptions(null);
  }, []);

  const handleRemoveExerciseFromMenu = useCallback(() => {
    if (!selectedExerciseForOptions) return;
    closeExerciseOptions();
    handleRemoveExercise(selectedExerciseForOptions.routine_exercise_id);
  }, [selectedExerciseForOptions, closeExerciseOptions, handleRemoveExercise]);

  // Move an exercise up or down the routine (the logger has the same).
  // Renumbers 1..n so orders stay distinct even if two collided before.
  // Moves run one at a time from the latest order, so two quick moves on a
  // slow network can't land out of order and leave duplicate positions.
  const exercisesRef = useRef(exercises);
  exercisesRef.current = exercises;
  const moveExercise = (routineExerciseId: number, dir: -1 | 1) => setJobs("order", async () => {
    const prev = exercisesRef.current;
    const idx = prev.findIndex((e) => e.routine_exercise_id === routineExerciseId);
    const other = prev[idx + dir];
    if (idx < 0 || !other) return;
    const swapped = [...prev];
    swapped[idx] = other;
    swapped[idx + dir] = prev[idx];
    const next = swapped.map((e, i) => ({ ...e, exercise_order: i + 1 }));
    const changed = next.filter((e) =>
      prev.find((o) => o.routine_exercise_id === e.routine_exercise_id)?.exercise_order !== e.exercise_order);
    exercisesRef.current = next;
    setExercises(next);
    const results = await Promise.all(changed.map((e) =>
      db.updateRoutineExercise(e.routine_exercise_id, { exercise_order: e.exercise_order })));
    const err = results.find((r: any) => r?.error)?.error;
    if (err) {
      // Offline (routine edits need a connection) or refused, maybe after
      // part of it saved: show what's really stored.
      setError(err.message);
      loadData();
      return;
    }
    // Re-read so the offline copy used to start this routine has the new order.
    db.getRoutineExercises(routineId).catch(() => {});
  });

  const handleReplaceExercise = useGuardedPress(async (exercise: any) => {
    const target = replaceTargetRef.current;
    if (!target) return;
    setShowExercisePicker(false);
    // Swapping squats for a run has to switch the template to distance/time.
    const exType = exercise.exercise_type ?? exercise.category ?? target.exercise_type ?? "strength";
    const { error: err } = await db.updateRoutineExercise(target.routine_exercise_id, {
      exercise_id: exercise.id,
      exercise_name: exercise.name,
      exercise_type: exType,
    });
    if (err) { setError(err.message); replaceTargetRef.current = null; return; }
    setExercises((prev) => prev.map((e) =>
      e.routine_exercise_id === target.routine_exercise_id
        ? { ...e, exercise_id: exercise.id, exercise_name: exercise.name, exercise_type: exType }
        : e
    ));
    replaceTargetRef.current = null;
    // Re-read so starting this routine offline uses the new exercise.
    db.getRoutineExercises(routineId).catch(() => {});
  });

  // Double-tap guard per exercise. One shared guard held for the whole save
  // dropped a quick tap on another exercise's Add Set.
  const lastAddTapRef = useRef<Record<number, number>>({});
  const handleAddSet = (routineExerciseId: number) => {
    const now = Date.now();
    if (now - (lastAddTapRef.current[routineExerciseId] ?? 0) < 300) return;
    lastAddTapRef.current[routineExerciseId] = now;
    return addSetNow(routineExerciseId);
  };
  const addSetNow = (routineExerciseId: number) => setJobs(routineExerciseId, async () => {
    const currentSets = exerciseSetsRef.current[routineExerciseId] ?? [];
    const ex = exercises.find((e) => e.routine_exercise_id === routineExerciseId);
    const isCardio = ex?.exercise_type === 'cardio';
    const { error: err } = await db.insertRoutineExerciseSet({
      routine_exercise_id: routineExerciseId,
      set_number: nextSetNumber(currentSets),
      target_weight: null,
      target_reps: null,
      is_warmup: isCardio ? false : false,
      target_duration_seconds: null,
      target_distance_meters: null,
    });
    if (err) { setError(err.message); return; }
    await reloadSetsForExercise(routineExerciseId);
  });

  const handleDeleteSet = useCallback((routineSetId: number, routineExerciseId: number) => setJobs(routineExerciseId, async () => {
    const remaining = (exerciseSetsRef.current[routineExerciseId] ?? []).filter((s) => s.routine_set_id !== routineSetId);
    // Keep numbers 1..n so new sets don't reuse one and workouts copy back
    // to the right template set.
    const changes = renumberChanges(remaining);
    const renumbered = new Map(changes.map((c) => [c.set.routine_set_id, c.set_number]));
    const apply = (list: any[]) => list
      .filter((s) => s.routine_set_id !== routineSetId)
      .map((s) => (renumbered.has(s.routine_set_id) ? { ...s, set_number: renumbered.get(s.routine_set_id)! } : s));
    exerciseSetsRef.current = { ...exerciseSetsRef.current, [routineExerciseId]: apply(remaining) };
    setExerciseSets((prev) => ({ ...prev, [routineExerciseId]: apply(prev[routineExerciseId] ?? []) }));
    const { error: err } = await db.deleteRoutineExerciseSet(routineSetId);
    if (err) { setError(err.message); reloadSetsForExercise(routineExerciseId); return; }
    for (const c of changes) {
      const { error: numErr } = await db.updateRoutineExerciseSet(c.set.routine_set_id, { set_number: c.set_number });
      if (numErr) logError("routine.deleteSet.renumber", numErr);
    }
  }), [reloadSetsForExercise, setJobs]);

  // "Warm-up Sets" (the logger has the same): plan the ramp up to the first
  // working set's target once, in the routine, instead of every workout.
  // The routine's existing warm-ups are replaced.
  const addWarmupSets = useGuardedPress((ex: any) => setJobs(ex.routine_exercise_id, async () => {
    const id = ex.routine_exercise_id;
    const sets = [...(exerciseSetsRef.current[id] ?? [])].sort((a, b) => a.set_number - b.set_number);
    const firstWork = sets.find((s) => !s.is_warmup);
    const working = toDisplay(firstWork?.target_weight ?? null);
    if (working == null || working <= 0) {
      showAlert("Add a working weight", "Type the target weight for your first working set, then add warm-up sets.");
      return;
    }
    const bar = usesBarbell(ex.exercise_id) ? await loadBarWeight(unit) : 0;
    const plan = warmupPlan(working, unit, bar);
    if (plan.length === 0) {
      showAlert("No warm-ups needed", `${working} ${unitLabel} is light enough to start with.`);
      return;
    }
    setError(null);
    const fail = async (message: string) => {
      setError(message);
      await reloadSetsForExercise(id);
    };
    for (const s of sets.filter((x) => x.is_warmup)) {
      const { error: err } = await db.deleteRoutineExerciseSet(s.routine_set_id);
      if (err) return fail(err.message);
    }
    // Working sets shift to follow the new warm-ups. Each goes past every
    // number in use first, then to its place, so two sets never share one.
    const work = sets.filter((s) => !s.is_warmup);
    const moves = work.map((s, i) => ({ s, n: plan.length + i + 1 })).filter(({ s, n }) => s.set_number !== n);
    const parkAt = Math.max(0, ...sets.map((s) => s.set_number), plan.length + work.length) + 1;
    for (const pass of [0, 1]) {
      for (let i = 0; i < moves.length; i++) {
        const { s, n } = moves[i];
        const { error: err } = await db.updateRoutineExerciseSet(s.routine_set_id, { set_number: pass === 0 ? parkAt + i : n });
        if (err) return fail(err.message);
      }
    }
    for (let i = 0; i < plan.length; i++) {
      const { error: err } = await db.insertRoutineExerciseSet({
        routine_exercise_id: id,
        set_number: i + 1,
        target_weight: toStorage(plan[i].weight),
        target_reps: plan[i].reps,
        is_warmup: true,
        target_duration_seconds: null,
        target_distance_meters: null,
      });
      if (err) return fail(err.message);
    }
    await reloadSetsForExercise(id);
  }), 300);

  const handleUpdateSet = useCallback(async (
    routineSetId: number,
    routineExerciseId: number,
    updates: { target_reps?: number | null; target_weight?: number | null; is_warmup?: boolean; target_duration_seconds?: number | null; target_distance_meters?: number | null }
  ) => {
    setExerciseSets((prev) => ({
      ...prev,
      [routineExerciseId]: (prev[routineExerciseId] ?? []).map((s) =>
        s.routine_set_id === routineSetId ? { ...s, ...updates } : s
      ),
    }));
    const { error: err } = await db.updateRoutineExerciseSet(routineSetId, updates);
    if (err) { setError(err.message); reloadSetsForExercise(routineExerciseId); }
  }, [reloadSetsForExercise]);

  const handleStartWorkout = useGuardedPress(async () => {
    // Only one workout at a time; a second one would strand the first.
    if (activeWorkout) { setShowInProgress(true); return; }
    setStartingWorkout(true);
    const { data: { user } } = await db.getUser();
    if (!user) { setError("Not authenticated"); setStartingWorkout(false); return; }
    const { data: session, error: err } = await db.startWorkoutFromRoutine(routineId, user.id);
    if (err) { setError(err.message); setStartingWorkout(false); return; }
    setStartingWorkout(false);
    router.replace({ pathname: "/workout", params: { sessionId: String(session.session_id) } });
  }, 1000);

  const handleDeleteRoutine = useGuardedPress(async () => {
    setShowDeleteRoutine(false);
    const { error: err } = await db.deleteRoutine(routineId);
    if (err) { setError(err.message); return; }
    goBack(router);
  });

  // ─── Loading ───────────────────────────────────────────────────────────────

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
        <Text style={{ color: colors.text, fontSize: 17, fontWeight: "700", marginTop: 12 }}>Couldn&apos;t load this routine</Text>
        {error ? (
          <Text style={{ color: colors.textSecondary, fontSize: 14, marginTop: 6, textAlign: "center" }}>{error}</Text>
        ) : null}
        <Pressable
          onPress={() => loadData()}
          style={{ marginTop: 20, paddingHorizontal: 28, paddingVertical: 12, borderRadius: 10, backgroundColor: colors.primary }}
          accessibilityRole="button"
        >
          <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>Try Again</Text>
        </Pressable>
        <Pressable onPress={() => goBack(router)} style={{ marginTop: 14 }} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontWeight: "600" }}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      {/* ── Header ── */}
      {isEditing ? (
        <View style={[styles.header, { paddingTop: headerTop, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
          <Pressable onPress={exitEditMode} hitSlop={8} style={styles.headerBack}>
            <Text style={[styles.cancelText, { color: colors.primary }]}>Cancel</Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Edit Routine</Text>
          <View style={styles.headerRight}>
            <Pressable
              style={[styles.donePill, { backgroundColor: colors.primary }]}
              onPress={handleDoneEditing}
            >
              <Text style={styles.donePillText}>Done</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={[styles.header, { paddingTop: headerTop, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
          <Pressable onPress={() => goBack(router)} hitSlop={8} style={styles.headerBack} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="chevron-down" size={22} color={colors.textSecondary} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
            {displayName}
          </Text>
          <View style={styles.headerRight}>
            <Pressable onPress={() => setViewMenuOpen(true)} hitSlop={8} style={styles.menuBtn} accessibilityRole="button" accessibilityLabel="Routine options">
              <Ionicons name="ellipsis-vertical" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
        </View>
      )}

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {error && (
          // Tap to dismiss: a refused edit's message used to stay up after
          // later edits went through.
          <Pressable
            style={[styles.errorBanner, { backgroundColor: colors.dangerLight, flexDirection: "row", alignItems: "center", gap: 8 }]}
            onPress={() => setError(null)}
            accessibilityRole="button"
            accessibilityLabel={`${error}. Dismiss`}
          >
            <Text style={[styles.errorText, { color: colors.danger, flex: 1 }]}>{error}</Text>
            <Ionicons name="close" size={16} color={colors.danger} />
          </Pressable>
        )}

        {/* ── Edit mode: name + description inputs ── */}
        {isEditing && (
          <View style={[styles.nameCard, { backgroundColor: colors.surface }]}>
            <TextInput
              style={[styles.nameInput, { color: colors.text, borderBottomColor: colors.border }]}
              value={editableName}
              onChangeText={setEditableName}
              placeholder="Routine name"
              placeholderTextColor={colors.textTertiary}
              returnKeyType="done"
            />
            <TextInput
              style={[styles.descInput, { color: colors.textSecondary }]}
              value={editableDesc}
              onChangeText={setEditableDesc}
              placeholder="Add description (optional)"
              placeholderTextColor={colors.textTertiary}
              returnKeyType="done"
              multiline
            />
          </View>
        )}

        {/* ── View mode: description + Start button ── */}
        {!isEditing && (
          <>
            {displayDesc ? (
              <Text style={[styles.viewDesc, { color: colors.textSecondary }]}>{displayDesc}</Text>
            ) : null}
            <Pressable
              style={[styles.startBtn, { backgroundColor: colors.primary }, startingWorkout && { opacity: 0.6 }]}
              onPress={handleStartWorkout}
              disabled={startingWorkout}
            >
              <Ionicons name="play" size={16} color="#fff" style={{ marginRight: 6 }} />
              <Text style={styles.startBtnText}>{startingWorkout ? "Starting…" : "Start Routine"}</Text>
            </Pressable>
          </>
        )}

        {/* ── Empty state ── */}
        {exercises.length === 0 && (
          <View style={styles.emptyState}>
            <Ionicons name="barbell-outline" size={40} color={colors.textTertiary} />
            <Text style={[styles.emptyText, { color: colors.textTertiary }]}>No exercises yet</Text>
            {isEditing && (
              <Text style={[styles.emptySubText, { color: colors.textTertiary }]}>
                Tap “Add Exercise” to build your routine
              </Text>
            )}
          </View>
        )}

        {/* ── Exercise cards ── */}
        {exercises.map((ex) => {
          const sets = exerciseSets[ex.routine_exercise_id] ?? [];
          const isCardio = ex.exercise_type === 'cardio';
          return (
            <View key={ex.routine_exercise_id} style={[styles.exerciseCard, { backgroundColor: colors.surface }]}>
              {/* Exercise name row */}
              <View style={styles.exerciseHeaderRow}>
                <Pressable
                  style={styles.exerciseNameBtn}
                  onPress={() =>
                    router.push({
                      pathname: "/exercise-detail/[exerciseId]",
                      params: { exerciseId: ex.exercise_id, exerciseName: ex.exercise_name, exerciseType: ex.exercise_type ?? "" },
                    })
                  }
                >
                  <Text style={[styles.exerciseName, { color: colors.primary }]}>
                    {ex.exercise_name}
                  </Text>
                </Pressable>
                {isEditing && (
                  <Pressable
                    onPress={() => openExerciseOptions(ex)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`${ex.exercise_name} options`}
                  >
                    <Ionicons name="ellipsis-horizontal" size={20} color={colors.textTertiary} />
                  </Pressable>
                )}
              </View>

              {/* Column headers (not over an empty list when just viewing) */}
              {(isEditing || sets.length > 0) && (
              <View style={[styles.colHeaders, { borderBottomColor: colors.border }]}>
                <Text style={[styles.colHeader, styles.colSet, { color: colors.textTertiary }]}>SET</Text>
                {isCardio ? (
                  <>
                    <Text style={[styles.colHeader, styles.colWeight, { color: colors.textTertiary }]}>DIST ({distanceUnit})</Text>
                    <Text style={[styles.colHeader, styles.colReps, { color: colors.textTertiary }]}>DURATION</Text>
                  </>
                ) : (
                  <>
                    <Text style={[styles.colHeader, styles.colWeight, { color: colors.textTertiary }]}>{unitLabel.toUpperCase()}</Text>
                    <Text style={[styles.colHeader, styles.colReps, { color: colors.textTertiary }]}>REPS</Text>
                  </>
                )}
                {isEditing && !isCardio && (
                  <>
                    <Text style={[styles.colHeader, styles.colW, { color: colors.textTertiary }]}>W</Text>
                    <View style={styles.colDel} />
                  </>
                )}
                {isEditing && isCardio && (
                  <View style={styles.colDel} />
                )}
              </View>
              )}

              {/* Set rows */}
              {sets.map((set, idx) => {
                const number = isCardio ? idx + 1 : workingSetNumber(sets, idx) ?? idx + 1;
                return isEditing ? (
                  isCardio ? (
                    <CardioTemplateSetRow
                      key={set.routine_set_id}
                      set={set}
                      number={number}
                      routineExerciseId={ex.routine_exercise_id}
                      onUpdate={handleUpdateSet}
                      onDelete={handleDeleteSet}
                      colors={colors}
                    />
                  ) : (
                    <TemplateSetRow
                      key={set.routine_set_id}
                      set={set}
                      number={number}
                      routineExerciseId={ex.routine_exercise_id}
                      onUpdate={handleUpdateSet}
                      onDelete={handleDeleteSet}
                      colors={colors}
                    />
                  )
                ) : (
                  isCardio ? (
                    <CardioViewSetRow key={set.routine_set_id} set={set} number={number} colors={colors} />
                  ) : (
                    <ViewSetRow key={set.routine_set_id} set={set} number={number} colors={colors} />
                  )
                );
              })}

              {!isEditing && sets.length === 0 && (
                <Text style={{ color: colors.textTertiary, fontSize: 13, paddingHorizontal: 16, paddingVertical: 12 }}>
                  No sets planned. You&apos;ll add them during the workout, or edit the routine to plan them.
                </Text>
              )}

              {/* Add Set (edit only) */}
              {isEditing && (
                <Pressable
                  style={[styles.addSetRow, { borderTopColor: colors.border }]}
                  onPress={() => handleAddSet(ex.routine_exercise_id)}
                >
                  <Ionicons name="add-circle-outline" size={16} color={colors.primary} />
                  <Text style={[styles.addSetText, { color: colors.primary }]}>Add Set</Text>
                </Pressable>
              )}
            </View>
          );
        })}

        {/* ── Add Exercise card (edit only) ── */}
        {isEditing && (
          <Pressable
            style={[styles.addExCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={() => setShowExercisePicker(true)}
          >
            <View style={[styles.addExIconWrap, { backgroundColor: colors.primaryLight }]}>
              <Ionicons name="add" size={20} color={colors.primary} />
            </View>
            <Text style={[styles.addExText, { color: colors.primary }]}>Add Exercise</Text>
          </Pressable>
        )}

        {/* ── Delete Routine button (edit only) ── */}
        {isEditing && (
          <Pressable style={styles.deleteRoutineBtn} onPress={() => setShowDeleteRoutine(true)}>
            <Ionicons name="trash-outline" size={15} color={colors.danger} />
            <Text style={[styles.deleteRoutineText, { color: colors.danger }]}>Delete Routine</Text>
          </Pressable>
        )}
      </ScrollView>

      {/* ── Exercise picker ── */}
      <ExercisePicker
        visible={showExercisePicker}
        onSelect={(exercise) => {
          if (exercisePickerModeRef.current === "replace") {
            exercisePickerModeRef.current = "add";
            handleReplaceExercise(exercise);
          } else {
            handleAddExercise(exercise);
          }
        }}
        onClose={() => {
          exercisePickerModeRef.current = "add";
          replaceTargetRef.current = null;
          setShowExercisePicker(false);
        }}
      />

      {/* ── Exercise options bottom sheet (edit only) ── */}
      <Modal visible={exerciseOptionsVisible} transparent animationType="slide" onRequestClose={closeExerciseOptions}>
        <Pressable style={modalStyles.overlay} onPress={closeExerciseOptions}>
          {/* A Pressable so taps between the buttons don't reach the backdrop. */}
          <Pressable style={[modalStyles.sheet, { backgroundColor: colors.surface }]} onPress={() => {}}>
            <View style={[modalStyles.handle, { backgroundColor: colors.border }]} />
            <Text style={[modalStyles.sheetTitle, { color: colors.textSecondary }]} numberOfLines={1}>
              {selectedExerciseForOptions?.exercise_name}
            </Text>
            {(() => {
              const idx = exercises.findIndex((e) => e.routine_exercise_id === selectedExerciseForOptions?.routine_exercise_id);
              const btn = (dir: -1 | 1, icon: "arrow-up" | "arrow-down", label: string, disabled: boolean) => (
                <Pressable
                  disabled={disabled}
                  onPress={() => {
                    const ex = selectedExerciseForOptions;
                    closeExerciseOptions();
                    if (ex) moveExercise(ex.routine_exercise_id, dir);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ disabled }}
                  hitSlop={6}
                  style={{ padding: 8, borderRadius: 8, backgroundColor: colors.surfaceSecondary, opacity: disabled ? 0.35 : 1 }}
                >
                  <Ionicons name={icon} size={16} color={colors.text} />
                </Pressable>
              );
              return (
                <View style={[modalStyles.option, { borderBottomColor: colors.border, gap: 10 }]}>
                  <View style={[modalStyles.iconWrap, { backgroundColor: colors.primaryLight }]}>
                    <Ionicons name="reorder-three-outline" size={16} color={colors.primary} />
                  </View>
                  <Text style={[modalStyles.optionLabel, { color: colors.text }]}>Reorder</Text>
                  {btn(-1, "arrow-up", "Move up", idx <= 0)}
                  {btn(1, "arrow-down", "Move down", idx < 0 || idx >= exercises.length - 1)}
                </View>
              );
            })()}
            {selectedExerciseForOptions && selectedExerciseForOptions.exercise_type !== "cardio" && selectedExerciseForOptions.exercise_type !== "stretching" && (
              <Pressable
                style={[modalStyles.option, { borderBottomColor: colors.border }]}
                onPress={() => {
                  const ex = selectedExerciseForOptions;
                  closeExerciseOptions();
                  addWarmupSets(ex);
                }}
                accessibilityRole="button"
              >
                <View style={[modalStyles.iconWrap, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name="flame-outline" size={16} color={colors.primary} />
                </View>
                <Text style={[modalStyles.optionLabel, { color: colors.text }]}>Warm-up Sets</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
              </Pressable>
            )}
            <Pressable
              style={[modalStyles.option, { borderBottomColor: colors.border }]}
              onPress={() => {
                exercisePickerModeRef.current = "replace";
                replaceTargetRef.current = selectedExerciseForOptions;
                closeExerciseOptions();
                setShowExercisePicker(true);
              }}
            >
              <View style={[modalStyles.iconWrap, { backgroundColor: colors.primaryLight }]}>
                <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
              </View>
              <Text style={[modalStyles.optionLabel, { color: colors.text }]}>Replace Exercise</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            <Pressable style={modalStyles.option} onPress={handleRemoveExerciseFromMenu}>
              <View style={[modalStyles.iconWrap, { backgroundColor: colors.dangerLight }]}>
                <Ionicons name="trash-outline" size={16} color={colors.danger} />
              </View>
              <Text style={[modalStyles.optionLabel, { color: colors.danger }]}>Remove Exercise</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.danger} style={{ opacity: 0.4 }} />
            </Pressable>
            <Pressable
              style={[modalStyles.cancelBtn, { backgroundColor: colors.surfaceSecondary }]}
              onPress={closeExerciseOptions}
            >
              <Text style={[modalStyles.cancelText, { color: colors.textSecondary }]}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ── View mode options menu ── */}
      <Modal visible={viewMenuOpen} transparent animationType="slide" onRequestClose={() => setViewMenuOpen(false)}>
        <Pressable style={modalStyles.overlay} onPress={() => setViewMenuOpen(false)}>
          <View style={[modalStyles.sheet, { backgroundColor: colors.surface }]}>
            <View style={[modalStyles.handle, { backgroundColor: colors.border }]} />
            <Text style={[modalStyles.sheetTitle, { color: colors.textSecondary }]} numberOfLines={1}>
              {displayName}
            </Text>
            <Pressable
              style={[modalStyles.option, { borderBottomColor: colors.border }]}
              onPress={enterEditMode}
            >
              <View style={[modalStyles.iconWrap, { backgroundColor: colors.primaryLight }]}>
                <Ionicons name="pencil-outline" size={16} color={colors.primary} />
              </View>
              <Text style={[modalStyles.optionLabel, { color: colors.text }]}>Edit Routine</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            <Pressable
              style={modalStyles.option}
              onPress={() => { setViewMenuOpen(false); setShowDeleteRoutine(true); }}
            >
              <View style={[modalStyles.iconWrap, { backgroundColor: colors.dangerLight }]}>
                <Ionicons name="trash-outline" size={16} color={colors.danger} />
              </View>
              <Text style={[modalStyles.optionLabel, { color: colors.danger }]}>Delete Routine</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.danger} style={{ opacity: 0.4 }} />
            </Pressable>
            <Pressable
              style={[modalStyles.cancelBtn, { backgroundColor: colors.surfaceSecondary }]}
              onPress={() => setViewMenuOpen(false)}
            >
              <Text style={[modalStyles.cancelText, { color: colors.textSecondary }]}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* ── Delete confirm ── */}
      <ConfirmModal
        visible={showInProgress}
        title="Workout in Progress"
        message={`"${activeWorkout?.sessionName ?? "Your workout"}" is still running. Finish or discard it before starting another.`}
        confirmText="Resume"
        cancelText="Cancel"
        confirmStyle="primary"
        icon="barbell-outline"
        onConfirm={() => {
          setShowInProgress(false);
          if (activeWorkout) router.push({ pathname: "/workout", params: { sessionId: String(activeWorkout.sessionId) } });
        }}
        onCancel={() => setShowInProgress(false)}
      />

      <ConfirmModal
        visible={showDeleteRoutine}
        title="Delete Routine"
        message={`"${displayName}" will be permanently deleted. This cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        confirmStyle="danger"
        icon="trash-outline"
        onConfirm={handleDeleteRoutine}
        onCancel={() => setShowDeleteRoutine(false)}
      />
    </KeyboardAvoidingView>
  );
}

// ─── ViewSetRow (read-only) ───────────────────────────────────────────────────

const ViewSetRow = memo(function ViewSetRow({ set, number, colors }: { set: any; number: number; colors: any }) {
  const { toDisplay } = useUnits();
  const isWarmup = set.is_warmup === true;
  return (
    <View style={[rowStyles.row, { backgroundColor: isWarmup ? colors.warningLight + "55" : "transparent", borderBottomColor: colors.border }]}>
      <View style={[rowStyles.setNumWrap, isWarmup && { backgroundColor: colors.warningLight }]}>
        <Text style={[rowStyles.setNum, { color: isWarmup ? colors.warning : colors.textTertiary }]}>
          {isWarmup ? "W" : number}
        </Text>
      </View>
      <Text style={[viewRowStyles.cell, { color: colors.text }]}>
        {set.target_weight != null ? String(toDisplay(set.target_weight)) : "—"}
      </Text>
      <Text style={[viewRowStyles.cell, { color: colors.text }]}>
        {set.target_reps != null ? String(set.target_reps) : "—"}
      </Text>
    </View>
  );
});

// ─── CardioViewSetRow (read-only) ────────────────────────────────────────────

const CardioViewSetRow = memo(function CardioViewSetRow({ set, number, colors }: { set: any; number: number; colors: any }) {
  const { distanceUnit } = useDistanceUnit();
  const distLabel = set.target_distance_meters != null ? formatDistance(set.target_distance_meters, distanceUnit) : "—";
  const durLabel = set.target_duration_seconds != null ? formatDuration(set.target_duration_seconds) : "—";
  return (
    <View style={[rowStyles.row, { backgroundColor: "transparent", borderBottomColor: colors.border }]}>
      <View style={rowStyles.setNumWrap}>
        <Text style={[rowStyles.setNum, { color: colors.textTertiary }]}>{number}</Text>
      </View>
      <Text style={[viewRowStyles.cell, { color: colors.text }]}>{distLabel}</Text>
      <Text style={[viewRowStyles.cell, { color: colors.text }]}>{durLabel}</Text>
    </View>
  );
});

// ─── CardioTemplateSetRow (editable) ──────────────────────────────────────────

const CardioTemplateSetRow = memo(function CardioTemplateSetRow({
  set,
  number,
  routineExerciseId,
  onUpdate,
  onDelete,
  colors,
}: {
  set: any;
  number: number;
  routineExerciseId: number;
  onUpdate: (id: number, exId: number, updates: any) => void;
  onDelete: (id: number, exId: number) => void;
  colors: any;
}) {
  // Targets are stored in meters but shown in the user's km/mi setting (this
  // was hard-coded to miles even for km users).
  const { distanceUnit } = useDistanceUnit();
  const shownDistance = set.target_distance_meters != null
    ? String(parseFloat(metersToDisplay(set.target_distance_meters, distanceUnit).toFixed(2)))
    : "";
  const [distance, setDistance] = useState(shownDistance);
  const [digitBuffer, setDigitBuffer] = useState(() => secondsToDigits(set.target_duration_seconds));

  useEffect(() => {
    setDistance(shownDistance);
  }, [shownDistance]);

  useEffect(() => {
    setDigitBuffer(secondsToDigits(set.target_duration_seconds));
  }, [set.target_duration_seconds]);

  const commitDistance = useCallback(() => {
    // Only write when the visible value changed, so a km↔mi round trip
    // doesn't nudge the stored meters on every blur.
    if (distance.trim() === shownDistance) return;
    const val = parseDecimalInput(distance);
    const meters = val == null || val === 0 ? null : distanceUnit === "mi" ? milesToMeters(val) : kmToMeters(val);
    if (meters !== set.target_distance_meters) {
      onUpdate(set.routine_set_id, routineExerciseId, { target_distance_meters: meters });
    } else {
      setDistance(shownDistance);
    }
  }, [distance, shownDistance, distanceUnit, set.target_distance_meters, set.routine_set_id, routineExerciseId, onUpdate]);

  const handleDurationChange = useCallback((text: string) => {
    // Drop display padding zeros so backspace can empty the box ("0:00").
    setDigitBuffer(text.replace(/\D/g, "").replace(/^0+/, "").slice(0, 6));
  }, []);

  const handleDurationBlur = useCallback(() => {
    const secs = digitsToSeconds(digitBuffer);
    if ((secs > 0 ? secs : null) !== set.target_duration_seconds) {
      onUpdate(set.routine_set_id, routineExerciseId, { target_duration_seconds: secs > 0 ? secs : null });
    }
  }, [digitBuffer, set.target_duration_seconds, set.routine_set_id, routineExerciseId, onUpdate]);

  useCommitOnUnmount(() => { commitDistance(); handleDurationBlur(); });

  return (
    <View style={[rowStyles.row, { backgroundColor: "transparent", borderBottomColor: colors.border }]}>
      <View style={rowStyles.setNumWrap}>
        <Text style={[rowStyles.setNum, { color: colors.textTertiary }]}>{number}</Text>
      </View>
      <TextInput
        style={[rowStyles.input, rowStyles.weightCol, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground }]}
        value={distance}
        onChangeText={setDistance}
        onBlur={commitDistance}
        keyboardType="decimal-pad"
        placeholder={distanceUnit}
        placeholderTextColor={colors.textTertiary}
        returnKeyType="done"
      />
      <TextInput
        style={[rowStyles.input, rowStyles.repsCol, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground }]}
        value={formatDigits(digitBuffer)}
        onChangeText={handleDurationChange}
        onBlur={handleDurationBlur}
        keyboardType="number-pad"
        placeholder="00:00:00"
        placeholderTextColor={colors.textTertiary}
        returnKeyType="done"
      />
      <Pressable
        onPress={() => onDelete(set.routine_set_id, routineExerciseId)}
        accessibilityRole="button"
        accessibilityLabel="Remove set"
        hitSlop={6}
        style={rowStyles.deleteBtn}
      >
        <Ionicons name="remove-circle-outline" size={18} color={colors.danger} style={{ opacity: 0.7 }} />
      </Pressable>
    </View>
  );
});

// ─── TemplateSetRow (editable) ────────────────────────────────────────────────

const TemplateSetRow = memo(function TemplateSetRow({
  set,
  number,
  routineExerciseId,
  onUpdate,
  onDelete,
  colors,
}: {
  set: any;
  number: number;
  routineExerciseId: number;
  onUpdate: (id: number, exId: number, updates: any) => void;
  onDelete: (id: number, exId: number) => void;
  colors: any;
}) {
  // Target weights are stored in lbs; edit them in the user's display unit.
  const { unit, toDisplay, toStorage } = useUnits();
  const displayWeight = toDisplay(set.target_weight);
  const [weight, setWeight] = useState(formatNumberInput(displayWeight));
  const [reps, setReps] = useState(formatNumberInput(set.target_reps));

  useEffect(() => {
    setWeight(formatNumberInput(toDisplay(set.target_weight)));
    setReps(formatNumberInput(set.target_reps));
  }, [set.target_weight, set.target_reps, unit, toDisplay]);

  const commitWeight = useCallback(() => {
    const val = parseDecimalInput(weight);
    setWeight(formatNumberInput(val));
    if (val !== displayWeight) onUpdate(set.routine_set_id, routineExerciseId, { target_weight: toStorage(val) });
  }, [weight, displayWeight, toStorage, set.routine_set_id, routineExerciseId, onUpdate]);

  const commitReps = useCallback(() => {
    const val = parseIntInput(reps);
    setReps(formatNumberInput(val));
    if (val !== set.target_reps) onUpdate(set.routine_set_id, routineExerciseId, { target_reps: val });
  }, [reps, set.target_reps, set.routine_set_id, routineExerciseId, onUpdate]);

  useCommitOnUnmount(() => { commitWeight(); commitReps(); });

  const isWarmup = set.is_warmup === true;
  const rowBg = isWarmup ? colors.warningLight + "55" : "transparent";

  return (
    <View style={[rowStyles.row, { backgroundColor: rowBg, borderBottomColor: colors.border }]}>
      <View style={[rowStyles.setNumWrap, isWarmup && { backgroundColor: colors.warningLight }]}>
        <Text style={[rowStyles.setNum, { color: isWarmup ? colors.warning : colors.textTertiary }]}>
          {isWarmup ? "W" : number}
        </Text>
      </View>
      <TextInput
        style={[rowStyles.input, rowStyles.weightCol, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground }]}
        value={weight}
        onChangeText={setWeight}
        onBlur={commitWeight}
        keyboardType="decimal-pad"
        accessibilityLabel={`${isWarmup ? "Warm-up set" : `Set ${number}`} target weight in ${unit}`}
        placeholder="—"
        placeholderTextColor={colors.textTertiary}
        returnKeyType="done"
      />
      <TextInput
        style={[rowStyles.input, rowStyles.repsCol, { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBackground }]}
        value={reps}
        onChangeText={setReps}
        onBlur={commitReps}
        keyboardType="number-pad"
        accessibilityLabel={`${isWarmup ? "Warm-up set" : `Set ${number}`} target reps`}
        placeholder="—"
        placeholderTextColor={colors.textTertiary}
        returnKeyType="done"
      />
      <Pressable
        style={[rowStyles.warmupBtn, isWarmup && { backgroundColor: colors.warningLight }]}
        onPress={() => onUpdate(set.routine_set_id, routineExerciseId, { is_warmup: !isWarmup })}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isWarmup }}
        accessibilityLabel="Warm-up set"
        hitSlop={6}
      >
        <Text style={[rowStyles.warmupLabel, { color: isWarmup ? colors.warning : colors.textTertiary }]}>W</Text>
      </Pressable>
      <Pressable
        onPress={() => onDelete(set.routine_set_id, routineExerciseId)}
        accessibilityRole="button"
        accessibilityLabel="Remove set"
        hitSlop={6}
        style={rowStyles.deleteBtn}
      >
        <Ionicons name="remove-circle-outline" size={18} color={colors.danger} style={{ opacity: 0.7 }} />
      </Pressable>
    </View>
  );
});

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 56,
    paddingBottom: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBack: { width: 64, alignItems: "flex-start" },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: "700", textAlign: "center" },
  headerRight: { width: 64, alignItems: "flex-end" },
  cancelText: { fontSize: 16, fontWeight: "500" },
  donePill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  donePillText: { color: "#fff", fontSize: 14, fontWeight: "700" },
  startBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    paddingVertical: 14,
  },
  startBtnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  menuBtn: { padding: 2 },

  scrollContent: { paddingVertical: 12, paddingHorizontal: 16, gap: 12, paddingBottom: 120 },

  errorBanner: { borderRadius: 10, padding: 12 },
  errorText: { fontSize: 14, fontWeight: "500" },

  nameCard: { borderRadius: 14, padding: 16, gap: 4 },
  nameInput: {
    fontSize: 20,
    fontWeight: "700",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  descInput: { fontSize: 14, paddingVertical: 8, minHeight: 36 },

  viewDesc: { fontSize: 14, paddingHorizontal: 4, marginBottom: 4 },

  emptyState: { alignItems: "center", paddingVertical: 48, gap: 8 },
  emptyText: { fontSize: 17, fontWeight: "600" },
  emptySubText: { fontSize: 14, textAlign: "center" },

  exerciseCard: { borderRadius: 14, overflow: "hidden" },
  exerciseHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
  },
  exerciseNameBtn: { flex: 1 },
  exerciseName: { fontSize: 15, fontWeight: "700" },

  colHeaders: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  colHeader: { fontSize: 11, fontWeight: "700", textAlign: "center" },
  colSet: { width: 36 },
  colWeight: { flex: 1 },
  colReps: { flex: 1 },
  colW: { width: 36 },
  colDel: { width: 28 },

  addSetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  addSetText: { fontSize: 14, fontWeight: "700" },

  addExCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    borderStyle: "dashed",
  },
  addExIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  addExText: { fontSize: 15, fontWeight: "700" },

  deleteRoutineBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
  },
  deleteRoutineText: { fontSize: 14, fontWeight: "600" },
});

const viewRowStyles = StyleSheet.create({
  cell: { flex: 1, fontSize: 14, fontWeight: "500", textAlign: "center" },
});

const rowStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  setNumWrap: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  setNum: { fontSize: 13, fontWeight: "700" },
  input: {
    // minWidth 0 lets flex shrink web inputs below their intrinsic width.
    minWidth: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 4,
    fontSize: 14,
    textAlign: "center",
  },
  weightCol: { flex: 1 },
  repsCol: { flex: 1 },
  warmupBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  warmupLabel: { fontSize: 12, fontWeight: "800" },
  deleteBtn: { width: 28, alignItems: "center" },
});

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingBottom: 36,
    paddingTop: 12,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 12,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  optionLabel: { flex: 1, fontSize: 16, fontWeight: "500" },
  cancelBtn: {
    marginTop: 12,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  cancelText: { fontSize: 16, fontWeight: "600" },
});
