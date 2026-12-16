import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { StatusBar } from "expo-status-bar";
import { getAuthToken } from "@/lib/api";
import { Colors } from "@/constants/theme";

function AuthAndShareGate() {
  const router = useRouter();
  const segments = useSegments();
  const { hasShareIntent } = useShareIntentContext();
  const [authState, setAuthState] = useState<"checking" | "in" | "out">("checking");

  const inAuthRoute = segments[0] === "auth";

  useEffect(() => {
    let active = true;
    getAuthToken().then((token) => {
      if (!active) return;
      const nextState = token ? "in" : "out";
      setAuthState(nextState);
      if (!token && !inAuthRoute) {
        router.replace("/auth");
      } else if (token && inAuthRoute) {
        router.replace("/(tabs)");
      }
    });
    return () => {
      active = false;
    };
  }, [segments, inAuthRoute, router]);

  useEffect(() => {
    if (authState === "in" && hasShareIntent) {
      router.push("/import-modal");
    }
  }, [authState, hasShareIntent, router]);

  const blockingSplash =
    authState === "checking" || (authState === "out" && !inAuthRoute);

  if (!blockingSplash) return null;

  return (
    <View style={styles.splashOverlay}>
      <ActivityIndicator size="large" color={Colors.primary} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <ShareIntentProvider>
      <StatusBar style="dark" />
      <AuthAndShareGate />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: Colors.bg },
        }}
      >
        <Stack.Screen name="auth" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="dish/[id]" options={{ headerShown: false }} />
        <Stack.Screen
          name="import-modal"
          options={{
            presentation: "modal",
            headerShown: false,
          }}
        />
      </Stack>
    </ShareIntentProvider>
  );
}

const styles = StyleSheet.create({
  splashOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 99,
    backgroundColor: Colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
});
