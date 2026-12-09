import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { call, Goal, userPath } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { Choice, Field, toPaise } from "@/lib/form";
import { Button, ErrorText, Muted, s } from "@/lib/ui";

type Lock = "flexible" | "until_deadline" | "until_target";
type Priority = "1" | "2" | "3";

function inMonths(n: number) {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 10);
}

export default function NewGoal() {
  const { cfg } = useConfig();
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState(inMonths(6));
  const [priority, setPriority] = useState<Priority>("1");
  const [lock, setLock] = useState<Lock>("flexible");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr("");
    const t = toPaise(target);
    if (!name.trim()) return setErr("Give the goal a name");
    if (!t || t <= 0) return setErr("Enter a target amount, like 20000");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || isNaN(new Date(deadline).getTime())) return setErr("Date must look like 2027-06-01");
    if (new Date(deadline).getTime() < Date.now()) return setErr("Pick a date in the future");
    setBusy(true);
    try {
      await call<Goal>(cfg, userPath(cfg, "/goals"), {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), target: t, deadline, priority: Number(priority), lock }),
      });
      router.replace("/");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Field label="What are you saving for?" value={name} onChangeText={setName} placeholder="Emergency fund" />
      <Field label="Target (₹)" value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="20000" />
      <Field label="By when? (YYYY-MM-DD)" value={deadline} onChangeText={setDeadline} autoCapitalize="none" />
      <Text style={s.text}>How important?</Text>
      <Choice<Priority>
        value={priority}
        onChange={setPriority}
        options={[
          { value: "1", label: "High", hint: "Gets most of each saving" },
          { value: "2", label: "Medium" },
          { value: "3", label: "Low" },
        ]}
      />
      <Text style={s.text}>When can you take the money out?</Text>
      <Choice<Lock>
        value={lock}
        onChange={setLock}
        options={[
          { value: "flexible", label: "Any time", hint: "Withdraw whenever you want" },
          { value: "until_deadline", label: "Locked until the date", hint: "Can't withdraw before the date above" },
          { value: "until_target", label: "Locked until the target", hint: "Can't withdraw until it's fully saved" },
        ]}
      />
      <Muted>Once money is saved in a locked goal, the lock can't be loosened.</Muted>
      <Button label={busy ? "Saving..." : "Add goal"} primary disabled={busy} onPress={submit} />
      {err ? <ErrorText>{err}</ErrorText> : null}
    </ScrollView>
  );
}
