import * as SecureStore from "expo-secure-store";
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { Config } from "./api";

const KEY = "saveguard.config";
const EMPTY: Config = { url: "", token: "", user: "demo" };

type Ctx = { cfg: Config; ready: boolean; save: (c: Config) => Promise<void>; clear: () => Promise<void> };

const ConfigContext = createContext<Ctx>({ cfg: EMPTY, ready: false, save: async () => {}, clear: async () => {} });

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [cfg, setCfg] = useState<Config>(EMPTY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((raw) => {
        if (raw) setCfg({ ...EMPTY, ...JSON.parse(raw) });
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const save = useCallback(async (c: Config) => {
    const clean = { url: c.url.trim(), token: c.token.trim(), user: c.user.trim() || "demo" };
    await SecureStore.setItemAsync(KEY, JSON.stringify(clean));
    setCfg(clean);
  }, []);

  const clear = useCallback(async () => {
    await SecureStore.deleteItemAsync(KEY);
    setCfg(EMPTY);
  }, []);

  return <ConfigContext.Provider value={{ cfg, ready, save, clear }}>{children}</ConfigContext.Provider>;
}

export const useConfig = () => useContext(ConfigContext);
