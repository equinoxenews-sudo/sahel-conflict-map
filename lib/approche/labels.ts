// Libellés communs à toutes les fiches. Chaque lot écrit les siens (« Membre de l'OTAN », « Organisation du traité… ») : on les
// ramène ici à UN libellé par clé, à la lecture, sans toucher aux fichiers livrés. Seules les variantes listées sont remplacées :
// un libellé qui dit autre chose (« Premier ministre » là où le président dirige le gouvernement, « Capitale administrative »,
// « Ancien membre de la CEDEAO ») est gardé tel quel.

interface CommonLabel {
  label: string;
  variants: string[];
}

export const COMMON_LABELS: Record<string, CommonLabel> = {
  "politics.head_of_state": { label: "Chef de l’État", variants: ["Président"] },
  "identity.language": { label: "Langue(s) officielle(s)", variants: ["Langue officielle", "Langues officielles"] },
  "geography.area.official": { label: "Superficie", variants: ["Superficie du territoire"] },
  "institutions.un_membership": { label: "Organisation des Nations unies (ONU)", variants: ["Organisation des Nations unies", "Membre des Nations unies"] },
  "institutions.unesco": { label: "UNESCO", variants: ["Membre de l’UNESCO"] },
  "institutions.wto": { label: "Organisation mondiale du commerce (OMC)", variants: ["Organisation mondiale du commerce", "Membre de l’Organisation mondiale du commerce"] },
  "institutions.osce": { label: "OSCE (État participant)", variants: ["État participant de l’OSCE"] },
  "institutions.nato": { label: "OTAN", variants: ["Membre de l’OTAN", "Organisation du traité de l’Atlantique Nord"] },
  "institutions.eu_membership": { label: "Union européenne", variants: ["Membre de l’Union européenne"] },
  "institutions.schengen": { label: "Espace Schengen", variants: ["Membre de l’espace Schengen"] },
  "institutions.euro_area": { label: "Zone euro", variants: ["Membre de la zone euro"] },
  "institutions.oecd": { label: "OCDE", variants: ["Organisation de coopération et de développement économiques", "Membre de l’OCDE"] },
  "institutions.uemoa": { label: "UEMOA", variants: ["Membre de l’UEMOA"] },
  "institutions.eaeu": { label: "Union économique eurasiatique", variants: ["Membre de l’Union économique eurasiatique"] },
  "institutions.aes": { label: "Alliance des États du Sahel (AES)", variants: ["Membre de l’Alliance des États du Sahel", "Membre de la Confédération AES"] },
  "economy.imf_growth_2026": { label: "Croissance réelle 2026 — projection FMI", variants: ["Croissance réelle — prévision FMI", "Croissance réelle — projection FMI"] },
  "economy.imf_growth_2027": { label: "Croissance réelle 2027 — projection FMI", variants: ["Croissance réelle — prévision FMI", "Croissance réelle — projection FMI"] },
  "economy.imf_current_account_2026": { label: "Solde courant 2026 — projection FMI", variants: ["Solde courant — prévision FMI", "Solde courant — projection FMI"] },
  "economy.imf_unemployment_2026": { label: "Taux de chômage 2026 — projection FMI", variants: ["Chômage — prévision FMI", "Taux de chômage — projection FMI"] },
  "economy.imf_inflation_2026": { label: "Inflation moyenne 2026 — projection FMI", variants: ["Inflation moyenne — prévision FMI", "Inflation moyenne des prix à la consommation — projection FMI"] },
  "economy.ec_growth_2026": { label: "Croissance réelle 2026 — prévision Commission européenne", variants: ["Croissance réelle du PIB — prévision CE", "Croissance réelle — prévision Commission européenne"] },
  "economy.ec_inflation_2026": { label: "Inflation IPCH 2026 — prévision Commission européenne", variants: ["Inflation IPCH — prévision CE", "Inflation IPCH — prévision Commission européenne"] },
  "economy.public_debt_gdp": { label: "Dette publique brute — prévision Commission européenne", variants: ["Dette publique brute — prévision CE"] },
};

const typographic = (text: string) => text.replace(/'/g, "’").trim();

/** Le libellé commun de cette clé si `label` en est une variante connue ; sinon le libellé de la fiche, apostrophes uniformisées. */
export function commonLabel<T extends string | null | undefined>(key: string, label: T): T | string {
  if (!label) return label;
  const text = typographic(label);
  const common = COMMON_LABELS[key];
  return common && common.variants.includes(text) ? common.label : text;
}
