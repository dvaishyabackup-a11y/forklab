import { useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { Colors } from "@/constants/theme";

function ShareIntentRouter() {
  const { hasShareIntent } = useShareIntentContext();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (hasShareIntent && pathname !== "/import-modal") {
      router.push("/import-modal");
    }
  }, [hasShareIntent, pathname, router]);

  return null;
}

export default function RootLayout() {
  return (
    <ShareIntentProvider options={{ resetOnBackground: true }}>
      <StatusBar style="dark" />
      <ShareIntentRouter />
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
