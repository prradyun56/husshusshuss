import { ReactNode, useEffect } from "react";
import { Pressable, PressableProps, ScrollView, ScrollViewProps, StyleProp, Text, TextProps, TextStyle, View, ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TAB_BAR_SPACE } from "./PillTabBar";
import { Colors, font, radius, space, useColors } from "./theme";

type Variant = "display" | "title" | "heading" | "body" | "label" | "caption" | "number";

const variants: Record<Variant, TextStyle> = {
  display: { fontFamily: font.semibold, fontSize: 44, lineHeight: 48, letterSpacing: -1.6 },
  number: { fontFamily: font.medium, fontSize: 22, lineHeight: 26, letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  title: { fontFamily: font.semibold, fontSize: 28, lineHeight: 32, letterSpacing: -0.8 },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  label: { fontFamily: font.medium, fontSize: 14, lineHeight: 18 },
  caption: { fontFamily: font.regular, fontSize: 13, lineHeight: 17 },
};

export function T({
  v = "body",
  tone = "ink",
  style,
  ...props
}: TextProps & { v?: Variant; tone?: keyof Colors }) {
  const c = useColors();
  return <Text {...props} style={[variants[v], { color: c[tone] }, style]} />;
}

/** Scrollable screen with safe-area top padding and the page background. */
export function Screen({ children, header, ...props }: ScrollViewProps & { children: ReactNode; header?: boolean }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      {...props}
      style={[{ flex: 1, backgroundColor: c.bg }, props.style]}
      contentContainerStyle={[
        { paddingHorizontal: space.xl, paddingTop: header === false ? space.lg : insets.top + space.lg, paddingBottom: TAB_BAR_SPACE + insets.bottom + space.lg, gap: space.xl },
        props.contentContainerStyle,
      ]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Pressable that sinks slightly while held, so every tap gets physical feedback. */
export function Press({ style, children, ...props }: PressableProps & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const scale = useSharedValue(1);
  const reduce = useReducedMotion();
  const a = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...props}
      onPressIn={(e) => {
        if (!reduce) scale.set(withSpring(0.97, { damping: 20, stiffness: 400 }));
        props.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, { damping: 16, stiffness: 300 }));
        props.onPressOut?.(e);
      }}
      style={[style, a]}
    >
      {children}
    </AnimatedPressable>
  );
}

export function Button({
  label,
  onPress,
  kind = "primary",
  disabled,
  icon,
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "secondary" | "quiet";
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const c = useColors();
  const bg = kind === "primary" ? c.ink : kind === "secondary" ? c.sunken : "transparent";
  const fg = kind === "primary" ? c.onInk : c.ink;
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={{
        backgroundColor: bg,
        borderRadius: radius.pill,
        paddingVertical: 15,
        paddingHorizontal: space.xl,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: space.sm,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {icon}
      <Text numberOfLines={1} style={[variants.label, { color: fg, fontSize: 15 }]}>
        {label}
      </Text>
    </Press>
  );
}

export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return <View style={[{ backgroundColor: c.surface, borderRadius: radius.panel, padding: space.xl, gap: space.md }, style]}>{children}</View>;
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <T v="heading">{title}</T>
      {action}
    </View>
  );
}

export function Chip({ label, tone = "neutral", icon }: { label: string; tone?: "neutral" | "accent" | "ink"; icon?: ReactNode }) {
  const c = useColors();
  const bg = tone === "accent" ? c.accentSoft : tone === "ink" ? c.ink : c.sunken;
  const fg = tone === "accent" ? c.accent : tone === "ink" ? c.onInk : c.muted;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: bg, borderRadius: radius.pill, paddingVertical: 4, paddingHorizontal: 10, alignSelf: "flex-start" }}>
      {icon}
      <Text style={[variants.caption, { color: fg, fontFamily: font.medium }]}>{label}</Text>
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <T v="caption" tone="accent" accessibilityRole="alert">
      {children}
    </T>
  );
}

/** Layout-shaped placeholder while data loads. */
export function Skeleton({ height, width = "100%", round = 12 }: { height: number; width?: ViewStyle["width"]; round?: number }) {
  const c = useColors();
  const reduce = useReducedMotion();
  const o = useSharedValue(0.6);
  useEffect(() => {
    if (!reduce) o.value = withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0.6, { duration: 700 })), -1);
  }, [o, reduce]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ height, width, borderRadius: round, backgroundColor: c.sunken }, a]} />;
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ paddingVertical: space.xxl, paddingHorizontal: space.lg, alignItems: "center", gap: space.sm, borderRadius: radius.panel, borderWidth: 1, borderColor: c.line, borderStyle: "dashed" }}>
      <T v="heading" style={{ textAlign: "center" }}>
        {title}
      </T>
      <T v="caption" tone="muted" style={{ textAlign: "center", maxWidth: 260 }}>
        {body}
      </T>
      {action ? <View style={{ marginTop: space.sm }}>{action}</View> : null}
    </View>
  );
}

export function Divider() {
  const c = useColors();
  return <View style={{ height: 1, backgroundColor: c.line }} />;
}
