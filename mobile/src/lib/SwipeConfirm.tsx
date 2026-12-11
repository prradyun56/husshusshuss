import * as Haptics from "expo-haptics";
import { CaretDoubleRight } from "phosphor-react-native";
import { LayoutChangeEvent, Platform, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { radius, useColors } from "./theme";
import { T } from "./ui";

const KNOB = 52;
const PAD = 4;

/** Drag the knob to the right end to confirm. Screen readers get a plain button action instead. */
export function SwipeConfirm({ label, onConfirm, disabled }: { label: string; onConfirm: () => void; disabled?: boolean }) {
  const c = useColors();
  const x = useSharedValue(0);
  const max = useSharedValue(0);
  const done = useSharedValue(false);

  const fire = () => {
    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onConfirm();
  };

  const pan = usePanGesture({
    enabled: !disabled,
    onActivate: (e) => {
      "worklet";
      if (!done.get()) x.set(Math.min(Math.max(e.translationX, 0), max.get()));
    },
    onUpdate: (e) => {
      "worklet";
      if (!done.get()) x.set(Math.min(Math.max(e.translationX, 0), max.get()));
    },
    onFinalize: () => {
      "worklet";
      if (done.get()) return;
      if (max.get() > 0 && x.get() > max.get() * 0.85) {
        done.set(true);
        x.set(withTiming(max.get(), { duration: 120 }));
        scheduleOnRN(fire);
      } else {
        x.set(withSpring(0, { damping: 18, stiffness: 240 }));
      }
    },
  });

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const fill = useAnimatedStyle(() => ({ width: x.get() + KNOB + PAD, opacity: interpolate(x.get(), [0, 12], [0, 1], "clamp") }));
  const hint = useAnimatedStyle(() => ({ opacity: interpolate(x.get(), [0, max.get() * 0.5 || 1], [1, 0], "clamp") }));

  const onLayout = (e: LayoutChangeEvent) => max.set(e.nativeEvent.layout.width - KNOB - PAD * 2);

  return (
    <View
      onLayout={onLayout}
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={() => !disabled && fire()}
      style={{ height: KNOB + PAD * 2, borderRadius: radius.pill, backgroundColor: c.sunken, justifyContent: "center", opacity: disabled ? 0.4 : 1 }}
    >
      <Animated.View style={[{ position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: radius.pill, backgroundColor: c.accentSoft }, fill]} />
      <Animated.View style={[{ position: "absolute", left: 0, right: 0, alignItems: "center" }, hint]} pointerEvents="none">
        <T v="label" tone="muted">
          {label}
        </T>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[{ width: KNOB, height: KNOB, marginLeft: PAD, borderRadius: KNOB / 2, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }, knob]}
        >
          <CaretDoubleRight size={20} color={c.onInk} weight="bold" />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
