import { Tabs } from "expo-router";
import { Text } from "react-native";
import { c } from "@/lib/ui";

const icon =
  (glyph: string) =>
  ({ color }: { color: unknown }) => <Text style={{ fontSize: 18, color: color as string }}>{glyph}</Text>;

export default function TabLayout() {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: c.accent, headerTitleStyle: { fontWeight: "600" } }}>
      <Tabs.Screen name="index" options={{ title: "SaveGuard", tabBarLabel: "Home", tabBarIcon: icon("⌂") }} />
      <Tabs.Screen name="inbox" options={{ title: "Inbox", tabBarIcon: icon("✉") }} />
      <Tabs.Screen name="activity" options={{ title: "Activity", tabBarIcon: icon("≡") }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: icon("⚙") }} />
    </Tabs>
  );
}
