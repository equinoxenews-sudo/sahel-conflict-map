"use client";

import { useEffect, useState } from "react";
import type { Usage } from "@/lib/supervision/workspace/usage";
import styles from "./Workspace.module.css";

// Barre d'utilisation IA du mois. Se relit toutes les minutes et au retour sur l'onglet.

// En pourcentage du quota du mois : plus parlant qu'un montant.
const share = (usd: number, cap: number) => {
  const percent = cap > 0 ? (usd / cap) * 100 : usd > 0 ? 100 : 0;
  return percent > 0 && percent < 1 ? "< 1 %" : `${Math.min(100, Math.round(percent))} %`;
};

export default function UsageBar() {
  const [state, setState] = useState<{ usage: Usage; available: boolean } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const read = async () => {
      try {
        const response = await fetch("/api/supervision/usage", { cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json();
        if (!cancelled) setState(body);
      } catch {
        // Réseau interrompu : la dernière valeur lue reste affichée.
      }
    };
    void read();
    const timer = window.setInterval(() => void read(), 60_000);
    window.addEventListener("focus", read);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", read);
    };
  }, []);

  if (!state) return null;
  const { usage, available } = state;
  if (!available) return <p className={styles.note}>IA non activée sur cette installation.</p>;
  const level = usage.percent >= 90 ? "high" : usage.percent >= 70 ? "mid" : undefined;
  return (
    <details className={styles.usage}>
      <summary>
        <span className={styles.usageHead}>
          <b>IA ce mois-ci</b>
          <span>{share(usage.spentUsd, usage.capUsd)} utilisé</span>
        </span>
        <span className={styles.usageTrack} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.percent} aria-label="Utilisation IA du mois">
          <i data-level={level} style={{ width: `${Math.max(usage.percent, usage.spentUsd > 0 ? 2 : 0)}%` }} />
        </span>
      </summary>
      <ul>
        {usage.items.map((item) => (
          <li key={item.label}><span>{item.label} ({item.calls})</span><span>{share(item.usd, usage.capUsd)}</span></li>
        ))}
        {usage.items.length === 0 ? <li>Rien d&apos;utilisé ce mois-ci.</li> : null}
      </ul>
      <p className={styles.note}>Toutes tes veilles. À 100 %, l&apos;IA s&apos;arrête ; la collecte continue. Remise à zéro le 1ᵉʳ du mois.</p>
    </details>
  );
}
