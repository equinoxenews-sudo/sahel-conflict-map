import type { CountryProfile } from "@/types/country";

// DEMO / PLACEHOLDER CONTENT — generated in batch (see project notes on
// lib/countries/syria.ts for the discipline this follows): capital,
// government form, currency and language(s) are real; population, area
// and every analytical section are explicitly marked as demonstration
// content, not researched figures. La fiche documentée est celle du moteur
// « Approche » (data/approche/LKA.json) ; ce fichier fournit la carte, le
// drapeau et le titre de la page.
export const SRI_LANKA: CountryProfile = {
  id: "sri-lanka",
  slug: "sri-lanka",
  zoneSlug: "indopacifique",
  name: "Sri Lanka",
  officialName: "République démocratique socialiste de Sri Lanka",
  iso3: "LKA",
  iso2: "LK",
  capital: "Sri Jayewardenepura Kotte",
  population: "Donnée de démonstration — à compléter",
  area: "Donnée de démonstration — à compléter",
  languages: ["Cinghalais", "Tamoul"],
  currency: "Roupie sri-lankaise",
  government: "République présidentielle",

  overview: {
    summary: "Sri Lanka est une île de l'océan Indien, au sud-est de la péninsule indienne, dont elle est séparée par le détroit de Palk. Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    neighbors: ["Inde", "Maldives"],
    context: ["Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée."],
  },

  politics: {
    system: "République présidentielle",
    actors: [{ name: "Gouvernement", type: "Government", role: "Exécutif" }],
    foreignRelations: ["Inde", "Chine"],
  },

  security: {
    overview: "Donnée de démonstration — à remplacer par une évaluation vérifiée et datée.",
    hotspots: [],
  },

  economy: {
    gdp: "Donnée de démonstration — à compléter",
    mainSectors: ["Donnée de démonstration"],
    resources: ["Donnée de démonstration"],
  },

  infrastructures: [],

  society: {
    overview: "Donnée de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    languages: ["Cinghalais", "Tamoul"],
  },

  environment: {
    overview: "Donnée de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    risks: ["Donnée de démonstration"],
  },

  keyActors: [{ name: "Gouvernement du Sri Lanka", type: "Government", country: "Sri Lanka", role: "Exécutif" }],
  relatedEvents: [],
  sources: [
    { id: "sri-lanka-demo-1", title: "Exemple de source institutionnelle (placeholder)", type: "institutional", accessedAt: "2026-12-22", reliability: 3, notes: "Source fictive — à remplacer." },
  ],
  updatedAt: "2026-12-22",
};
