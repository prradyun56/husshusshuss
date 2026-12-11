import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { Config } from "./api";

const KEY = "buckme.config";

// SecureStore has no web build; the browser preview keeps the config in localStorage instead.
const store =
  Platform.OS === "web"
    ? {
        getItemAsync: async (k: string) => globalThis.localStorage?.getItem(k) ?? null,
        setItemAsync: async (k: string, v: string) => globalThis.localStorage?.setItem(k, v),
        deleteItemAsync: async (k: string) => globalThis.localStorage?.removeItem(k),
      }
    : SecureStore;
const EMPTY: Config = { url: "", token: "", user: "demo" };

type Ctx = { cfg: Config; ready: boolean; save: (c: Config) => Promise<void>; clear: () => Promise<void> };

const ConfigContext = createContext<Ctx>({ cfg: EMPTY, ready: false, save: async () => {}, clear: async () => {} });

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [cfg, setCfg] = useState<Config>(EMPTY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    store.getItemAsync(KEY)
      .then((raw) => {
        if (raw) setCfg({ ...EMPTY, ...JSON.parse(raw) });
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const save = useCallback(async (c: Config) => {
    const clean = { url: c.url.trim(), token: c.token.trim(), user: c.user.trim() || "demo" };
    await store.setItemAsync(KEY, JSON.stringify(clean));
    setCfg(clean);
  }, []);

  const clear = useCallback(async () => {
    await store.deleteItemAsync(KEY);
    setCfg(EMPTY);
  }, []);

  return <ConfigContext.Provider value={{ cfg, ready, save, clear }}>{children}</ConfigContext.Provider>;
}

export const useConfig = () => useContext(ConfigContext);
