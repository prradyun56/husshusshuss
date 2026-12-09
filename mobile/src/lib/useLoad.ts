import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useConfig } from "./config";
import { Config } from "./api";

export function useLoad<T>(fetcher: (cfg: Config) => Promise<T>) {
  const { cfg, ready } = useConfig();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      setData(await fetcher(cfg));
      setError("");
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }, [cfg, ready, fetcher]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  return { data, error, loading, reload, cfg };
}
