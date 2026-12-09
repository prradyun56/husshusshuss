import { useCallback, useEffect, useState } from "react";
import { Linking, PermissionsAndroid, Platform, Text, View } from "react-native";
import { ForwarderStatus, SmsForwarder } from "../../modules/sms-forwarder";
import { useConfig } from "./config";
import { Box, Button, c, ErrorText, Muted, s, Title } from "./ui";

export function SmsSection() {
  const { cfg } = useConfig();
  const [st, setSt] = useState<ForwarderStatus | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (SmsForwarder) setSt(await SmsForwarder.status());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (SmsForwarder && st?.enabled && cfg.url && cfg.token) {
      SmsForwarder.configure(cfg.url, cfg.token, cfg.user, true).then(setSt);
    }
  }, [cfg.url, cfg.token, cfg.user, st?.enabled]);

  if (Platform.OS !== "android" || !SmsForwarder) {
    return (
      <Box>
        <Title>Read bank SMS automatically</Title>
        <Muted>Available in the installed BuckMe app, not in Expo Go.</Muted>
      </Box>
    );
  }

  const fwd = SmsForwarder;

  const enable = async () => {
    setErr("");
    setBusy(true);
    try {
      if (!cfg.url || !cfg.token) throw new Error("Connect to your laptop first (above)");
      const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECEIVE_SMS, {
        title: "Read bank SMS",
        message: "BuckMe reads payment SMS from your bank to track your balance and round up savings. OTPs and personal messages are ignored.",
        buttonPositive: "Allow",
        buttonNegative: "Not now",
      });
      if (res !== PermissionsAndroid.RESULTS.GRANTED) {
        throw new Error(
          res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
            ? "SMS permission is blocked. Open app settings, tap the ⋮ menu and choose 'Allow restricted settings', then allow SMS under Permissions."
            : "SMS permission was not given",
        );
      }
      setSt(await fwd.configure(cfg.url, cfg.token, cfg.user, true));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setSt(await fwd.configure(cfg.url, cfg.token, cfg.user, false));
  };

  const flush = async () => {
    setBusy(true);
    try {
      setSt(await fwd.flush());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box>
      <Title>Read bank SMS automatically</Title>
      <Muted>
        Only bank payment SMS (an amount with debited, credited, sent or received) go to your laptop. OTPs and messages from phone numbers never leave this phone.
      </Muted>
      <Text style={[s.text, { color: st?.enabled ? c.good : c.muted }]}>{st?.enabled ? "On" : "Off"}</Text>
      {st?.enabled ? (
        <View style={{ gap: 4 }}>
          <Muted>SMS sent so far: {st.forwarded}</Muted>
          {st.pending > 0 ? <Muted>Waiting to send: {st.pending}</Muted> : null}
          {st.last ? <Muted>Last: {st.last}</Muted> : null}
        </View>
      ) : null}
      <View style={{ gap: 8, marginTop: 6 }}>
        {st?.enabled ? (
          <>
            {st.pending > 0 ? <Button label={busy ? "Sending..." : "Send waiting SMS now"} onPress={flush} disabled={busy} /> : null}
            <Button label="Turn off" onPress={disable} />
          </>
        ) : (
          <Button label={busy ? "..." : "Turn on"} primary onPress={enable} disabled={busy} />
        )}
        {err ? (
          <>
            <ErrorText>{err}</ErrorText>
            <Button label="Open app settings" onPress={() => Linking.openSettings()} />
          </>
        ) : null}
      </View>
    </Box>
  );
}
