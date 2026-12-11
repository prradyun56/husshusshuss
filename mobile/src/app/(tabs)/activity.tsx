import { ArrowsClockwise } from "phosphor-react-native";
import { FlatList, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { call, Config, Proposal, rs, userPath, when } from "@/lib/api";
import { TAB_BAR_SPACE } from "@/lib/PillTabBar";
import { radius, space, useColors } from "@/lib/theme";
import { Chip, Empty, ErrorText, Press, Skeleton, T } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const load = (cfg: Config) => call<Proposal[]>(cfg, `/users/${encodeURIComponent(cfg.user)}/proposals?limit=100`);

const STATUS: Record<string, { label: string; tone: "ink" | "accent" | "neutral" }> = {
  executed: { label: "Saved", tone: "ink" },
  pending_approval: { label: "Waiting", tone: "accent" },
  rejected: { label: "Blocked by a rule", tone: "neutral" },
  agent_error: { label: "Not saved", tone: "neutral" },
  failed: { label: "Failed", tone: "accent" },
  declined: { label: "Declined", tone: "neutral" },
  skipped: { label: "Skipped", tone: "neutral" },
};

export default function Activity() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { data, error, loading, reload, cfg } = useLoad(load);

  const refreshPayout = async (transferId: string) => {
    try {
      await call(cfg, userPath(cfg, `/transfers/${encodeURIComponent(transferId)}/payout/refresh`), { method: "POST" });
    } catch {
      // Razorpay unreachable: the old status stays on screen.
    }
    reload();
  };

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: insets.top + space.lg, paddingBottom: TAB_BAR_SPACE + insets.bottom + space.lg }}
      data={data || []}
      keyExtractor={(p) => p.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={c.muted} />}
      ListHeaderComponent={
        <View style={{ gap: space.lg, marginBottom: space.lg }}>
          <T v="title">Activity</T>
          {error ? <ErrorText>{error}</ErrorText> : null}
          {!data && !error ? [0, 1, 2, 3].map((i) => <Skeleton key={i} height={72} round={radius.input} />) : null}
        </View>
      }
      ListEmptyComponent={data ? <Empty title="No activity yet" body="Payments from your bank SMS and the savings they trigger appear here." /> : undefined}
      ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line }} />}
      renderItem={({ item: p }) => {
        const st = STATUS[p.status] ?? { label: p.status, tone: "neutral" as const };
        const t = p.transaction;
        return (
          <View style={{ paddingVertical: space.lg, gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
              <T v="label" numberOfLines={1} style={{ flex: 1 }}>
                {t ? t.merchant : "Transaction"}
              </T>
              {t ? (
                <T v="label" style={{ fontVariant: ["tabular-nums"], color: t.direction === "credit" ? c.ink : c.muted }}>
                  {t.direction === "credit" ? "+" : "-"}
                  {rs(t.amount)}
                </T>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" }}>
              <Chip label={p.amount > 0 ? `${st.label} ${rs(p.amount)}` : st.label} tone={st.tone} />
              <T v="caption" tone="faint">
                {when(p.created_at)}
              </T>
            </View>
            {p.explanation || p.policy_reason || p.reason ? (
              <T v="caption" tone="muted">
                {p.explanation || p.policy_reason || p.reason}
              </T>
            ) : null}
            {p.transfer?.provider_status ? (
              <Press
                onPress={() => refreshPayout(p.transfer!.id)}
                accessibilityRole="button"
                accessibilityHint="Checks Razorpay for the latest status"
                style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" }}
              >
                <ArrowsClockwise size={13} color={c.muted} />
                <T v="caption" tone="muted">
                  Razorpay {p.transfer.provider_status}
                  {p.transfer.provider_ref ? `, ${p.transfer.provider_ref}` : ""}
                </T>
              </Press>
            ) : null}
          </View>
        );
      }}
    />
  );
}
