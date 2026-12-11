import type { BottomTabBarProps } from "expo-router/build/layouts/Tabs";
import { GearSix, House, Icon, ListBullets, Tray } from "phosphor-react-native";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, withSpring } from "react-native-reanimated";
import { radius, useColors } from "./theme";

const ICONS: Record<string, Icon> = { index: House, inbox: Tray, activity: ListBullets, settings: GearSix };
const SLOT = 56;
const PAD = 6;

// Height the floating bar takes from the bottom of a screen, so lists can pad past it.
export const TAB_BAR_SPACE = SLOT + PAD * 2 + 28;

/** Floating dark pill; a light bubble slides to the active tab. */
export function PillTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const c = useColors();
  const reduce = useReducedMotion();
  const bubble = useAnimatedStyle(() => {
    const x = state.index * SLOT;
    return { transform: [{ translateX: reduce ? x : withSpring(x, { damping: 20, stiffness: 260 }) }] };
  }, [state.index, reduce]);

  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: insets.bottom + 14, alignItems: "center" }}>
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: "row",
          padding: PAD,
          borderRadius: radius.pill,
          backgroundColor: c.ink,
          shadowColor: "#000",
          shadowOpacity: 0.18,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 6 },
          elevation: 8,
        }}
      >
        <Animated.View style={[{ position: "absolute", top: PAD, left: PAD, width: SLOT, height: 44, borderRadius: radius.pill, backgroundColor: c.onInk }, bubble]} />
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const Glyph = ICONS[route.name] ?? House;
          const label = descriptors[route.key]?.options.title ?? route.name;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
              onPress={() => {
                const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={{ width: SLOT, height: 44, alignItems: "center", justifyContent: "center" }}
            >
              <Glyph size={22} color={focused ? c.ink : c.faint} weight={focused ? "fill" : "regular"} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
