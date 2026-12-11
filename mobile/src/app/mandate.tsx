import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { call, Config, Goal, Mandate, rs, userPath } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { Choice, Field, toPaise } from "@/lib/form";
import { useLoad } from "@/lib/useLoad";
import { Box, Button, c, ErrorText, Loading, Muted, s, Title } from "@/lib/ui";

type Expiry = "never" | "30" | "90";

const load = async (cfg: Config) => {
  const [m, goals] = await Promise.all([call<Mandate>(cfg, userPath(cfg, "/mandate")), call<Goal[]>(cfg, userPath(cfg, "/goals"))]);
  return { m, goals };
};

const rupees = (p: number) => (p > 0 ? String(p / 100) : "");

export default function MandateScreen() {
  const { data, error } = useLoad(load);
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Loading />;
  return <MandateForm m={data.m} goals={data.goals} />;
}

function MandateForm({ m, goals }: { m: Mandate; goals: Goal[] }) {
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
    const p = toPaise(perSave), d = toPaise(daily), mo = toPaise(monthly), f = toPaise(minFree || "0");
    if (!p || !d || !mo || f === null) return setErr("Fill every amount, like 50");
    if (p > d || d > mo) return setErr("Per save must be at most daily, and daily at most monthly");
    const body: Partial<Mandate> = { active: true, max_per_save: p, daily_max: d, monthly_max: mo, min_free: f, goals: picked };
    if (expiry !== "never") body.expires_at = new Date(Date.now() + Number(expiry) * 86400000).toISOString();
    send(body);
  };

  const revoke = () => send({ active: false, max_per_save: 0, daily_max: 0, monthly_max: 0, min_free: 0, goals: [] });

  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Box>
        <Title>{m.active ? "Mandate is ON" : "Mandate is OFF"}</Title>
        {m.active ? (
          <Muted>
            BuckMe saves on its own up to {rs(m.max_per_save)} per save, {rs(m.daily_max)} a day and {rs(m.monthly_max)} a month, keeping at least {rs(m.min_free)} free
            {m.expires_at ? `, until ${new Date(m.expires_at).toLocaleDateString("en-IN")}` : ""}.
          </Muted>
        ) : (
          <Muted>Every saving waits for you to approve it in the Inbox.</Muted>
        )}
        <Muted>The guardrails still check every saving. Anything outside the mandate goes to your Inbox. Every action is in the audit log. Sandbox: no real money moves.</Muted>
      </Box>
      <Field label="Most per saving (₹)" value={perSave} onChangeText={setPerSave} keyboardType="decimal-pad" />
      <Field label="Most per day (₹)" value={daily} onChangeText={setDaily} keyboardType="decimal-pad" />
      <Field label="Most per month (₹)" value={monthly} onChangeText={setMonthly} keyboardType="decimal-pad" />
      <Field label="Always keep free to spend (₹)" value={minFree} onChangeText={setMinFree} keyboardType="decimal-pad" hint="BuckMe never saves on its own if it would leave less than this free." />
      <Text style={s.text}>Which goals? (none picked = any goal)</Text>
      <View style={{ gap: 6 }}>
        {goals.map((g) => {
          const on = picked.includes(g.id);
          return (
            <Pressable key={g.id} onPress={() => toggle(g.id)} style={[s.box, { padding: 10, borderColor: on ? c.accent : c.line, borderWidth: on ? 2 : 1 }]}>
              <Text style={[s.title, on && { color: c.accent }]}>
                {on ? "☑ " : "☐ "}
                {g.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={s.text}>Ends</Text>
      <Choice<Expiry>
        value={expiry}
        onChange={setExpiry}
        options={[
          { value: "never", label: "When I turn it off" },
          { value: "30", label: "In 30 days" },
          { value: "90", label: "In 90 days" },
        ]}
      />
      {err ? <ErrorText>{err}</ErrorText> : null}
      <Button label={busy ? "Saving..." : m.active ? "Update mandate" : "Turn on mandate"} primary disabled={busy} onPress={grant} />
      {m.active ? <Button label="Turn off (revoke)" disabled={busy} onPress={revoke} /> : null}
    </ScrollView>
  );
}
