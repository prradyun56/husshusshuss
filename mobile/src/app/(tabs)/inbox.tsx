import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { call, Config, Proposal, rs, when } from "@/lib/api";
import { Box, Button, ErrorText, Loading, Muted, s, Title } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const load = (cfg: Config) =>
  call<Proposal[]>(cfg, `/users/${encodeURIComponent(cfg.user)}/proposals?status=pending_approval`);

export default function Inbox() {
  const { data, error, loading, reload, cfg } = useLoad(load);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  const act = async (id: string, what: "approve" | "decline") => {
    setBusy(id);
    setMsg("");
    try {
      const p = await call<Proposal>(cfg, `/proposals/${id}/${what}`, { method: "POST" });
      setMsg(p.status === "executed" ? `Saved ${rs(p.amount)}` : p.policy_reason || p.status);
      reload();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {msg ? <Muted>{msg}</Muted> : null}
      {!data && !error ? <Loading /> : null}
      {data && data.length === 0 ? <Muted>Nothing waiting. Savings above your approval limit show up here.</Muted> : null}
      {data?.map((p) => (
        <Box key={p.id}>
          <View style={s.row}>
            <Title>{rs(p.amount)}</Title>
            <Muted>{when(p.created_at)}</Muted>
          </View>
          {p.transaction ? (
            <Muted>
              After {p.transaction.direction} {rs(p.transaction.amount)} at {p.transaction.merchant}
            </Muted>
          ) : null}
          <Text style={s.text}>{p.explanation || p.reason}</Text>
          <View style={[s.row, { marginTop: 6 }]}>
            <View style={{ flex: 1 }}>
              <Button label="Decline" disabled={!!busy} onPress={() => act(p.id, "decline")} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={busy === p.id ? "..." : "Approve"} primary disabled={!!busy} onPress={() => act(p.id, "approve")} />
            </View>
          </View>
        </Box>
      ))}
    </ScrollView>
  );
}
