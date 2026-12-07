import type { DefenseModule } from "./modules";

// Règles d'affichage sans rendu (testées sur toutes les fiches publiées).

/** Défense (militaire) et sécurité intérieure sont deux choses : l'une peut être documentée sans l'autre. */
export function defenseSections(defense: DefenseModule): { military: boolean; internal: boolean } {
  const lists = [defense.kpis, defense.organization, defense.operations, defense.equipment, defense.missions, defense.framework, defense.industry, defense.partnerships, defense.strengths];
  return {
    military: lists.some((list) => list.length > 0) || Boolean(defense.map),
    internal: Boolean(defense.threatPosture) || defense.internalSecurity.length > 0,
  };
}

/**
 * Intitulés des dirigeants, d'après les fonctions réelles du pays. La ligne du chef du gouvernement n'existe que si la fiche en
 * documente un (tous les pays n'ont pas de Premier ministre) et reprend son intitulé ; elle ne se confond jamais avec le chef de l'État.
 */
export function leaderRows(
  headOfState: { label: string } | null,
  government: { label: string } | null,
  governmentPending: boolean,
): { stateLabel: string; governmentLabel: string | null } {
  const stateLabel = headOfState && /^Chef/.test(headOfState.label) ? headOfState.label : "Chef de l'État";
  const governmentLabel = government || governmentPending ? government?.label || "Chef du gouvernement" : null;
  return { stateLabel, governmentLabel };
}
