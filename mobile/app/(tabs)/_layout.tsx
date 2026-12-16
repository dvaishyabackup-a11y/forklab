import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { Colors, Fonts } from "@/constants/theme";

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors.terracotta,
        tabBarInactiveTintColor: Colors.inkMuted,
        tabBarStyle: {
          backgroundColor: Colors.surface,
          borderTopColor: Colors.borderSoft,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        headerStyle: {
          backgroundColor: Colors.parchment,
        },
        headerShadowVisible: false,
        headerTitleStyle: {
          fontFamily: Fonts.serif,
          fontSize: 22,
          fontWeight: "700",
          color: Colors.ink,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "ForkLab",
          tabBarLabel: "Kitchen",
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="restaurant-outline"
              size={size}
              color={typeof color === "string" ? color : Colors.inkMuted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="today"
        options={{
          title: "Today's Macros",
          tabBarLabel: "Today",
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="flame-outline"
              size={size}
              color={typeof color === "string" ? color : Colors.inkMuted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Server & Goals",
          tabBarLabel: "Settings",
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="options-outline"
              size={size}
              color={typeof color === "string" ? color : Colors.inkMuted}
            />
          ),
        }}
      />
    </Tabs>
  );
}
