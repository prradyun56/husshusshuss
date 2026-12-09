import { useState } from "react";
import { ScrollView, Text, TextInput } from "react-native";
import { call, User } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { SmsSection } from "@/lib/SmsSection";
import { Box, Button, ErrorText, Muted, s, Title } from "@/lib/ui";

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
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Box>
        <Title>Server</Title>
        <Muted>The ngrok address from your laptop, like https://something.ngrok-free.dev</Muted>
        <TextInput style={s.input} value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://..." />
        <Muted>Access token (API_TOKEN in the .env file on your laptop)</Muted>
        <TextInput style={s.input} value={token} onChangeText={setToken} autoCapitalize="none" autoCorrect={false} secureTextEntry placeholder="token" />
        <Muted>User id</Muted>
        <TextInput style={s.input} value={user} onChangeText={setUser} autoCapitalize="none" autoCorrect={false} />
        <Button label={busy ? "Checking..." : "Test and save"} primary disabled={busy || !url || !token} onPress={test} />
        {msg ? <Text style={[s.text, { color: "#137a3a" }]}>{msg}</Text> : null}
        {err ? <ErrorText>{err}</ErrorText> : null}
      </Box>
      <SmsSection />
      <Box>
        <Title>Sandbox only</Title>
        <Muted>BuckMe moves pretend money between pretend accounts. Your real bank is never touched.</Muted>
      </Box>
      <Button label="Forget this server" onPress={() => clear().then(() => setMsg(""))} />
    </ScrollView>
  );
}
