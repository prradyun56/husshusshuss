import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Pressable, Text, TextInput, TextInputProps, View } from "react-native";
import { c, Muted, s } from "./ui";

export function toPaise(v: string): number | null {
  const clean = v.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(parseFloat(clean) * 100);
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.text}>{label}</Text>
      <TextInput style={s.input} autoCorrect={false} placeholderTextColor={c.muted} {...props} />
      {hint ? <Muted>{hint}</Muted> : null}
    </View>
  );
}

export function Choice<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[s.box, { borderColor: on ? c.accent : c.line, borderWidth: on ? 2 : 1, padding: 10 }]}
          >
            <Text style={[s.title, on && { color: c.accent }]}>{o.label}</Text>
            {o.hint ? <Muted>{o.hint}</Muted> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function DateField({ label, value, onChange, minimumDate }: { label: string; value: Date; onChange: (d: Date) => void; minimumDate?: Date }) {
  const open = () =>
    DateTimePickerAndroid.open({
      value,
      mode: "date",
      minimumDate,
      onValueChange: (_e, d) => d && onChange(d),
      onDismiss: () => {},
    });
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.text}>{label}</Text>
      <Pressable onPress={open} style={[s.input, { paddingVertical: 12 }]}>
        <Text style={s.text}>{value.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</Text>
      </Pressable>
      <Muted>Tap to pick a date</Muted>
    </View>
  );
}
