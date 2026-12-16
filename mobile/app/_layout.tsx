import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Colors } from "@/constants/theme";

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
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
            title: "Recipe R&D Lab",
            headerBackTitle: "Kitchen",
          }}
        />
        <Stack.Screen
          name="import-modal"
          options={{
            presentation: "modal",
            title: "Import Reel / New Dish",
          }}
        />
      </Stack>
    </>
  );
}
