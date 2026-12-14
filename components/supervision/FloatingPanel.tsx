"use client";

import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Rect } from "@/lib/supervision/workspace/workspace";
import styles from "./Workspace.module.css";

// Panneau posé sur la carte : on le déplace par son titre, on le redimensionne par le coin. La place n'est enregistrée qu'au relâcher.

export interface FloatingPanelProps {
  title: string;
  kind: string;
  /** null : affichage empilé (téléphone), sans déplacement. */
  rect: Rect | null;
  collapsed: boolean;
  /** Hauteur ajustée au contenu (tant que le panneau n'a pas été redimensionné). */
  auto?: boolean;
  onMove: (rect: Rect) => void;
  onRaise: () => void;
  onToggle: () => void;
  onExpand?: () => void;
  onHide?: () => void;
  children: ReactNode;
}

export default function FloatingPanel({ title, kind, rect, collapsed, auto = false, onMove, onRaise, onToggle, onExpand, onHide, children }: FloatingPanelProps) {
  const [live, setLive] = useState<Rect | null>(null);
  const shown = live ?? rect;

  const ref = useRef<HTMLElement>(null);

  function drag(event: ReactPointerEvent<HTMLElement>, resize: boolean) {
    if (!rect || event.button !== 0 || (!resize && (event.target as HTMLElement).closest("button"))) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY };
    // En hauteur ajustée, on part de la hauteur réellement affichée.
    const origin = auto && ref.current ? { ...rect, h: ref.current.offsetHeight } : rect;
    let next = origin;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      next = resize ? { ...origin, w: origin.w + dx, h: origin.h + dy } : { ...origin, x: origin.x + dx, y: origin.y + dy };
      setLive(next);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      setLive(null);
      if (next !== origin) onMove(next);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  const style: CSSProperties | undefined = shown ? { left: shown.x, top: shown.y, width: shown.w, height: collapsed || (auto && !live) ? "auto" : shown.h, ...(auto && !live && !collapsed ? { maxHeight: shown.h } : {}) } : undefined;
  return (
    <section ref={ref} data-kind={kind} className={`${styles.panel} ${rect ? styles.floating : ""}`} style={style} aria-label={title} onPointerDownCapture={rect ? onRaise : undefined}>
      <header className={styles.panelHead} onPointerDown={(event) => drag(event, false)}>
        <strong>{title}</strong>
        <span className={styles.panelActions}>
          <button type="button" onClick={onToggle} aria-expanded={!collapsed} aria-label={`${collapsed ? "Déplier" : "Réduire"} ${title}`} title={collapsed ? "Déplier" : "Réduire"}>{collapsed ? "▢" : "–"}</button>
          {onExpand ? <button type="button" onClick={onExpand} aria-label={`Agrandir ${title}`} title="Agrandir">⤢</button> : null}
          {onHide ? <button type="button" onClick={onHide} aria-label={`Masquer ${title}`} title="Masquer">✕</button> : null}
        </span>
      </header>
      {collapsed ? null : <div className={styles.panelBody}>{children}</div>}
      {rect && !collapsed ? <div className={styles.grip} onPointerDown={(event) => drag(event, true)} aria-hidden="true" /> : null}
    </section>
  );
}
