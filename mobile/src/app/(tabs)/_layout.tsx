import { Tabs } from "expo-router";
import { GearSix, House, ListBullets, Tray } from "phosphor-react-native";
import { font, useColors } from "@/lib/theme";

export default function TabLayout() {
  const c = useColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.ink,
        tabBarInactiveTintColor: c.faint,
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11 },
        tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.line },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: ({ color, focused }) => <House color={String(color)} size={22} weight={focused ? "fill" : "regular"} /> }} />
      <Tabs.Screen name="inbox" options={{ title: "Inbox", tabBarIcon: ({ color, focused }) => <Tray color={String(color)} size={22} weight={focused ? "fill" : "regular"} /> }} />
      <Tabs.Screen name="activity" options={{ title: "Activity", tabBarIcon: ({ color, focused }) => <ListBullets color={String(color)} size={22} weight={focused ? "bold" : "regular"} /> }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: ({ color, focused }) => <GearSix color={String(color)} size={22} weight={focused ? "fill" : "regular"} /> }} />
    </Tabs>
  );
}
