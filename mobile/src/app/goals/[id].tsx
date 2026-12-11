import { router, Stack, useLocalSearchParams } from "expo-router";
import { Lock, LockOpen } from "phosphor-react-native";
import { useCallback } from "react";
import { RefreshControl, View } from "react-native";
import { call, Config, Dashboard, day, LedgerEntry, rs, userPath, when } from "@/lib/api";
import { PillBar } from "@/lib/GoalRow";
import { pace } from "@/lib/pace";
import { Sphere } from "@/lib/Sphere";
import { radius, space, useColors } from "@/lib/theme";
import { Button, Chip, Divider, Empty, ErrorText, Panel, Screen, SectionHeader, Skeleton, T } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const short = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function GoalDetail() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(
    async (cfg: Config) => {
      const [dash, ledger] = await Promise.all([
        call<Dashboard>(cfg, userPath(cfg, "/dashboard")),
        call<LedgerEntry[]>(cfg, userPath(cfg, "/ledger?limit=2000")),
      ]);
      return { goal: dash.goals.find((g) => g.id === id) ?? null, entries: ledger.filter((e) => e.account === `goal:${id}`) };
    },
    [id],
  );
  const { data, error, loading, reload } = useLoad(load);


  const g = data?.goal;

  if (data && !g) {
    return (
      <Screen header={false}>
        <Empty title="Goal not found" body="It may have been deleted. Pull to refresh on Home." />
      </Screen>
    );
  }

  const p = g ? pace(data!.entries, g.target, g.saved, new Date(g.deadline), new Date()) : null;
  const progress = g && g.target ? g.saved / g.target : 0;
  const done = g ? g.saved >= g.target : false;
  const note = g?.unlock_note ? g.unlock_note.charAt(0).toUpperCase() + g.unlock_note.slice(1) : "";
  const recent = data ? [...data.entries].sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 8) : [];

  return (
    <Screen header={false} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={c.muted} />}>
      <Stack.Screen options={{ title: g?.name ?? "" }} />
      {error ? <ErrorText>{error}</ErrorText> : null}

      {!data && !error ? (
        <View style={{ alignItems: "center", gap: space.lg }}>
          <Skeleton height={200} width={200} round={100} />
          <Skeleton height={10} round={5} />
          <Skeleton height={120} round={radius.panel} />
        </View>
      ) : null}

      {g && p ? (
        <>
          <View style={{ alignItems: "center", gap: space.lg, paddingTop: space.sm }}>
            <Sphere size={200} progress={progress} />
            <View style={{ alignItems: "center", gap: 2 }}>
              <T v="title" style={{ fontVariant: ["tabular-nums"] }}>
                {rs(g.saved)}
              </T>
              <T v="caption" tone="muted">
                of {rs(g.target)} by {day(g.deadline)}
              </T>
            </View>
          </View>
          <PillBar value={progress} />

          <Panel style={{ gap: space.lg }}>
            <T v="caption" tone="muted">
              At your current pace
            </T>
            <T v="heading" style={{ fontSize: 20, lineHeight: 26 }}>
              {done
                ? "Goal reached. Nice work."
                : p.daysToGoal !== null && p.finishDate
                  ? `${p.daysToGoal} day${p.daysToGoal === 1 ? "" : "s"} to go, around ${short(p.finishDate)}`
                  : "No savings in the last month yet, so there is no pace to project"}
            </T>
            {!done ? (
              <Chip
                tone={p.onTrack ? "ink" : "accent"}
                label={p.daysLeft === 0 ? "Deadline has passed" : p.onTrack ? `On track, ${p.daysLeft} days left` : `Behind, ${p.daysLeft} days left`}
              />
            ) : null}
            <Divider />
            <View style={{ flexDirection: "row" }}>
              <Stat label="Saving per day" value={p.perDay ? rs(Math.round(p.perDay)) : "₹0"} />
              <Stat label="Needed per day" value={p.neededPerDay ? rs(Math.ceil(p.neededPerDay)) : "₹0"} />
              <Stat label="Still to save" value={rs(Math.max(0, g.target - g.saved))} />
            </View>
          </Panel>

          <Panel>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              {g.available === false ? <Lock size={16} color={c.muted} weight="bold" /> : <LockOpen size={16} color={c.muted} weight="bold" />}
              <T v="label" style={{ flex: 1 }}>
                {g.lock === "until_deadline" ? "Locked until the date" : g.lock === "until_target" ? "Locked until the target" : "Withdraw any time"}
              </T>
            </View>
            {note ? (
              <T v="caption" tone="muted">
                {note}
              </T>
            ) : null}
            {g.available !== false && g.saved > 0 ? (
              <Button
                label="Withdraw"
                kind="secondary"
                onPress={() => router.push({ pathname: "/withdraw", params: { id: g.id, name: g.name, saved: String(g.saved) } })}
              />
            ) : null}
          </Panel>

          <View style={{ gap: space.md }}>
            <SectionHeader title="Recent" />
            {recent.length === 0 ? (
              <T v="caption" tone="muted">
                Nothing saved here yet. Round-ups land here after your next payment.
              </T>
            ) : (
              <Panel style={{ paddingVertical: space.sm, gap: 0 }}>
                {recent.map((e, i) => (
                  <View key={e.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: space.md, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}>
                    <T v="caption" tone="muted">
                      {when(e.time)}
                    </T>
                    <T v="label" style={{ fontVariant: ["tabular-nums"], color: e.amount < 0 ? c.muted : c.ink }}>
                      {e.amount < 0 ? `Withdrawn ${rs(-e.amount)}` : `+${rs(e.amount)}`}
                    </T>
                  </View>
                ))}
              </Panel>
            )}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T v="label" style={{ fontVariant: ["tabular-nums"] }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
      <T v="caption" tone="muted">
        {label}
      </T>
    </View>
  );
}
