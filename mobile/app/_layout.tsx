import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Stack, usePathname, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { getAuthToken, getStorageMode } from "@/lib/api";
import { Colors } from "@/constants/theme";

function AuthAndShareGate() {
  const { hasShareIntent } = useShareIntentContext();
  const router = useRouter();
  const pathname = usePathname();
  const [authState, setAuthState] = useState<"checking" | "unauth" | "authed">("checking");

  useEffect(() => {
    let active = true;
    (async () => {
      const [mode, token] = await Promise.all([getStorageMode(), getAuthToken()]);
      if (!active) return;

      const needsAuth = mode === "remote" && !token;
      if (needsAuth) {
        setAuthState("unauth");
        if (pathname !== "/auth") {
          router.replace("/auth");
        }
      } else {
        setAuthState("authed");
        if (pathname === "/auth") {
          router.replace("/(tabs)");
        } else if (hasShareIntent && pathname !== "/import-modal") {
          router.push("/import-modal");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [pathname, hasShareIntent, router]);

  const hideBehindSplash =
    authState === "checking" || (authState === "unauth" && pathname !== "/auth");

  if (hideBehindSplash) {
    return (
      <View style={styles.splashOverlay}>
        <ActivityIndicator size="large" color={Colors.terracotta} />
      </View>
    );
  }

  return null;
}

export default function RootLayout() {
  return (
    <ShareIntentProvider options={{ resetOnBackground: true }}>
      <StatusBar style="dark" />
      <AuthAndShareGate />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: Colors.parchment },
          headerTintColor: Colors.ink,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: Colors.parchment },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="auth"
          options={{
            headerShown: false,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="dish/[id]"
          options={{
            title: "Recipe",
            headerBackTitle: "Recipes",
          }}
        />
        <Stack.Screen
          name="import-modal"
          options={{
            presentation: "modal",
            title: "Add Recipe",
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
    backgroundColor: Colors.parchment,
    alignItems: "center",
    justifyContent: "center",
  },
});
