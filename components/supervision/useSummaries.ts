"use client";

import { useEffect, useState } from "react";
import type { SupervisionSummary } from "@/lib/supervision/summary";

/** Résumés des veilles du compte (alertes à traiter, dernière actualisation). Chargés à part : la liste s'affiche sans les attendre. */
export function useSupervisionSummaries(): Record<string, SupervisionSummary> {
  const [summaries, setSummaries] = useState<Record<string, SupervisionSummary>>({});
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/supervision/summaries", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { summaries?: Record<string, SupervisionSummary> };
        if (!cancelled && body.summaries) setSummaries(body.summaries);
      } catch {
        // Sans résumé, la vignette reste affichée avec son nom et son état.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return summaries;
}
