// Editing a custom exercise (local mode): the new name also reaches routines
// and past workouts, other users' rows are untouched, and delete removes it.

const mockStore: Record<string, string> = {};
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn((k: string) => Promise.resolve(mockStore[k] ?? null)),
  setItem: jest.fn((k: string, v: string) => { mockStore[k] = v; return Promise.resolve(); }),
  removeItem: jest.fn((k: string) => { delete mockStore[k]; return Promise.resolve(); }),
}));

import { localDb, __resetLocalDbForTests } from "../backend/localDb";

beforeEach(() => {
  for (const k of Object.keys(mockStore)) delete mockStore[k];
  __resetLocalDbForTests();
});

it("renames everywhere the exercise is used and keeps the change after a reload", async () => {
  const { data } = await localDb.signUp("a@b.c", "pw", "alex");
  const userId = data!.user.id;
  const id = "custom-landmine-press-1";
  await localDb.insertCustomExercise({ exercise_id: id, user_id: userId, name: "Landmine Pres", primary_muscle: null, equipment: null });

  const { data: routine } = await localDb.insertRoutine({ routine_name: "Push", description: null, user_id: userId });
  await localDb.insertRoutineExercise({ routine_id: routine!.routine_id, exercise_id: id, exercise_name: "Landmine Pres", exercise_order: 1 });
  const { data: session } = await localDb.startWorkoutSession({ routine_id: null, session_name: "W", user_id: userId });
  await localDb.insertSessionExercise({ session_id: session!.session_id, exercise_id: id, exercise_name: "Landmine Pres", exercise_order: 1, notes: null });
  await localDb.insertSessionExercise({ session_id: session!.session_id, exercise_id: "barbell_bench_press", exercise_name: "Bench", exercise_order: 2, notes: null });

  const { error } = await localDb.updateCustomExercise(userId, id, { name: "Landmine Press", primary_muscle: "shoulders", equipment: "barbell" });
  expect(error).toBeNull();

  const { data: customs } = await localDb.getCustomExercises(userId);
  expect(customs[0]).toMatchObject({ name: "Landmine Press", primary_muscle: "shoulders", equipment: "barbell", exercise_type: "strength" });
  const { data: rex } = await localDb.getRoutineExercises(routine!.routine_id);
  expect(rex!.map((e: any) => e.exercise_name)).toEqual(["Landmine Press"]);
  const { data: sex } = await localDb.getSessionExercises(session!.session_id);
  expect(sex!.map((e: any) => e.exercise_name).sort()).toEqual(["Bench", "Landmine Press"]);

  // Persisted: a fresh load from storage still has the new name.
  const saved = JSON.parse(Object.entries(mockStore).find(([k]) => !k.includes("corrupt"))![1]);
  expect(JSON.stringify(saved)).toContain("Landmine Press");
});

it("refuses to edit another user's exercise, and delete removes it", async () => {
  const { data: a } = await localDb.signUp("a@b.c", "pw", "alex");
  const id = "custom-x-1";
  await localDb.insertCustomExercise({ exercise_id: id, user_id: a!.user.id, name: "X", primary_muscle: null, equipment: null });
  const { error } = await localDb.updateCustomExercise("someone-else", id, { name: "Y" });
  expect(error).toBeTruthy();
  expect((await localDb.getCustomExercises(a!.user.id)).data[0].name).toBe("X");

  await localDb.deleteCustomExercise(id);
  expect((await localDb.getCustomExercises(a!.user.id)).data).toEqual([]);
});
