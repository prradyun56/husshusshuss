import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { call, Config, day, Goal, rs, userPath } from "./api";
import { toPaise } from "./form";
import { Bar, Box, Button, c, ErrorText, Muted, s } from "./ui";

function requestId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function GoalCard({ g, cfg, onChanged }: { g: Goal; cfg: Config; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [rid, setRid] = useState(requestId());
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const note = g.unlock_note ? g.unlock_note.charAt(0).toUpperCase() + g.unlock_note.slice(1) : "";
  const canWithdraw = g.available !== false && g.saved > 0;

  const submit = async () => {
    setErr("");
    const v = toPaise(amount);
    if (!v || v <= 0) return setErr("Enter an amount, like 50");
    if (v > g.saved) return setErr(`Only ${rs(g.saved)} is saved here`);
    setBusy(true);
    try {
      await call(cfg, userPath(cfg, `/goals/${encodeURIComponent(g.id)}/withdraw`), {
        method: "POST",
        body: JSON.stringify({ amount: v, request_id: rid }),
      });
      setMsg(`${rs(v)} is back in your free balance`);
      setOpen(false);
      setAmount("");
      setRid(requestId());
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box>
      <View style={s.row}>
        <Text style={s.title}>{g.name}</Text>
        <Muted>by {day(g.deadline)}</Muted>
      </View>
      <Bar value={g.target ? g.saved / g.target : 0} />
      <Muted>
        {rs(g.saved)} of {rs(g.target)}
      </Muted>
      {note ? (
        <Text style={{ fontSize: 13, color: g.available ? c.good : c.warn }}>
          {g.available ? "🔓 " : "🔒 "}
          {note}
        </Text>
      ) : null}
      {msg ? <Text style={{ fontSize: 13, color: c.good }}>{msg}</Text> : null}
      {canWithdraw && !open ? (
        <Text style={{ color: c.accent, marginTop: 4 }} onPress={() => { setOpen(true); setMsg(""); }}>
          Withdraw
        </Text>
      ) : null}
      {open ? (
        <View style={{ gap: 6, marginTop: 6 }}>
          <TextInput style={s.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={`Up to ${rs(g.saved)}`} />
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Button label="Cancel" onPress={() => { setOpen(false); setErr(""); }} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={busy ? "..." : "Withdraw"} primary disabled={busy} onPress={submit} />
            </View>
          </View>
          <Muted>Sandbox: the money becomes free to spend again in BuckMe. Nothing moves in your bank.</Muted>
        </View>
      ) : null}
      {err ? <ErrorText>{err}</ErrorText> : null}
    </Box>
  );
}
