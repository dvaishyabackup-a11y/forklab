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
          height: 68,
          paddingBottom: 10,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          lineHeight: 16,
          fontWeight: "600",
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
          title: "Recipes",
          tabBarLabel: "Recipes",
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
          title: "Today",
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
          title: "Profile",
          tabBarLabel: "Profile",
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="person-circle-outline"
              size={size}
              color={typeof color === "string" ? color : Colors.inkMuted}
            />
          ),
        }}
      />
    </Tabs>
  );
}
