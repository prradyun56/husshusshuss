import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { call, Goal, LedgerEntry, userPath } from "@/lib/api";
import { AmountPicker } from "@/lib/AmountPicker";
import { useConfig } from "@/lib/config";
import { Choice, DateField, Field, isoDay, Segmented } from "@/lib/form";
import { pace } from "@/lib/pace";
import { space } from "@/lib/theme";
import { Button, ErrorText, Screen, T } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

type Lock = "flexible" | "until_deadline" | "until_target";
type Priority = "1" | "2" | "3";

function inMonths(n: number) {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return d;
}

function tomorrow() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d;
}

// Overall saving speed across every goal, so the picker can say how long a target would take.
const loadPace = async (cfg: Parameters<typeof call>[0]) => {
  const l = await call<LedgerEntry[]>(cfg, userPath(cfg, "/ledger?limit=2000"));
  const entries = l.filter((e) => e.account.startsWith("goal:"));
  return pace(entries, Number.MAX_SAFE_INTEGER, 0, inMonths(12), new Date()).perDay;
};

export default function NewGoal() {
  const { cfg } = useConfig();
  const { data: perDay } = useLoad(loadPace);
  const [name, setName] = useState("");
  const [target, setTarget] = useState(10000);
  const [deadline, setDeadline] = useState(inMonths(6));
  const [priority, setPriority] = useState<Priority>("1");
  const [lock, setLock] = useState<Lock>("flexible");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr("");
    if (!name.trim()) return setErr("Give the goal a name");
    if (!target || target <= 0) return setErr("Pick a target amount");
    if (deadline.getTime() < Date.now()) return setErr("Pick a date in the future");
    setBusy(true);
    try {
      await call<Goal>(cfg, userPath(cfg, "/goals"), {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), target: target * 100, deadline: isoDay(deadline), priority: Number(priority), lock }),
      });
      if (router.canGoBack()) router.back();
      else router.replace("/");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen header={false} contentContainerStyle={{ gap: space.xxl }}>
      <Field label="What are you saving for?" value={name} onChangeText={setName} placeholder="New phone" autoCapitalize="sentences" />

      <View style={{ gap: space.sm }}>
        <T v="label">Target</T>
        <AmountPicker value={target} onChange={setTarget} perDay={perDay} />
      </View>

      <DateField label="By when?" value={deadline} onChange={setDeadline} minimumDate={tomorrow()} />

      <View style={{ gap: space.sm }}>
        <T v="label">How important?</T>
        <Segmented<Priority>
          value={priority}
          onChange={setPriority}
          options={[
            { value: "1", label: "High" },
            { value: "2", label: "Medium" },
            { value: "3", label: "Low" },
          ]}
        />
        <T v="caption" tone="muted">
          High priority goals get the biggest share of each saving.
        </T>
      </View>

      <View style={{ gap: space.sm }}>
        <T v="label">When can you take the money out?</T>
        <Choice<Lock>
          value={lock}
          onChange={setLock}
          options={[
            { value: "flexible", label: "Any time", hint: "Withdraw whenever you want" },
            { value: "until_deadline", label: "Locked until the date", hint: "No withdrawals before the date above" },
            { value: "until_target", label: "Locked until the target", hint: "No withdrawals until it is fully saved" },
          ]}
        />
        <T v="caption" tone="muted">
          Once money is in a locked goal, the lock cannot be loosened.
        </T>
      </View>

      <View style={{ gap: space.sm }}>
        <Button label={busy ? "Creating..." : "Create goal"} disabled={busy} onPress={submit} />
        {err ? <ErrorText>{err}</ErrorText> : null}
      </View>
    </Screen>
  );
}
