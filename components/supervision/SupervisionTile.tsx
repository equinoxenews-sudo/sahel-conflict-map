"use client";

import Link from "next/link";
import { tileLines } from "@/lib/supervision/summaryFormat";
import type { SupervisionSummary } from "@/lib/supervision/summary";
import styles from "./SupervisionTile.module.css";

const STATE_LABELS: Record<string, string> = { draft: "Brouillon", initializing: "Initialisation", paused: "En pause", error: "Erreur", read_only_grace: "Lecture seule", pending_deletion: "Suppression en cours" };

interface Props {
  id: string;
  name: string;
  state: string;
  /** Photo choisie par l'utilisateur ; à défaut, le drapeau du pays principal. */
  cover?: string;
  summary?: SupervisionSummary;
}

// Vignette d'une veille, identique dans la liste de la Supervision et dans le menu de « Mon espace » (mêmes données, même rendu).
export default function SupervisionTile({ id, name, state, cover, summary }: Props) {
  const image = cover ?? (summary?.iso2 ? `/flags/${summary.iso2.toLowerCase()}.svg` : null);
  const lines = tileLines(state, summary);
  return (
    <Link href={`/mon-espace/supervision/${id}`} className={styles.tile} draggable={false}>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- photo « data: » du compte ou drapeau local
        <img src={image} alt="" className={styles.thumb} draggable={false} />
      ) : null}
      <span className={styles.name}>{name}</span>
      {STATE_LABELS[state] ? <span className={styles.state} data-state={state}>{STATE_LABELS[state]}</span> : null}
      {lines.toProcess ? (lines.important ? <span className={styles.todo}>{lines.toProcess}</span> : <span className={styles.none}>{lines.toProcess}</span>) : null}
      {lines.important ? (
        <span className={styles.levels}>
          <span className={styles.important}>{lines.important}</span>, <span className={styles.critical}>{lines.critical}</span>
        </span>
      ) : null}
      {lines.updated ? <span className={styles.date}>{lines.updated}</span> : null}
    </Link>
  );
}
