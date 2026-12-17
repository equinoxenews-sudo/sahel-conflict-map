"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import DragScroll from "@/components/espace/DragScroll";
import SupervisionTile from "@/components/supervision/SupervisionTile";
import { useSupervisionCovers } from "@/components/supervision/useCovers";
import { useSupervisionSummaries } from "@/components/supervision/useSummaries";
import { ESPACE_ROOT } from "@/lib/espace";
import styles from "@/app/mon-espace/page.module.css";

// Menu de « Mon espace » : les Supervisions du compte (actives d'abord), en vignettes comme les notes. Lecture seule, sans IA.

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
  const summaries = useSupervisionSummaries();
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
    <DragScroll>
      {items.map((item) => (
        <SupervisionTile key={item.id} id={item.id} name={item.name} state={item.state} cover={covers[item.id]} summary={summaries[item.id]} />
      ))}
    </DragScroll>
  );
}
