import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Stack, useRouter, useSegments } from "expo-router";
import { db, initLocalStore } from "@/backend/db";
import { ThemeProvider, useTheme } from "@/theme/ThemeContext";
import { useSyncManager } from "@/utils/useSyncManager";
import { ActiveWorkoutProvider, useActiveWorkout } from "@/utils/ActiveWorkoutContext";
import MinimizedWorkoutBar from "@/components/MinimizedWorkoutBar";
import { clearActiveRestTimer } from "@/utils/useRestTimer";
import { cancelRestDoneNotification } from "@/utils/notifications";
import { startIncomingUrlTracking } from "@/utils/incomingUrl";

// Listen for deep links before any screen mounts (see utils/incomingUrl.ts).
startIncomingUrlTracking();

function RootNav() {
  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const segments = useSegments();
  const { colors } = useTheme();
  const userId = session?.user?.id ?? null;
  const { isSyncing, lastSyncedCount } = useSyncManager(userId);
  const { activeWorkout, restoreWorkout, clearActiveWorkout } = useActiveWorkout();

  // Signing out must not hand the next user the previous one's workout bar,
  // rest timer or "rest over" notification.
  useEffect(() => {
    if (userId) return;
    clearActiveWorkout();
    clearActiveRestTimer();
    cancelRestDoneNotification().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  // The sync banners sit above every screen, so they need the notch inset.
  const { top: safeTop } = useSafeAreaInsets();

  // The in-progress workout only lived in memory, so after the app was killed
  // (or the web page reloaded) the "resume workout" bar vanished and the
  // unfinished session was stranded. Look it up again once we know the user.
  useEffect(() => {
    if (!userId || activeWorkout) return;
    let cancelled = false;
    db.getActiveSession(userId).then(({ data }: any) => {
      if (cancelled || !data || data.end_time) return;
      const ts = new Date(`${data.session_date}T${data.start_time}`).getTime();
      // Don't replace a workout opened while this lookup was in flight.
      restoreWorkout(data.session_id, data.session_name, Number.isFinite(ts) ? ts : Date.now());
    }).catch(() => {});
    return () => { cancelled = true; };
    // Only on sign-in / app start — not every time a workout is cleared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    // Load the on-device store first: in local mode it holds the signed-in
    // user, and offline it holds any unfinished workout.
    initLocalStore()
      .catch(() => {})
      .then(() => db.getSession())
      .then((result: any) => {
        setSession(result?.data?.session ?? null);
        setLoading(false);
      });

    const result = db.onAuthStateChange(
      (_event: string, session: any) => {
        setSession(session);
      }
    );

    const subscription = result?.data?.subscription;

    return () => {
      if (subscription?.unsubscribe) {
        subscription.unsubscribe();
      }
    };
  }, []);

  useEffect(() => {
    if (loading) return;

    const inAuthScreen = segments[0] === "auth";
    // The reset-password screen signs the user in from the email link itself,
    // so it must stay reachable whether or not there's a session yet.
    const inResetPassword = segments[0] === "reset-password";

    if (session && inAuthScreen) {
      router.replace("/(tabs)");
    } else if (!session && !inAuthScreen && !inResetPassword) {
      router.replace("/auth");
    }
  }, [session, loading, segments, router]);

  if (loading) return null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {isSyncing && (
        <View style={{ backgroundColor: colors.primary, paddingTop: safeTop + 6, paddingBottom: 6, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <ActivityIndicator size="small" color="#fff" />
          <Text style={{ color: "#fff", fontSize: 13, fontWeight: "600" }}>Syncing workouts logged offline…</Text>
        </View>
      )}
      {!isSyncing && lastSyncedCount > 0 && (
        <View style={{ backgroundColor: colors.success, paddingTop: safeTop + 6, paddingBottom: 6, paddingHorizontal: 16 }}>
          <Text style={{ color: "#fff", fontSize: 13, fontWeight: "600" }}>
            {lastSyncedCount} workout{lastSyncedCount > 1 ? "s" : ""} synced!
          </Text>
        </View>
      )}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: "none",
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="auth" />
        <Stack.Screen name="reset-password" />
        <Stack.Screen name="workout" options={{ animation: "slide_from_bottom", animationDuration: 280 }} />
        <Stack.Screen name="settings" options={{ animation: "slide_from_bottom", animationDuration: 280 }} />
        <Stack.Screen name="account" options={{ animation: "slide_from_right", animationDuration: 280 }} />
        <Stack.Screen name="routine/[routineId]" options={{ animation: "slide_from_bottom", animationDuration: 280 }} />
        <Stack.Screen name="exercise-detail/[exerciseId]" options={{ animation: "slide_from_right", animationDuration: 280 }} />
        <Stack.Screen name="explore" options={{ animation: "slide_from_right", animationDuration: 280 }} />
        <Stack.Screen name="records" options={{ animation: "slide_from_right", animationDuration: 280 }} />
        <Stack.Screen name="index" />
      </Stack>
      <MinimizedWorkoutBar />
    </View>
  );
}

export default function RootLayout() {
  return (
    // Needed for swipe gestures (swipe a set row to delete it).
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <ActiveWorkoutProvider>
          <RootNav />
        </ActiveWorkoutProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
