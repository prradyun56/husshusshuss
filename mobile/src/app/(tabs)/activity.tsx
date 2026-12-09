import { FlatList, RefreshControl, Text, View } from "react-native";
import { call, Config, Proposal, rs, when } from "@/lib/api";
import { Box, ErrorText, Loading, Muted, s, Status } from "@/lib/ui";
import { useLoad } from "@/lib/useLoad";

const load = (cfg: Config) => call<Proposal[]>(cfg, `/users/${encodeURIComponent(cfg.user)}/proposals?limit=100`);

export default function Activity() {
  const { data, error, loading, reload } = useLoad(load);

  return (
    <FlatList
      style={s.screen}
      contentContainerStyle={s.content}
      data={data || []}
      keyExtractor={(p) => p.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}
      ListHeaderComponent={error ? <ErrorText>{error}</ErrorText> : !data ? <Loading /> : undefined}
      ListEmptyComponent={data ? <Muted>No activity yet.</Muted> : undefined}
      renderItem={({ item: p }) => (
        <Box>
          <View style={s.row}>
            <Text style={s.title}>
              {p.transaction ? `${p.transaction.merchant} ${p.transaction.direction === "credit" ? "+" : "-"}${rs(p.transaction.amount)}` : "Transaction"}
            </Text>
            <Status status={p.status} />
          </View>
          {p.amount > 0 ? <Muted>Saving {rs(p.amount)}</Muted> : null}
          <Text style={s.text}>{p.explanation || p.policy_reason || p.reason}</Text>
          <Muted>{when(p.created_at)}</Muted>
        </Box>
      )}
    />
  );
}
