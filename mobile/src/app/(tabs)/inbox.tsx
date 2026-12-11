import { useState } from "react";
import { RefreshControl, View } from "react-native";
import { call, Config, Proposal, rs, when } from "@/lib/api";
import { radius, space, useColors } from "@/lib/theme";
import { Button, Empty, ErrorText, Panel, Screen, Skeleton, T } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const load = (cfg: Config) => call<Proposal[]>(cfg, `/users/${encodeURIComponent(cfg.user)}/proposals?status=pending_approval`);

export default function Inbox() {
  const c = useColors();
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
    <Screen refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={c.muted} />}>
      <View style={{ gap: 4 }}>
        <T v="title">Inbox</T>
        <T v="caption" tone="muted">
          Savings above your approval limit wait here for your OK.
        </T>
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {msg ? <T v="label">{msg}</T> : null}
      {!data && !error ? (
        <>
          <Skeleton height={150} round={radius.panel} />
          <Skeleton height={150} round={radius.panel} />
        </>
      ) : null}
      {data && data.length === 0 ? <Empty title="All clear" body="Nothing is waiting. New savings above your limit show up here." /> : null}
      {data?.map((p) => (
        <Panel key={p.id}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
            <T v="number">{rs(p.amount)}</T>
            <T v="caption" tone="faint">
              {when(p.created_at)}
            </T>
          </View>
          {p.transaction ? (
            <T v="caption" tone="muted">
              After {p.transaction.direction} of {rs(p.transaction.amount)} at {p.transaction.merchant}
            </T>
          ) : null}
          <T>{p.explanation || p.reason}</T>
          <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.xs }}>
            <View style={{ flex: 1 }}>
              <Button label="Decline" kind="secondary" disabled={!!busy} onPress={() => act(p.id, "decline")} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={busy === p.id ? "Saving..." : "Approve"} disabled={!!busy} onPress={() => act(p.id, "approve")} />
            </View>
          </View>
        </Panel>
      ))}
    </Screen>
  );
}
