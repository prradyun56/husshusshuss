import { useState } from "react";
import { View } from "react-native";
import { call, rs, User, userPath } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { Field, Input } from "@/lib/form";
import { SmsSection } from "@/lib/SmsSection";
import { space } from "@/lib/theme";
import { Button, ErrorText, Panel, Screen, T } from "@/lib/ui";

export default function Settings() {
  const { cfg, ready } = useConfig();
  if (!ready) return null;
  return <SettingsForm key={`${cfg.url}|${cfg.token}|${cfg.user}`} />;
}

function SettingsForm() {
  const { cfg, save, clear } = useConfig();
  const [url, setUrl] = useState(cfg.url);
  const [token, setToken] = useState(cfg.token);
  const [user, setUser] = useState(cfg.user);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const test = async () => {
    setBusy(true);
    setMsg("");
    setErr("");
    const next = { url: url.trim(), token: token.trim(), user: user.trim() || "demo" };
    try {
      const u = await call<User>(next, `/users/${encodeURIComponent(next.user)}`);
      await save(next);
      setMsg(`Connected. Hi ${u.name}. Saved on this phone.`);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <T v="title">Settings</T>
      <Panel style={{ gap: space.lg }}>
        <T v="heading">Server</T>
        <Field
          label="Address"
          hint="The ngrok address from your laptop, like https://something.ngrok-free.dev"
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="https://..."
        />
        <Field label="Access token" hint="API_TOKEN in the .env file on your laptop" value={token} onChangeText={setToken} autoCapitalize="none" secureTextEntry placeholder="token" />
        <Field label="User id" value={user} onChangeText={setUser} autoCapitalize="none" />
        <Button label={busy ? "Checking..." : "Test and save"} disabled={busy || !url || !token} onPress={test} />
        {msg ? <T v="caption">{msg}</T> : null}
        {err ? <ErrorText>{err}</ErrorText> : null}
      </Panel>
      <SmsSection />
      {cfg.url && cfg.token ? <ManualSms /> : null}
      <Panel>
        <T v="heading">Sandbox only</T>
        <T v="caption" tone="muted">
          BuckMe moves pretend money between pretend accounts. Your real bank is never touched.
        </T>
      </Panel>
      <Button label="Forget this server" kind="quiet" onPress={() => clear().then(() => setMsg(""))} />
    </Screen>
  );
}

function ManualSms() {
  const { cfg } = useConfig();
  const [sms, setSms] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const r = await call<{ parsed: { amount: number; direction: string; merchant: string } }>(cfg, userPath(cfg, "/sms"), {
        method: "POST",
        body: JSON.stringify({ text: sms }),
      });
      setMsg(`Recorded ${r.parsed.direction} of ${rs(r.parsed.amount)} at ${r.parsed.merchant}`);
      setSms("");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel>
      <T v="heading">Add a bank SMS by hand</T>
      <T v="caption" tone="muted">
        Paste a debit or credit SMS. It updates your balance and may trigger a saving.
      </T>
      <View style={{ gap: space.sm }}>
        <Input multiline value={sms} onChangeText={setSms} placeholder="Rs.250.00 debited from ..." accessibilityLabel="Bank SMS text" style={{ minHeight: 88, textAlignVertical: "top" }} />
        <Button label={busy ? "Sending..." : "Send"} kind="secondary" disabled={busy || !sms.trim()} onPress={send} />
      </View>
      {msg ? <T v="caption">{msg}</T> : null}
      {err ? <ErrorText>{err}</ErrorText> : null}
    </Panel>
  );
}
