import { Link, router } from "expo-router";
import { ArrowRight, Plus, Robot, Tray } from "phosphor-react-native";
import { useState } from "react";
import { RefreshControl, TextInput, View } from "react-native";
import { call, Config, Dashboard, rs, userPath } from "@/lib/api";
import { toPaise } from "@/lib/form";
import { GoalRow } from "@/lib/GoalRow";
import { font, radius, space, useColors } from "@/lib/theme";
import { Button, Chip, Empty, ErrorText, Panel, Press, Screen, SectionHeader, Skeleton, T } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const load = (cfg: Config) => call<Dashboard>(cfg, userPath(cfg, "/dashboard"));

export default function Home() {
  const c = useColors();
  const { data, error, loading, reload, cfg } = useLoad(load);
  const [editBal, setEditBal] = useState(false);
  const [bal, setBal] = useState("");
  const [balErr, setBalErr] = useState("");

  if (!cfg.url || !cfg.token) {
    return (
      <Screen>
        <T v="title">BuckMe</T>
        <Empty
          title="Connect to your laptop"
          body="Enter the server address and access token in Settings to see your savings."
          action={<Button label="Open Settings" onPress={() => router.push("/settings")} />}
        />
      </Screen>
    );
  }

  const saveBalance = async () => {
    const v = toPaise(bal);
    if (v === null) return setBalErr("Enter an amount like 12500 or 12500.50");
    setBalErr("");
    try {
      await call(cfg, userPath(cfg, "/balance"), { method: "POST", body: JSON.stringify({ balance: v }) });
      setEditBal(false);
      setBal("");
      reload();
    } catch (e: any) {
      setBalErr(e.message);
    }
  };

  const pending = data?.counts?.pending_approval || 0;
  const first = data?.user.name?.split(" ")[0];

  return (
    <Screen refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={c.muted} />}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <T v="label" tone="muted">
          {first ? `Hi ${first}` : "BuckMe"}
        </T>
        {cfg.user === "demo" ? <Chip label="Demo account" /> : null}
      </View>

      {error ? <ErrorText>{error}</ErrorText> : null}

      {!data && !error ? (
        <View style={{ gap: space.md }}>
          <Skeleton height={16} width={120} />
          <Skeleton height={48} width={220} />
          <Skeleton height={28} width={200} />
          <View style={{ height: space.lg }} />
          <Skeleton height={88} round={radius.panel} />
          <Skeleton height={88} round={radius.panel} />
        </View>
      ) : null}

      {data ? (
        <>
          <View style={{ gap: space.sm }}>
            <T v="label" tone="muted">
              Saved so far
            </T>
            <T v="display" style={{ fontVariant: ["tabular-nums"] }}>
              {rs(data.saved_total)}
            </T>
            <View style={{ flexDirection: "row", gap: space.sm, marginTop: 2 }}>
              <Chip label={`Today ${rs(data.saved_today)}`} tone={data.saved_today > 0 ? "accent" : "neutral"} />
              <Chip label={`This month ${rs(data.saved_month)}`} />
            </View>
          </View>

          {pending > 0 ? (
            <Press
              onPress={() => router.push("/inbox")}
              accessibilityRole="button"
              style={{ flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: c.accentSoft, borderRadius: radius.panel, padding: space.lg }}
            >
              <Tray size={20} color={c.accent} weight="fill" />
              <T v="label" style={{ flex: 1, color: c.accent }}>
                {pending} saving{pending === 1 ? "" : "s"} waiting for your OK
              </T>
              <ArrowRight size={18} color={c.accent} />
            </Press>
          ) : null}

          <Panel style={{ gap: space.lg }}>
            <View style={{ flexDirection: "row" }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="caption" tone="muted">
                  Free to spend
                </T>
                <T v="number">{rs(data.free ?? data.user.balance)}</T>
              </View>
              <View style={{ width: 1, backgroundColor: c.line, marginHorizontal: space.lg }} />
              <View style={{ flex: 1, gap: 2 }}>
                <T v="caption" tone="muted">
                  Set aside
                </T>
                <T v="number">{rs(data.set_aside ?? 0)}</T>
              </View>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
              <T v="caption" tone="faint" style={{ flex: 1 }}>
                Bank balance {rs(data.user.balance)}. Keeps at least {rs(data.user.limits.min_balance)} free.
              </T>
              <Press onPress={() => setEditBal(!editBal)} accessibilityRole="button" hitSlop={8}>
                <T v="label" style={{ fontSize: 13 }}>
                  {editBal ? "Cancel" : "Correct"}
                </T>
              </Press>
            </View>
            {editBal ? (
              <View style={{ gap: space.sm }}>
                <T v="caption" tone="muted">
                  Balance from your bank app (₹)
                </T>
                <TextInput
                  value={bal}
                  onChangeText={setBal}
                  keyboardType="decimal-pad"
                  placeholder="12500"
                  placeholderTextColor={c.faint}
                  style={{ fontFamily: font.regular, fontSize: 16, color: c.ink, backgroundColor: c.sunken, borderRadius: radius.input, paddingHorizontal: space.lg, paddingVertical: 12 }}
                />
                <Button label="Save balance" onPress={saveBalance} />
                {balErr ? <ErrorText>{balErr}</ErrorText> : null}
              </View>
            ) : null}
          </Panel>

          <Link href="/mandate" asChild>
            <Press accessibilityRole="button">
              <Panel>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                    <Robot size={20} color={c.ink} weight="duotone" />
                    <T v="heading">Agent mandate</T>
                  </View>
                  <Chip label={data.user.limits.mandate?.active ? "On" : "Off"} tone={data.user.limits.mandate?.active ? "accent" : "neutral"} />
                </View>
                <T v="caption" tone="muted">
                  {data.user.limits.mandate?.active
                    ? `Saves on its own up to ${rs(data.user.limits.mandate.max_per_save)} a time, ${rs(data.user.limits.mandate.daily_max)} a day. Tap to change.`
                    : "Let BuckMe save small amounts without asking. Tap to set up."}
                </T>
              </Panel>
            </Press>
          </Link>

          <View style={{ gap: space.md }}>
            <SectionHeader
              title="Goals"
              action={
                data.goals.length > 0 ? (
                  <Link href="/goal" asChild>
                    <Press
                      accessibilityRole="button"
                      style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: c.ink, borderRadius: radius.pill, paddingVertical: 8, paddingHorizontal: 14 }}
                    >
                      <Plus size={14} color={c.onInk} weight="bold" />
                      <T v="label" style={{ color: c.onInk, fontSize: 13 }}>
                        New goal
                      </T>
                    </Press>
                  </Link>
                ) : null
              }
            />
            {data.goals.length === 0 ? (
              <Empty
                title="No goals yet"
                body="Add one so BuckMe knows where to put your round-ups."
                action={<Button label="Create a goal" onPress={() => router.push("/goal")} icon={<Plus size={16} color={c.onInk} weight="bold" />} />}
              />
            ) : (
              data.goals.map((g) => <GoalRow key={g.id} g={g} />)
            )}
          </View>

          {cfg.user === "demo" ? (
            <Panel>
              <T v="heading">This is the demo account</T>
              <T v="caption" tone="muted">
                Set up your own with your real balance and goals.
              </T>
              <Button label="Set up my account" kind="secondary" onPress={() => router.push("/setup")} />
            </Panel>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
