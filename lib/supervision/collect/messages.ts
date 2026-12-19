// Textes affichés après une collecte ou une activation. Ils décrivent ce qui s'est réellement passé : une collecte sans résultat
// n'est ni une réussite « remplie » ni forcément une panne (un flux en erreur et un flux vide donnent le même résultat aujourd'hui).

export interface CollectOutcome {
  status?: string;
  stats?: { queries?: number; failedQueries?: number; failedSources?: number; sources?: number; newMatches?: number } | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Message après un clic sur « Actualiser la collecte ». */
export function collectMessage(outcome: CollectOutcome): string {
  const stats = outcome.stats ?? {};
  const added = stats.newMatches ?? 0;
  const failedQueries = stats.failedQueries ?? 0;
  const queries = stats.queries ?? 0;
  const failedSources = stats.failedSources ?? 0;
  if (outcome.status === "failed") {
    return "Aucune recherche n'a rendu de résultat : panne de la source ou rien de publié sur ce périmètre. Rien n'a été ajouté ; réessaie dans quelques minutes.";
  }
  const parts: string[] = [];
  if (outcome.status === "partial" && queries > 0) parts.push(`${failedQueries} recherche${failedQueries > 1 ? "s" : ""} sur ${queries} sans résultat (panne ou rien de nouveau)`);
  if (failedSources > 0) parts.push(plural(failedSources, "source ajoutée sans résultat", "sources ajoutées sans résultat"));
  const head = added > 0 ? `${plural(added, "nouvelle publication ajoutée", "nouvelles publications ajoutées")}.` : "Aucune nouvelle publication.";
  const prefix = outcome.status === "partial" ? "Collecte partielle" : "Collecte terminée";
  return parts.length > 0 ? `${prefix} : ${head} Attention : ${parts.join(" ; ")}.` : `${prefix} : ${head}`;
}

/** Message après l'activation d'une Supervision (la première collecte a eu lieu et n'a pas échoué). */
export function activationMessage(collection: CollectOutcome["stats"] | undefined): string {
  const added = collection?.newMatches ?? 0;
  if (added > 0) return `Supervision activée : la première collecte a ajouté ${plural(added, "publication", "publications")} au tableau.`;
  return "Supervision activée. La première collecte n'a ajouté aucune publication : le tableau est vide pour l'instant, ce qui n'est pas forcément une panne. Les prochains passages le rempliront.";
}
