import { Tabs } from "expo-router";
import { Text } from "react-native";
import { c } from "@/lib/ui";

function TabIcon({ glyph, color }: { glyph: string; color: unknown }) {
  return <Text style={{ fontSize: 18, color: color as string }}>{glyph}</Text>;
}

const icon = (glyph: string) => {
  const Icon = ({ color }: { color: unknown }) => <TabIcon glyph={glyph} color={color} />;
  Icon.displayName = `TabIcon(${glyph})`;
  return Icon;
};

export default function TabLayout() {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: c.accent, headerTitleStyle: { fontWeight: "600" } }}>
      <Tabs.Screen name="index" options={{ title: "BuckMe", tabBarLabel: "Home", tabBarIcon: icon("⌂") }} />
      <Tabs.Screen name="inbox" options={{ title: "Inbox", tabBarIcon: icon("✉") }} />
      <Tabs.Screen name="activity" options={{ title: "Activity", tabBarIcon: icon("≡") }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: icon("⚙") }} />
    </Tabs>
  );
}
