import { router } from "expo-router";
import { Check } from "phosphor-react-native";
import { useState } from "react";
import { View } from "react-native";
import { call, Config, Goal, Mandate, rs, userPath } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { Choice, Field, toPaise } from "@/lib/form";
import { radius, space, useColors } from "@/lib/theme";
import { Button, Chip, ErrorText, Panel, Press, Screen, SectionHeader, Skeleton, T } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

type Expiry = "never" | "30" | "90";

const load = async (cfg: Config) => {
  const [m, goals] = await Promise.all([call<Mandate>(cfg, userPath(cfg, "/mandate")), call<Goal[]>(cfg, userPath(cfg, "/goals"))]);
  return { m, goals };
};

const rupees = (p: number) => (p > 0 ? String(p / 100) : "");

export default function MandateScreen() {
  const { data, error } = useLoad(load);
  if (error)
    return (
      <Screen header={false}>
        <ErrorText>{error}</ErrorText>
      </Screen>
    );
  if (!data)
    return (
      <Screen header={false}>
        <Skeleton height={140} />
        <Skeleton height={260} />
      </Screen>
    );
  return <MandateForm m={data.m} goals={data.goals} />;
}

function MandateForm({ m, goals }: { m: Mandate; goals: Goal[] }) {
  const c = useColors();
  const { cfg } = useConfig();
  const [perSave, setPerSave] = useState(rupees(m.max_per_save) || "50");
  const [daily, setDaily] = useState(rupees(m.daily_max) || "100");
  const [monthly, setMonthly] = useState(rupees(m.monthly_max) || "1000");
  const [minFree, setMinFree] = useState(rupees(m.min_free) || "500");
  const [picked, setPicked] = useState<string[]>(m.goals ?? []);
  const [expiry, setExpiry] = useState<Expiry>("never");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (body: Partial<Mandate>) => {
    setErr("");
    setBusy(true);
    try {
      await call<Mandate>(cfg, userPath(cfg, "/mandate"), { method: "PUT", body: JSON.stringify(body) });
      router.back();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const grant = () => {
    const p = toPaise(perSave),
      d = toPaise(daily),
      mo = toPaise(monthly),
      f = toPaise(minFree || "0");
    if (!p || !d || !mo || f === null) return setErr("Fill every amount, like 50");
    if (p > d || d > mo) return setErr("Per save must be at most daily, and daily at most monthly");
    const body: Partial<Mandate> = { active: true, max_per_save: p, daily_max: d, monthly_max: mo, min_free: f, goals: picked };
    if (expiry !== "never") body.expires_at = new Date(Date.now() + Number(expiry) * 86400000).toISOString();
    send(body);
  };

  const revoke = () => send({ active: false, max_per_save: 0, daily_max: 0, monthly_max: 0, min_free: 0, goals: [] });

  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <Screen header={false}>
      <Panel>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <T v="heading">Saving without asking</T>
          <Chip label={m.active ? "On" : "Off"} tone={m.active ? "accent" : "neutral"} />
        </View>
        <T v="body" tone="muted">
          {m.active
            ? `BuckMe saves on its own up to ${rs(m.max_per_save)} a time, ${rs(m.daily_max)} a day and ${rs(m.monthly_max)} a month, keeping ${rs(m.min_free)} free${
                m.expires_at ? `, until ${new Date(m.expires_at).toLocaleDateString("en-IN")}` : ""
              }.`
            : "Right now every saving waits for your OK in the Inbox."}
        </T>
        <T v="caption" tone="muted">
          Anything bigger still asks you. The guardrails check every saving, and each one is in the audit log. Sandbox: no real money moves.
        </T>
      </Panel>

      <View style={{ gap: space.md }}>
        <SectionHeader title="Limits" />
        <Field label="Most per saving (₹)" value={perSave} onChangeText={setPerSave} keyboardType="decimal-pad" />
        <Field label="Most per day (₹)" value={daily} onChangeText={setDaily} keyboardType="decimal-pad" />
        <Field label="Most per month (₹)" value={monthly} onChangeText={setMonthly} keyboardType="decimal-pad" />
        <Field label="Always keep free to spend (₹)" value={minFree} onChangeText={setMinFree} keyboardType="decimal-pad" hint="Never saves on its own if it would leave less than this." />
      </View>

      <View style={{ gap: space.md }}>
        <SectionHeader title="Goals it may fill" />
        <T v="caption" tone="muted">
          None picked means any goal.
        </T>
        <View style={{ backgroundColor: c.surface, borderRadius: radius.panel, overflow: "hidden" }}>
          {goals.map((g, i) => {
            const on = picked.includes(g.id);
            return (
              <Press
                key={g.id}
                onPress={() => toggle(g.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}
              >
                <T v="label" style={{ flex: 1 }}>
                  {g.name}
                </T>
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    borderWidth: on ? 0 : 1.5,
                    borderColor: c.faint,
                    backgroundColor: on ? c.ink : "transparent",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {on ? <Check size={13} color={c.onInk} weight="bold" /> : null}
                </View>
              </Press>
            );
          })}
        </View>
      </View>

      <View style={{ gap: space.md }}>
        <SectionHeader title="Ends" />
        <Choice<Expiry>
          value={expiry}
          onChange={setExpiry}
          options={[
            { value: "never", label: "When I turn it off" },
            { value: "30", label: "In 30 days" },
            { value: "90", label: "In 90 days" },
          ]}
        />
      </View>

      {err ? <ErrorText>{err}</ErrorText> : null}
      <Button label={busy ? "Saving..." : m.active ? "Update" : "Turn on"} disabled={busy} onPress={grant} />
      {m.active ? <Button label="Turn off" kind="secondary" disabled={busy} onPress={revoke} /> : null}
    </Screen>
  );
}
