import { useEffect, useState } from "react";
import { Linking, PermissionsAndroid, Platform, View } from "react-native";
import { ForwarderStatus, SmsForwarder } from "../../modules/sms-forwarder";
import { useConfig } from "./config";
import { space } from "./theme";
import { Button, Chip, ErrorText, Panel, T } from "./ui";

export function SmsSection() {
  const { cfg } = useConfig();
  const [st, setSt] = useState<ForwarderStatus | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    SmsForwarder?.status().then(setSt);
  }, []);

  useEffect(() => {
    if (SmsForwarder && st?.enabled && cfg.url && cfg.token) {
      SmsForwarder.configure(cfg.url, cfg.token, cfg.user, true).then(setSt);
    }
  }, [cfg.url, cfg.token, cfg.user, st?.enabled]);

  if (Platform.OS !== "android" || !SmsForwarder) {
    return (
      <Panel>
        <T v="heading">Read bank SMS automatically</T>
        <T v="caption" tone="muted">Available in the installed BuckMe app, not in Expo Go.</T>
      </Panel>
    );
  }

  const fwd = SmsForwarder;

  // Android 13+ asks separately before an app may show notifications.
  const askNotifications = async () => {
    if (Number(Platform.Version) >= 33) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS, {
        title: "Saving alerts",
        message: "BuckMe tells you when it saves money for you, or when a saving needs your OK.",
        buttonPositive: "Allow",
        buttonNegative: "Not now",
      });
    }
    setSt(await fwd.status());
  };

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
      await askNotifications();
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
    <Panel>
      <T v="heading">Read bank SMS automatically</T>
      <T v="caption" tone="muted">
        Only bank payment SMS (an amount with debited, credited, sent or received) go to your laptop. OTPs and messages from phone numbers never leave this phone.
      </T>
      <Chip label={st?.enabled ? "On" : "Off"} tone={st?.enabled ? "ink" : "neutral"} />
      {st?.enabled ? (
        <View style={{ gap: 4 }}>
          <T v="caption" tone="muted">SMS sent so far: {st.forwarded}</T>
          {st.pending > 0 ? <T v="caption" tone="muted">Waiting to send: {st.pending}</T> : null}
          {st.last ? <T v="caption" tone="muted">Last: {st.last}</T> : null}
        </View>
      ) : null}
      <View style={{ gap: space.sm, marginTop: space.xs }}>
        {st?.enabled ? (
          <>
            {st.notifications === false ? (
              <>
                <T v="caption" tone="muted">Alerts are off, so you only see savings when you open the app.</T>
                <Button label="Turn on saving alerts" onPress={askNotifications} />
              </>
            ) : (
              <T v="caption" tone="muted">Alerts on: you get a notification when BuckMe saves, or when a saving needs your OK.</T>
            )}
            {st.pending > 0 ? <Button label={busy ? "Sending..." : "Send waiting SMS now"} kind="secondary" onPress={flush} disabled={busy} /> : null}
            <Button label="Turn off" kind="secondary" onPress={disable} />
          </>
        ) : (
          <Button label={busy ? "Turning on..." : "Turn on"} onPress={enable} disabled={busy} />
        )}
        {err ? (
          <>
            <ErrorText>{err}</ErrorText>
            <Button label="Open app settings" kind="secondary" onPress={() => Linking.openSettings()} />
          </>
        ) : null}
      </View>
    </Panel>
  );
}
