jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"));

import { sessionIsGone } from "@/utils/sessionGone";
import { LOCAL_ID_BASE } from "@/backend/localDb";

describe("sessionIsGone", () => {
  it("is true for Supabase's no-row error", () => {
    expect(sessionIsGone(42, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" })).toBe(true);
  });

  it("is true when the on-device store has no such local workout", () => {
    expect(sessionIsGone(LOCAL_ID_BASE + 5, { message: "Session not found" })).toBe(true);
  });

  it("is false for a server workout the offline cache just doesn't have", () => {
    expect(sessionIsGone(42, { message: "Session not found" })).toBe(false);
  });

  it("is false for network errors and no error", () => {
    expect(sessionIsGone(42, { message: "Failed to fetch" })).toBe(false);
    expect(sessionIsGone(42, null)).toBe(false);
  });
});
