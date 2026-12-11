import { router } from "expo-router";
import { useState } from "react";
import { call, User } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { Field, toPaise } from "@/lib/form";
import { Button, ErrorText, Screen, T } from "@/lib/ui";

const ID_RE = /^[a-z0-9_-]{2,30}$/;

export default function Setup() {
  const { cfg, save } = useConfig();
  const [uid, setUid] = useState(cfg.user && cfg.user !== "demo" ? cfg.user : "");
  const [name, setName] = useState("");
  const [balance, setBalance] = useState("");
  const [floor, setFloor] = useState("5000");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr("");
    const bal = toPaise(balance);
    const min = toPaise(floor);
    const id = uid.trim().toLowerCase();
    if (!ID_RE.test(id) || id === "demo" || id === "lab") return setErr("Pick a user id: 2-30 lowercase letters, numbers, - or _, like shashank");
    if (!name.trim()) return setErr("Enter your name");
    if (bal === null) return setErr("Enter your current bank balance, like 12500 or 12500.50");
    if (min === null) return setErr("Enter the amount to always keep, like 5000");
    setBusy(true);
    const next = { ...cfg, user: id };
    try {
      let allowlist: string[] = [];
      let exists = false;
      try {
        const cur = await call<User>(next, `/users/${id}`);
        allowlist = cur.limits.allowlist || [];
        exists = true;
      } catch {}
      // Only the phone already using this id may update it, so nobody overwrites a teammate's account.
      if (exists && cfg.user !== id) {
        setBusy(false);
        return setErr(`The id "${id}" is already taken. Pick another one.`);
      }
      await call<User>(next, `/users/${id}`, {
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
      await call<User>(next, `/users/${id}/balance`, { method: "POST", body: JSON.stringify({ balance: bal }) });
      await save(next);
      router.replace("/goal");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen header={false}>
      <T v="caption" tone="muted">
        Check your bank app for the balance. BuckMe keeps it up to date from your bank SMS after this, and you can correct it any time.
      </T>
      <Field label="Your user id" hint="Lowercase, like shashank. It is how BuckMe knows your account." value={uid} onChangeText={setUid} autoCapitalize="none" autoCorrect={false} placeholder="shashank" />
      <Field label="Your name" value={name} onChangeText={setName} placeholder="Name" />
      <Field label="Current bank balance (₹)" value={balance} onChangeText={setBalance} keyboardType="decimal-pad" placeholder="12500" />
      <Field
        label="Always keep at least (₹)"
        hint="BuckMe never saves if it would take your balance below this."
        value={floor}
        onChangeText={setFloor}
        keyboardType="decimal-pad"
      />
      <T v="caption" tone="muted">
        Saving limits start at ₹200 per payment, ₹500 a day and ₹5,000 a month. Anything above ₹50 asks you first.
      </T>
      <Button label={busy ? "Saving..." : "Create my account"} disabled={busy} onPress={submit} />
      {err ? <ErrorText>{err}</ErrorText> : null}
    </Screen>
  );
}
