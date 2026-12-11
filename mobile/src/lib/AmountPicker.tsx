import * as Haptics from "expo-haptics";
import { useState } from "react";
import { LayoutChangeEvent, Platform, TextInput, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { rs } from "./api";
import { font, useColors } from "./theme";
import { T } from "./ui";

// Target amounts in rupees: fine steps for small goals, coarse steps for big ones.
export const STEPS: number[] = (() => {
  const out: number[] = [];
  for (let v = 500; v < 5000; v += 250) out.push(v);
  for (let v = 5000; v < 20000; v += 1000) out.push(v);
  for (let v = 20000; v < 100000; v += 5000) out.push(v);
  for (let v = 100000; v <= 200000; v += 10000) out.push(v);
  return out;
})();

const BARS = 46;
const THUMB = 40;
const HEIGHT = 96;

// Decorative bar heights with the shape of the reference: a quick rise, an early peak and a long tail.
const heights = Array.from({ length: BARS }, (_, i) => {
  const t = i / (BARS - 1);
  const curve = Math.exp(-Math.pow((Math.log(t * 9 + 1) - 1.05) / 0.55, 2));
  const texture = 0.72 + 0.28 * (Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1);
  return Math.max(0.06, curve * texture);
});

function nearestIndex(rupees: number) {
  let best = 0;
  STEPS.forEach((s, i) => {
    if (Math.abs(s - rupees) < Math.abs(STEPS[best] - rupees)) best = i;
  });
  return best;
}

/** Histogram slider for a goal target. Value is in rupees. `perDay` (paise) adds a pace hint when known. */
export function AmountPicker({ value, onChange, perDay }: { value: number; onChange: (rupees: number) => void; perDay?: number | null }) {
  const c = useColors();
  // Digits being typed; null when the field just mirrors the slider.
  const [typed, setTyped] = useState<string | null>(null);
  const width = useSharedValue(0);
  const x = useSharedValue(0);
  const lastIndex = useSharedValue(nearestIndex(value));

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    width.set(w);
    x.set((nearestIndex(value) / (STEPS.length - 1)) * w);
  };

  const pick = (i: number) => {
    if (Platform.OS !== "web") Haptics.selectionAsync();
    onChange(STEPS[i]);
  };

  const move = (px: number) => {
    "worklet";
    const w = width.value;
    if (w <= 0) return;
    const clamped = Math.min(Math.max(px, 0), w);
    x.value = clamped;
    const i = Math.round((clamped / w) * (STEPS.length - 1));
    if (i !== lastIndex.value) {
      lastIndex.value = i;
      scheduleOnRN(pick, i);
    }
  };

  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (e) => {
      "worklet";
      move(e.x);
    },
    onUpdate: (e) => {
      "worklet";
      move(e.x);
    },
    onFinalize: () => {
      "worklet";
      // Settle the handle exactly on the chosen step.
      x.value = withSpring((lastIndex.value / (STEPS.length - 1)) * width.value, { damping: 18, stiffness: 220 });
    },
  });

  const fill = useAnimatedStyle(() => ({ width: x.value }));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - THUMB / 2 }] }));

  const commitTyped = () => {
    if (typed === null) return;
    const n = Number(typed);
    setTyped(null);
    if (!n || n < 1) return;
    const i = nearestIndex(n);
    lastIndex.set(i);
    x.set(withSpring((i / (STEPS.length - 1)) * width.get(), { damping: 18, stiffness: 220 }));
    onChange(n);
  };

  const days = perDay && perDay > 0 ? Math.ceil((value * 100) / perDay) : null;

  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline" }}>
          <T v="display">₹</T>
          <TextInput
            value={Number(typed ?? value).toLocaleString("en-IN")}
            onChangeText={(t) => setTyped(t.replace(/[^0-9]/g, "").slice(0, 8))}
            onBlur={commitTyped}
            onSubmitEditing={commitTyped}
            keyboardType="number-pad"
            accessibilityLabel="Target amount in rupees"
            style={{ fontFamily: font.semibold, fontSize: 44, letterSpacing: -1.6, color: c.ink, padding: 0, minWidth: 120, flex: 1 }}
          />
        </View>
        <T v="caption" tone="muted">
          {days ? `About ${days} day${days === 1 ? "" : "s"} at your current saving pace` : "Drag across the bars, or tap the amount to type it"}
        </T>
      </View>

      <GestureDetector gesture={pan}>
        <View
          onLayout={onLayout}
          style={{ height: HEIGHT + THUMB / 2 + 4, justifyContent: "flex-start" }}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Target amount"
          accessibilityValue={{ text: rs(value * 100) }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) => {
            const i = nearestIndex(value) + (e.nativeEvent.actionName === "increment" ? 1 : -1);
            if (i < 0 || i >= STEPS.length) return;
            lastIndex.set(i);
            x.set((i / (STEPS.length - 1)) * width.get());
            onChange(STEPS[i]);
          }}
        >
          <Bars color={c.track} />
          <AccentBars width={width} fill={fill} color={c.accent} />
          <View style={{ height: 2, backgroundColor: c.line, borderRadius: 1 }} />
          <Animated.View style={[{ position: "absolute", left: 0, top: HEIGHT, height: 2, backgroundColor: c.accent, borderRadius: 1 }, fill]} />
          <Animated.View
            style={[
              {
                position: "absolute",
                top: HEIGHT + 1 - THUMB / 2,
                width: THUMB,
                height: THUMB,
                borderRadius: THUMB / 2,
                backgroundColor: c.surface,
                borderWidth: 1.5,
                borderColor: c.ink,
                shadowColor: c.ink,
                shadowOpacity: 0.12,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 3,
              },
              thumb,
            ]}
          />
        </View>
      </GestureDetector>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <T v="caption" tone="faint">
          {rs(STEPS[0] * 100)}
        </T>
        <T v="caption" tone="faint">
          {rs(STEPS[STEPS.length - 1] * 100)}
        </T>
      </View>
    </View>
  );
}

function Bars({ color }: { color: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: HEIGHT, width: "100%" }}>
      {heights.map((h, i) => (
        <View key={i} style={{ width: 4, height: Math.round(h * HEIGHT), borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: color }} />
      ))}
    </View>
  );
}

// The red copy of the bars, revealed up to the handle. Its inner row keeps the full width so bars never squash.
function AccentBars({ width, fill, color }: { width: { value: number }; fill: ReturnType<typeof useAnimatedStyle>; color: string }) {
  const inner = useAnimatedStyle(() => ({ width: width.value }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, top: 0, height: HEIGHT, overflow: "hidden" }, fill]}>
      <Animated.View style={inner}>
        <Bars color={color} />
      </Animated.View>
    </Animated.View>
  );
}
