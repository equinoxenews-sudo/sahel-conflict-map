"use client";

import { useCallback, useEffect, useState } from "react";
import { readSupervisionCovers, writeSupervisionCover } from "@/lib/accountPrefsClient";
import { isCoverImage } from "@/lib/investigation/cover";

// Photos des Supervisions du compte, gardées dans les préférences du compte (aucune table à ajouter) : elles suivent le compte sur tous les
// appareils et apparaissent à l'identique dans la liste de la Supervision et dans le menu de « Mon espace ».
export function useSupervisionCovers() {
  const [covers, setCovers] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void readSupervisionCovers().then((remote) => {
      if (!cancelled && remote) setCovers(Object.fromEntries(Object.entries(remote).filter(([, image]) => isCoverImage(image))));
    });
    return () => {
      cancelled = true;
    };
  }, []);
  /** false si l'enregistrement a échoué : la photo n'est alors pas affichée comme enregistrée. */
  const setCover = useCallback(async (id: string, image: string | null) => {
    if (!(await writeSupervisionCover(id, image))) return false;
    setCovers((current) => {
      const next = { ...current };
      if (image) next[id] = image;
      else delete next[id];
      return next;
    });
    return true;
  }, []);
  return { covers, setCover };
}
