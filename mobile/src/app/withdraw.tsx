import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Backspace, Check } from "phosphor-react-native";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import Animated, { FadeIn, FadeInDown, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { call, rs, userPath } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { toPaise } from "@/lib/form";
import { press } from "@/lib/keypad";
import { SwipeConfirm } from "@/lib/SwipeConfirm";
import { font, radius, space, useColors } from "@/lib/theme";
import { ErrorText, T } from "@/lib/ui";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];

function requestId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function Withdraw() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { cfg } = useConfig();
  const { id, name, saved } = useLocalSearchParams<{ id: string; name: string; saved: string }>();
  const max = Number(saved) || 0;
  const [value, setValue] = useState("");
  // One id per amount: retrying the same amount after a network error cannot withdraw twice.
  const [rid, setRid] = useState(requestId());
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  const paise = toPaise(value || "0") ?? 0;
  const over = paise > max;

  const tap = (k: string) => {
    const next = press(value, k);
    if (next === null) return;
    if (Platform.OS !== "web") Haptics.selectionAsync();
    setErr("");
    setValue(next);
    setRid(requestId());
  };

  const confirm = async () => {
    setBusy(true);
    setErr("");
    try {
      await call(cfg, userPath(cfg, `/goals/${encodeURIComponent(id)}/withdraw`), {
        method: "POST",
        body: JSON.stringify({ amount: paise, request_id: rid }),
      });
      setSent(paise);
    } catch (e: any) {
      setErr(e.message);
      setAttempt((a) => a + 1); // remount the slider so it springs back for another try
    } finally {
      setBusy(false);
    }
  };

  if (sent !== null) {
    return (
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel={`${rs(sent)} moved back to your free balance. Tap to close.`}
        style={{ flex: 1, backgroundColor: c.ink, alignItems: "center", justifyContent: "center", paddingBottom: insets.bottom }}
      >
        <Stack.Screen options={{ headerShown: false }} />
        <Animated.View entering={ZoomIn.springify().damping(14)} style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.onInk, alignItems: "center", justifyContent: "center" }}>
          <Check size={36} color={c.ink} weight="bold" />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(150)} style={{ alignItems: "center", gap: 4, marginTop: space.xl }}>
          <T v="display" style={{ color: c.onInk }}>
            {rs(sent)}
          </T>
          <T style={{ color: c.onInk, opacity: 0.7 }}>Back in your free balance</T>
        </Animated.View>
        <T v="caption" style={{ color: c.onInk, opacity: 0.5, position: "absolute", bottom: insets.bottom + space.xxl }}>
          Tap anywhere to close
        </T>
      </Pressable>
    );
  }

  const chars = (value || "0").split("");

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingHorizontal: space.xl, paddingBottom: insets.bottom + space.lg, gap: space.lg }}>
      <View style={{ alignItems: "center", gap: 4, paddingTop: space.lg }}>
        <T v="label" tone="muted">
          From {name}
        </T>
        <T v="caption" tone="faint">
          Up to {rs(max)}
        </T>
      </View>

      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm }}>
        <View style={{ flexDirection: "row", alignItems: "baseline" }} accessible accessibilityLabel={`Amount ${rs(paise)}`}>
          <T v="display" style={{ fontSize: 56, lineHeight: 64, color: over ? c.accent : value ? c.ink : c.faint }}>
            ₹
          </T>
          {chars.map((ch, i) => (
            <Animated.Text
              key={`${i}-${ch}`}
              entering={value ? FadeInDown.duration(180) : undefined}
              style={{ fontFamily: font.semibold, fontSize: 56, lineHeight: 64, letterSpacing: -2, color: over ? c.accent : value ? c.ink : c.faint }}
            >
              {ch}
            </Animated.Text>
          ))}
        </View>
        {over ? (
          <Animated.View entering={FadeIn}>
            <T v="caption" tone="accent">
              Only {rs(max)} is saved in this goal
            </T>
          </Animated.View>
        ) : (
          <T v="caption" tone="faint">
            Sandbox: nothing moves in your bank
          </T>
        )}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: space.sm }}>
        {KEYS.map((k) => (
          <View key={k} style={{ width: "33.33%", paddingHorizontal: space.xs }}>
            <Pressable
              onPress={() => tap(k)}
              accessibilityRole="button"
              accessibilityLabel={k === "back" ? "Delete" : k === "." ? "Decimal point" : k}
              style={({ pressed }) => ({ height: 56, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? c.sunken : "transparent" })}
            >
              {k === "back" ? <Backspace size={24} color={c.ink} /> : <T style={{ fontFamily: font.medium, fontSize: 26, lineHeight: 30 }}>{k}</T>}
            </Pressable>
          </View>
        ))}
      </View>

      {err ? <ErrorText>{err}</ErrorText> : null}
      <SwipeConfirm key={attempt} label={busy ? "Sending..." : "Swipe right to withdraw"} onConfirm={confirm} disabled={busy || paise <= 0 || over} />
    </View>
  );
}
