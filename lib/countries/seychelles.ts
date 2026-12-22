import type { CountryProfile } from "@/types/country";

// DEMO / PLACEHOLDER CONTENT — generated in batch (see project notes on
// lib/countries/syria.ts for the discipline this follows): capital,
// government form, currency and language(s) are real; population, area
// and every analytical section are explicitly marked as demonstration
// content, not researched figures.
export const SEYCHELLES: CountryProfile = {
  id: "seychelles",
  slug: "seychelles",
  zoneSlug: "afrique",
  name: "Seychelles",
  iso3: "SYC",
  iso2: "SC",
  capital: "Victoria",
  population: "Donnée de démonstration — à compléter",
  area: "Donnée de démonstration — à compléter",
  languages: ["Créole seychellois","Anglais","Français"],
  currency: "Roupie seychelloise",
  government: "République présidentielle",

  overview: {
    summary: "Les Seychelles sont un archipel de l'océan Indien occidental, indépendant depuis 1976. Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    neighbors: ["Comores","Maurice","Madagascar"],
    context: ["Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée."],
  },

  politics: {
    system: "République présidentielle",
    actors: [{ name: "Gouvernement", type: "Government", role: "Exécutif" }],
    foreignRelations: ["Inde","France"],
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
    languages: ["Créole seychellois","Anglais","Français"],
  },

  environment: {
    overview: "Donnée de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    risks: ["Donnée de démonstration"],
  },

  keyActors: [{ name: "Gouvernement des Seychelles", type: "Government", country: "Seychelles", role: "Exécutif" }],
  relatedEvents: [],
  sources: [
    { id: "seychelles-demo-1", title: "Exemple de source institutionnelle (placeholder)", type: "institutional", accessedAt: "2026-12-16", reliability: 3, notes: "Source fictive — à remplacer." },
  ],
  updatedAt: "2026-12-16",
};
