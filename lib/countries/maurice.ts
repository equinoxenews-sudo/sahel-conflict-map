import type { CountryProfile } from "@/types/country";

// DEMO / PLACEHOLDER CONTENT — generated in batch (see project notes on
// lib/countries/syria.ts for the discipline this follows): capital,
// government form, currency and language(s) are real; population, area
// and every analytical section are explicitly marked as demonstration
// content, not researched figures.
export const MAURICE: CountryProfile = {
  id: "maurice",
  slug: "maurice",
  zoneSlug: "afrique",
  name: "Maurice",
  iso3: "MUS",
  iso2: "MU",
  capital: "Port-Louis",
  population: "Donnée de démonstration — à compléter",
  area: "Donnée de démonstration — à compléter",
  languages: ["Anglais","Français","Créole mauricien"],
  currency: "Roupie mauricienne",
  government: "République parlementaire",

  overview: {
    summary: "Maurice est un État insulaire du sud-ouest de l'océan Indien, indépendant depuis 1968. Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    neighbors: ["Madagascar","Seychelles"],
    context: ["Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée."],
  },

  politics: {
    system: "République parlementaire",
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
    languages: ["Anglais","Français","Créole mauricien"],
  },

  environment: {
    overview: "Donnée de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    risks: ["Donnée de démonstration"],
  },

  keyActors: [{ name: "Gouvernement de Maurice", type: "Government", country: "Maurice", role: "Exécutif" }],
  relatedEvents: [],
  sources: [
    { id: "maurice-demo-1", title: "Exemple de source institutionnelle (placeholder)", type: "institutional", accessedAt: "2026-12-16", reliability: 3, notes: "Source fictive — à remplacer." },
  ],
  updatedAt: "2026-12-16",
};
