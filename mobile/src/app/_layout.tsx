import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ConfigProvider } from "@/lib/config";

export default function RootLayout() {
  return (
    <ConfigProvider>
      <StatusBar style="dark" />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
    </ConfigProvider>
  );
}
