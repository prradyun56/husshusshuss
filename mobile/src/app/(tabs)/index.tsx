import { Link } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { call, Config, Dashboard, day, rs, userPath } from "@/lib/api";
import { toPaise } from "@/lib/form";
import { Bar, Box, Button, c, ErrorText, Loading, Muted, s, Title } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const load = (cfg: Config) => call<Dashboard>(cfg, userPath(cfg, "/dashboard"));

export default function Home() {
  const { data, error, loading, reload, cfg } = useLoad(load);
  const [sms, setSms] = useState("");
  const [smsMsg, setSmsMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [editBal, setEditBal] = useState(false);
  const [bal, setBal] = useState("");
  const [balErr, setBalErr] = useState("");

  if (!cfg.url || !cfg.token) {
    return (
      <View style={[s.screen, s.content]}>
        <Box>
          <Title>Connect to your laptop</Title>
          <Muted>Open Settings and enter the server address and access token.</Muted>
          <Link href="/settings" style={{ color: "#1f5eff", marginTop: 6 }}>
            Go to Settings
          </Link>
        </Box>
      </View>
    );
  }

  const sendSms = async () => {
    setBusy(true);
    setSmsMsg("");
    try {
      const r = await call<{ parsed: { amount: number; direction: string; merchant: string }; result: { status?: string } }>(
        cfg,
        userPath(cfg, "/sms"),
        { method: "POST", body: JSON.stringify({ text: sms }) },
      );
      setSmsMsg(`${r.parsed.direction} ${rs(r.parsed.amount)} ${r.parsed.merchant} recorded`);
      setSms("");
      reload();
    } catch (e: any) {
      setSmsMsg(e.message);
    } finally {
      setBusy(false);
    }
  };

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

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {!data && !error ? <Loading /> : null}
      {cfg.user === "demo" ? (
        <Box>
          <Title>You're looking at the demo account</Title>
          <Muted>Set up your own account with your real balance and goals.</Muted>
          <Link href="/setup" style={{ color: c.accent, marginTop: 4 }}>
            Set up my account
          </Link>
        </Box>
      ) : null}
      {data ? (
        <>
          <Box>
            <View style={s.row}>
              <Muted>Bank balance (tracked)</Muted>
              <Text style={{ color: c.accent }} onPress={() => setEditBal(!editBal)}>
                {editBal ? "Cancel" : "Correct"}
              </Text>
            </View>
            <Text style={s.big}>{rs(data.user.balance)}</Text>
            <Muted>Set aside for goals: {rs(data.set_aside ?? 0)}</Muted>
            <Text style={s.title}>Free to spend: {rs(data.free ?? data.user.balance)}</Text>
            <Muted>BuckMe only saves when free money stays above {rs(data.user.limits.min_balance)}</Muted>
            {editBal ? (
              <View style={{ gap: 6, marginTop: 6 }}>
                <TextInput style={s.input} value={bal} onChangeText={setBal} keyboardType="decimal-pad" placeholder="Balance from your bank app" />
                <Button label="Save balance" primary onPress={saveBalance} />
                {balErr ? <ErrorText>{balErr}</ErrorText> : null}
              </View>
            ) : null}
          </Box>
          <Box>
            <Muted>Saved so far</Muted>
            <Text style={s.big}>{rs(data.saved_total)}</Text>
            <Muted>
              Today {rs(data.saved_today)} · This month {rs(data.saved_month)}
            </Muted>
          </Box>
          {pending > 0 ? (
            <Box>
              <Title>
                {pending} saving{pending === 1 ? "" : "s"} waiting for you
              </Title>
              <Link href="/inbox" style={{ color: "#1f5eff" }}>
                Open Inbox
              </Link>
            </Box>
          ) : null}
          <View style={s.row}>
            <Title>Goals</Title>
            <Link href="/goal" style={{ color: c.accent }}>
              + Add goal
            </Link>
          </View>
          {data.goals.length === 0 ? <Muted>No goals yet. Add one so BuckMe knows where to put savings.</Muted> : null}
          {data.goals.map((g) => (
            <Box key={g.id}>
              <View style={s.row}>
                <Text style={s.title}>{g.name}</Text>
                <Muted>by {day(g.deadline)}</Muted>
              </View>
              <Bar value={g.target ? g.saved / g.target : 0} />
              <Muted>
                {rs(g.saved)} of {rs(g.target)}
              </Muted>
              {g.unlock_note ? (
                <Text style={{ fontSize: 13, color: g.available ? c.good : c.warn }}>
                  {g.available ? "🔓 " : "🔒 "}
                  {g.unlock_note.charAt(0).toUpperCase() + g.unlock_note.slice(1)}
                </Text>
              ) : null}
            </Box>
          ))}
          <Box>
            <Title>Add a bank SMS</Title>
            <Muted>Paste a debit or credit SMS. It updates your balance and may trigger a saving.</Muted>
            <TextInput style={[s.input, { minHeight: 80, textAlignVertical: "top" }]} multiline value={sms} onChangeText={setSms} placeholder="Rs.250.00 debited from ..." />
            <Button label={busy ? "Sending..." : "Send"} primary disabled={busy || !sms.trim()} onPress={sendSms} />
            {smsMsg ? <Muted>{smsMsg}</Muted> : null}
          </Box>
        </>
      ) : null}
    </ScrollView>
  );
}
