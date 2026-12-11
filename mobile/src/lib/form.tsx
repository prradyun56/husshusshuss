import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { CalendarBlank, Check } from "phosphor-react-native";
import { Platform, TextInput, TextInputProps, View } from "react-native";
import { font, radius, space, useColors } from "./theme";
import { Press, T } from "./ui";

export function toPaise(v: string): number | null {
  const clean = v.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(parseFloat(clean) * 100);
}

export function Input(props: TextInputProps) {
  const c = useColors();
  return (
    <TextInput
      autoCorrect={false}
      placeholderTextColor={c.faint}
      {...props}
      style={[{ fontFamily: font.regular, fontSize: 16, color: c.ink, backgroundColor: c.sunken, borderRadius: radius.input, paddingHorizontal: space.lg, paddingVertical: 13 }, props.style]}
    />
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: space.sm }}>
      <T v="label">{label}</T>
      <Input accessibilityLabel={label} {...props} />
      {hint ? (
        <T v="caption" tone="muted">
          {hint}
        </T>
      ) : null}
    </View>
  );
}

/** Row of pills for short options. */
export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Press
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={{ backgroundColor: on ? c.ink : c.sunken, borderRadius: radius.pill, paddingVertical: 9, paddingHorizontal: 16 }}
          >
            <T v="label" style={{ color: on ? c.onInk : c.ink, fontSize: 14 }}>
              {o.label}
            </T>
          </Press>
        );
      })}
    </View>
  );
}

/** Stacked options with a hint line each. */
export function Choice<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const c = useColors();
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.panel, overflow: "hidden" }}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <Press
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <T v="label">{o.label}</T>
              {o.hint ? (
                <T v="caption" tone="muted">
                  {o.hint}
                </T>
              ) : null}
            </View>
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                borderWidth: on ? 0 : 1.5,
                borderColor: c.faint,
                backgroundColor: on ? c.ink : "transparent",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {on ? <Check size={13} color={c.onInk} weight="bold" /> : null}
            </View>
          </Press>
        );
      })}
    </View>
  );
}

export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function inMonths(n: number) {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return d;
}

const PRESETS = [
  { label: "3 months", months: 3 },
  { label: "6 months", months: 6 },
  { label: "1 year", months: 12 },
];

/** Quick deadline presets, plus the native date picker on Android. */
export function DateField({ label, value, onChange, minimumDate }: { label: string; value: Date; onChange: (d: Date) => void; minimumDate?: Date }) {
  const c = useColors();
  const open = () =>
    DateTimePickerAndroid.open({
      value,
      mode: "date",
      minimumDate,
      onValueChange: (_e, d) => d && onChange(d),
      onDismiss: () => {},
    });
  const sameDay = (a: Date, b: Date) => isoDay(a) === isoDay(b);
  return (
    <View style={{ gap: space.sm }}>
      <T v="label">{label}</T>
      <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
        {PRESETS.map((p) => {
          const d = inMonths(p.months);
          const on = sameDay(d, value);
          return (
            <Press
              key={p.months}
              onPress={() => onChange(d)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={{ backgroundColor: on ? c.ink : c.sunken, borderRadius: radius.pill, paddingVertical: 9, paddingHorizontal: 16 }}
            >
              <T v="label" style={{ color: on ? c.onInk : c.ink, fontSize: 14 }}>
                {p.label}
              </T>
            </Press>
          );
        })}
      </View>
      <Press
        onPress={Platform.OS === "android" ? open : () => {}}
        disabled={Platform.OS !== "android"}
        accessibilityRole="button"
        accessibilityHint="Opens a calendar to pick another date"
        style={{ flexDirection: "row", alignItems: "center", gap: space.sm, backgroundColor: c.sunken, borderRadius: radius.input, paddingHorizontal: space.lg, paddingVertical: 13 }}
      >
        <CalendarBlank size={18} color={c.muted} />
        <T style={{ flex: 1 }}>{value.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</T>
        {Platform.OS === "android" ? (
          <T v="caption" tone="muted">
            Change
          </T>
        ) : null}
      </Press>
    </View>
  );
}
