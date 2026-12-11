import { Geist_400Regular, Geist_500Medium, Geist_600SemiBold, Geist_700Bold, useFonts } from "@expo-google-fonts/geist";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useColorScheme, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ConfigProvider } from "@/lib/config";
import { font, useColors } from "@/lib/theme";

export default function RootLayout() {
  const [loaded] = useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold, Geist_700Bold });
  const c = useColors();
  const scheme = useColorScheme();
  if (!loaded) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
      <ConfigProvider>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        <Stack
          screenOptions={{
            headerShadowVisible: false,
            headerStyle: { backgroundColor: c.bg },
            headerTintColor: c.ink,
            headerTitleStyle: { fontFamily: font.semibold, fontSize: 17 },
            contentStyle: { backgroundColor: c.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="setup" options={{ title: "Your account" }} />
          <Stack.Screen name="goal" options={{ title: "New goal", presentation: "modal", animation: "slide_from_bottom" }} />
          <Stack.Screen name="withdraw" options={{ title: "Withdraw", presentation: "modal", animation: "slide_from_bottom" }} />
          <Stack.Screen name="goals/[id]" options={{ title: "" }} />
          <Stack.Screen name="mandate" options={{ title: "Agent mandate" }} />
        </Stack>
      </ConfigProvider>
    </GestureHandlerRootView>
  );
}
