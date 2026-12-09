import { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

export const c = {
  bg: "#ffffff",
  text: "#111111",
  muted: "#6b6b6b",
  line: "#e4e4e4",
  accent: "#1f5eff",
  good: "#137a3a",
  bad: "#b3261e",
  warn: "#8a5a00",
};

export function Box({ children }: { children: ReactNode }) {
  return <View style={s.box}>{children}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={s.title}>{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={s.muted}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <Text style={s.err}>{children}</Text>;
}

export function Button({
  label,
  onPress,
  primary,
  disabled,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [s.btn, primary && s.btnPrimary, (pressed || disabled) && { opacity: 0.6 }]}
    >
      <Text style={[s.btnText, primary && { color: "#fff" }]}>{label}</Text>
    </Pressable>
  );
}

export function Loading() {
  return (
    <View style={{ padding: 24 }}>
      <ActivityIndicator />
    </View>
  );
}

const statusColor: Record<string, string> = {
  executed: c.good,
  rejected: c.bad,
  failed: c.bad,
  agent_error: c.bad,
  pending_approval: c.warn,
  declined: c.muted,
  skipped: c.muted,
};

const statusLabel: Record<string, string> = {
  executed: "saved",
  rejected: "blocked",
  pending_approval: "needs you",
  declined: "declined",
  skipped: "skipped",
  failed: "failed",
  agent_error: "agent error",
};

export function Status({ status }: { status: string }) {
  return <Text style={[s.status, { color: statusColor[status] || c.muted }]}>{statusLabel[status] || status}</Text>;
}

export function Bar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={s.barTrack}>
      <View style={[s.barFill, { width: `${pct * 100}%` }]} />
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  content: { padding: 16, gap: 12 },
  box: { borderWidth: 1, borderColor: c.line, borderRadius: 8, padding: 14, gap: 6, backgroundColor: c.bg },
  title: { fontSize: 15, fontWeight: "600", color: c.text },
  big: { fontSize: 28, fontWeight: "600", color: c.text },
  text: { fontSize: 14, color: c.text },
  muted: { fontSize: 13, color: c.muted },
  err: { fontSize: 13, color: c.bad },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  btn: { borderWidth: 1, borderColor: c.line, borderRadius: 6, paddingVertical: 10, paddingHorizontal: 14, alignItems: "center" },
  btnPrimary: { backgroundColor: c.accent, borderColor: c.accent },
  btnText: { fontSize: 14, fontWeight: "500", color: c.text },
  input: { borderWidth: 1, borderColor: c.line, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, color: c.text },
  status: { fontSize: 12, fontWeight: "600", textTransform: "uppercase" },
  barTrack: { height: 6, backgroundColor: c.line, borderRadius: 3, overflow: "hidden" },
  barFill: { height: 6, backgroundColor: c.accent },
});
