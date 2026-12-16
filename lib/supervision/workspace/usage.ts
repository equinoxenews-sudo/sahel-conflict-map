// Utilisation IA du mois (Supervision) : addition des lignes du registre de budget. Pur, testé.

export interface LedgerRow {
  job: string;
  status: "reserved" | "settled" | "released";
  reserved_usd: number | string;
  actual_usd: number | string | null;
}

export interface Usage {
  spentUsd: number;
  capUsd: number;
  /** 0 à 100. */
  percent: number;
  items: { label: string; usd: number; calls: number }[];
}

const JOB_LABELS: Record<string, string> = { "supervision-triage": "Tri des titres", "supervision-synthesis": "Synthèses rédigées", "supervision-translation": "Traductions" };

/** Dépense réelle des appels réglés, montant réservé des appels en cours ; un appel annulé ne compte pas. */
export function summarizeUsage(rows: readonly LedgerRow[], capUsd: number): Usage {
  const items = new Map<string, { usd: number; calls: number }>();
  let spentUsd = 0;
  for (const row of rows) {
    if (row.status === "released") continue;
    const usd = Number(row.status === "settled" ? (row.actual_usd ?? row.reserved_usd) : row.reserved_usd) || 0;
    spentUsd += usd;
    const label = JOB_LABELS[row.job] ?? "Autres";
    const item = items.get(label) ?? { usd: 0, calls: 0 };
    items.set(label, { usd: item.usd + usd, calls: item.calls + 1 });
  }
  const percent = capUsd > 0 ? Math.min(100, Math.round((spentUsd / capUsd) * 100)) : 100;
  return { spentUsd, capUsd, percent, items: [...items].map(([label, item]) => ({ label, ...item })).sort((a, b) => b.usd - a.usd) };
}
