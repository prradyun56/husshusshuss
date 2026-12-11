import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { font, useColors } from "./theme";

const AnimatedPath = Animated.createAnimatedComponent(Path);

// Liquid surface across the 100x100 box: a sine wave at `level` (0 = top, 100 = bottom), filled to the bottom.
function wave(level: number, phase: number, amp: number) {
  "worklet";
  let d = `M0 ${level + Math.sin(phase) * amp}`;
  for (let x = 5; x <= 100; x += 5) {
    d += ` L${x} ${level + Math.sin(phase + (x / 100) * Math.PI * 2) * amp}`;
  }
  return d + " L100 110 L0 110 Z";
}

/** Goal progress as liquid in a sphere. `progress` is 0..1. The number turns light where the liquid covers it. */
export function Sphere({ size, progress, showNumber = true }: { size: number; progress: number; showNumber?: boolean }) {
  const c = useColors();
  const reduce = useReducedMotion();
  const p = Math.max(0, Math.min(1, progress));
  // Keep a visible sliver for any progress above zero; at zero the surface sits below the ball.
  const target = p > 0 ? 100 - Math.max(p * 100, 6) : 110;
  const level = useSharedValue(reduce ? target : 100);
  const phase = useSharedValue(0);
  const amp = size < 80 ? 2.2 : 3.2;

  useEffect(() => {
    level.set(reduce ? target : withTiming(target, { duration: 1400, easing: Easing.out(Easing.cubic) }));
  }, [target, reduce, level]);

  useEffect(() => {
    if (reduce) return;
    phase.set(withRepeat(withTiming(Math.PI * 2, { duration: 4200, easing: Easing.linear }), -1, false));
  }, [reduce, phase]);

  const front = useAnimatedProps(() => ({ d: wave(level.get(), phase.get(), amp) }));
  const back = useAnimatedProps(() => ({ d: wave(level.get() - 3, phase.get() + 1.7, amp * 1.2) }));
  // shortcut: the light copy of the number is cut flat at the liquid's mean height, not along the wave; fine at these sizes.
  const cut = useAnimatedStyle(() => ({ height: (Math.max(0, 100 - (level.get() - 1.5)) / 100) * size }));

  const label = String(Math.floor(p * 100));
  const number = (color: string) => (
    <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: size, alignItems: "center", justifyContent: "center" }}>
      <Text
        allowFontScaling={false}
        style={{ fontFamily: font.semibold, fontSize: size * (size < 80 ? 0.34 : 0.38), letterSpacing: -size * 0.015, color, fontVariant: ["tabular-nums"], includeFontPadding: false }}
      >
        {label}
      </Text>
    </View>
  );

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${label} percent saved`}
      accessibilityValue={{ min: 0, max: 100, now: Number(label) }}
      style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", backgroundColor: c.sunken }}
    >
      {showNumber ? number(c.ink) : null}
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <AnimatedPath animatedProps={back} fill={c.liquidBack} />
        <AnimatedPath animatedProps={front} fill={c.ink} />
      </Svg>
      {showNumber ? (
        <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, right: 0, bottom: 0, overflow: "hidden" }, cut]}>
          {number(c.onInk)}
        </Animated.View>
      ) : null}
    </View>
  );
}
