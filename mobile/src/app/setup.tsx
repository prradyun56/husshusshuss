import { router } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";
import { call, User } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { Field, toPaise } from "@/lib/form";
import { Box, Button, ErrorText, Muted, s, Title } from "@/lib/ui";

const MY_ID = "me";

export default function Setup() {
  const { cfg, save } = useConfig();
  const [name, setName] = useState("");
  const [balance, setBalance] = useState("");
  const [floor, setFloor] = useState("5000");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr("");
    const bal = toPaise(balance);
    const min = toPaise(floor);
    if (!name.trim()) return setErr("Enter your name");
    if (bal === null) return setErr("Enter your current bank balance, like 12500 or 12500.50");
    if (min === null) return setErr("Enter the amount to always keep, like 5000");
    setBusy(true);
    const next = { ...cfg, user: MY_ID };
    try {
      let allowlist: string[] = [];
      try {
        const cur = await call<User>(next, `/users/${MY_ID}`);
        allowlist = cur.limits.allowlist || [];
      } catch {}
      await call<User>(next, `/users/${MY_ID}`, {
        method: "PUT",
        body: JSON.stringify({
          name: name.trim(),
          balance: bal,
          limits: {
            min_balance: min,
            per_txn_cap: 20000,
            daily_cap: 50000,
            monthly_cap: 500000,
            overdraft_threshold: 0.15,
            approval_above: 5000,
            allowlist,
          },
        }),
      });
      await call<User>(next, `/users/${MY_ID}/balance`, { method: "POST", body: JSON.stringify({ balance: bal }) });
      await save(next);
      router.replace("/goal");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Box>
        <Title>Your account</Title>
        <Muted>Check your bank app for the balance. SaveGuard keeps it up to date from your bank SMS after this, and you can correct it any time.</Muted>
      </Box>
      <Field label="Your name" value={name} onChangeText={setName} placeholder="Name" />
      <Field label="Current bank balance (₹)" value={balance} onChangeText={setBalance} keyboardType="decimal-pad" placeholder="12500" />
      <Field
        label="Always keep at least (₹)"
        hint="SaveGuard never saves if it would take your balance below this."
        value={floor}
        onChangeText={setFloor}
        keyboardType="decimal-pad"
      />
      <Muted>Saving limits start at ₹200 per payment, ₹500 a day and ₹5,000 a month. Anything above ₹50 asks you first.</Muted>
      <Button label={busy ? "Saving..." : "Create my account"} primary disabled={busy} onPress={submit} />
      {err ? <ErrorText>{err}</ErrorText> : null}
    </ScrollView>
  );
}
