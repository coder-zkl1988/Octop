import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  expertMarketApi,
  type MarketExpert,
} from "../api/modules/expertMarket";
import { mergeTemplates } from "../utils/expertCatalog";

export function useExpertCatalog(enabled: boolean) {
  const [local, setLocal] = useState<MarketExpert[]>([]);
  const [portal, setPortal] = useState<MarketExpert[]>([]);
  const [loading, setLoading] = useState(true);
  const [localError, setLocalError] = useState(false);
  const [portalError, setPortalError] = useState<unknown>(null);
  const version = useRef<symbol | null>(null);
  const reload = useCallback(async () => {
    const current = Symbol();
    version.current = current;
    setLoading(true);
    await Promise.all([
      expertMarketApi.bundled().then(
        (rows) => {
          if (version.current !== current) return;
          setLocal(rows);
          setLocalError(false);
        },
        () => {
          if (version.current === current) setLocalError(true);
        },
      ),
      expertMarketApi.list("").then(
        (result) => {
          if (version.current !== current) return;
          setPortal(result.items.map((item) => ({ ...item, bundled: false })));
          setPortalError(null);
        },
        (error: unknown) => {
          if (version.current === current) setPortalError(error);
        },
      ),
    ]);
    if (version.current === current) setLoading(false);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    void reload();
    return () => {
      version.current = null;
    };
  }, [enabled, reload]);
  const items = useMemo(() => mergeTemplates(local, portal), [local, portal]);
  return { items, loading, localError, portalError, reload };
}

export type ExpertCatalogState = ReturnType<typeof useExpertCatalog>;
