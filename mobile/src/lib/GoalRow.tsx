import { router } from "expo-router";
import { CaretRight, Lock } from "phosphor-react-native";
import { View } from "react-native";
import { day, Goal, rs } from "./api";
import { Sphere } from "./Sphere";
import { radius, space, useColors } from "./theme";
import { Press, T } from "./ui";

export function GoalRow({ g }: { g: Goal }) {
  const c = useColors();
  const p = g.target ? g.saved / g.target : 0;
  const locked = g.lock && g.lock !== "flexible" && g.available === false;
  return (
    <Press
      onPress={() => router.push({ pathname: "/goals/[id]", params: { id: g.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${g.name}, ${rs(g.saved)} of ${rs(g.target)}`}
      style={{ flexDirection: "row", alignItems: "center", gap: space.lg, backgroundColor: c.surface, borderRadius: radius.panel, padding: space.md, paddingRight: space.lg }}
    >
      <Sphere size={64} progress={p} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <T v="heading" numberOfLines={1} style={{ flexShrink: 1 }}>
            {g.name}
          </T>
          {locked ? <Lock size={14} color={c.muted} weight="bold" /> : null}
        </View>
        <T v="caption" tone="muted" style={{ fontVariant: ["tabular-nums"] }}>
          {rs(g.saved)} of {rs(g.target)}
        </T>
        <T v="caption" tone="faint">
          By {day(g.deadline)}
        </T>
      </View>
      <CaretRight size={18} color={c.faint} />
    </Press>
  );
}

/** Thin pill track with a solid fill, as under the sphere in the reference. */
export function PillBar({ value }: { value: number }) {
  const c = useColors();
  const v = Math.max(0, Math.min(1, value));
  return (
    <View style={{ height: 10, borderRadius: radius.pill, backgroundColor: c.sunken, overflow: "hidden" }}>
      <View style={{ width: `${v * 100}%`, height: "100%", borderRadius: radius.pill, backgroundColor: c.ink }} />
    </View>
  );
}
