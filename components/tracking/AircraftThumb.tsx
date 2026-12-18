"use client";

import { useEffect, useRef, useState } from "react";
import { countryName } from "@/lib/tracking/country";
import { loadPhoto, type AircraftPhoto } from "@/lib/tracking/photo";
import styles from "./Tracking.module.css";

// Vignette d'un avion dans les listes : photo Planespotters (chargée seulement quand la ligne devient visible, avec le nom du
// photographe et le lien vers la photo, comme l'exigent leurs conditions) ; sans photo, le drapeau du pays d'immatriculation.
export default function AircraftThumb({ hex, iso2 }: { hex: string; iso2: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [photo, setPhoto] = useState<AircraftPhoto | null | undefined>(undefined);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void loadPhoto(hex).then((result) => {
          if (!cancelled) setPhoto(result);
        });
      },
      { rootMargin: "120px" },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [hex]);

  return (
    <div className={styles.thumb} ref={box}>
      {photo ? (
        <>
          <a href={photo.link} target="_blank" title="Voir la photo sur Planespotters.net">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.src} alt="" loading="lazy" />
          </a>
          <span className={styles.credit}>Photo © {photo.photographer}</span>
        </>
      ) : (
        <div className={styles.noPhoto} title={photo === undefined ? "Chargement de la photo…" : "Pas de photo disponible"}>
          {iso2 ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/flags/${iso2}.svg`} alt={`Drapeau ${countryName(iso2)}`} />
          ) : (
            <span>?</span>
          )}
        </div>
      )}
    </div>
  );
}
