import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ConfigProvider } from "@/lib/config";

export default function RootLayout() {
  return (
    <ConfigProvider>
      <StatusBar style="dark" />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="setup" options={{ title: "Set up my account" }} />
        <Stack.Screen name="goal" options={{ title: "New goal" }} />
        <Stack.Screen name="mandate" options={{ title: "Agent mandate" }} />
      </Stack>
    </ConfigProvider>
  );
}
