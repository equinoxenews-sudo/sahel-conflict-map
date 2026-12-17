"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSupervisionCovers } from "@/components/supervision/useCovers";
import { ESPACE_ROOT } from "@/lib/espace";
import styles from "@/app/mon-espace/page.module.css";

// Menu de « Mon espace » : les Supervisions du compte (actives d'abord). Lecture seule, sans IA.

const LABELS: Record<string, string> = { draft: "Brouillon", initializing: "Initialisation", active: "Active", paused: "En pause", error: "Erreur", read_only_grace: "Lecture seule", pending_deletion: "Suppression en cours" };
const ORDER = ["active", "initializing", "paused", "error", "draft", "read_only_grace", "pending_deletion"];
const rank = (state: string) => (ORDER.indexOf(state) + 1 || ORDER.length + 1);

interface Item {
  id: string;
  name: string;
  state: string;
}

export default function SupervisionTiles() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { covers } = useSupervisionCovers();
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/supervision", { cache: "no-store" });
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) return setFailed(true);
        setItems((body.supervisions as Item[]).filter((item) => item.state !== "deleted").sort((a, b) => rank(a.state) - rank(b.state)));
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!items || items.length === 0) {
    return (
      <div className={styles.emptyTile}>
        <span className={styles.emptyTitle}>{failed ? "Supervision indisponible pour le moment" : items ? "Aucune Supervision" : "Chargement…"}</span>
        <Link href={`${ESPACE_ROOT}/supervision`} className={styles.emptyLink}>
          Ouvrir la Supervision →
        </Link>
      </div>
    );
  }
  return (
    <ul className={styles.watchList}>
      {items.slice(0, 4).map((item) => (
        <li key={item.id}>
          <Link href={`${ESPACE_ROOT}/supervision/${item.id}`} className={styles.watch} data-state={item.state}>
            {covers[item.id] ? (
              // eslint-disable-next-line @next/next/no-img-element -- petite image « data: » du compte
              <img src={covers[item.id]} alt="" className={styles.watchThumb} draggable={false} />
            ) : null}
            <strong className={styles.watchName}>{item.name}</strong>
            <span>{LABELS[item.state] ?? item.state}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
