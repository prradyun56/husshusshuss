// Next keypad value, or null when the key would make an invalid amount.
export function press(cur: string, key: string): string | null {
  if (key === "back") return cur.slice(0, -1);
  if (key === ".") return cur.includes(".") ? null : (cur || "0") + ".";
  if (/\.\d{2}$/.test(cur)) return null;
  if (cur === "0") return key;
  if (cur.replace(".", "").length >= 8) return null;
  return cur + key;
}
