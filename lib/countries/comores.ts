import type { CountryProfile } from "@/types/country";

// DEMO / PLACEHOLDER CONTENT — generated in batch (see project notes on
// lib/countries/syria.ts for the discipline this follows): capital,
// government form, currency and language(s) are real; population, area
// and every analytical section are explicitly marked as demonstration
// content, not researched figures.
export const COMORES: CountryProfile = {
  id: "comores",
  slug: "comores",
  zoneSlug: "afrique",
  name: "Comores",
  iso3: "COM",
  iso2: "KM",
  capital: "Moroni",
  population: "Donnée de démonstration — à compléter",
  area: "Donnée de démonstration — à compléter",
  languages: ["Comorien","Arabe","Français"],
  currency: "Franc comorien",
  government: "République présidentielle",

  overview: {
    summary: "Les Comores sont un archipel du canal du Mozambique, indépendant depuis 1975. Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    neighbors: ["Madagascar","Mozambique","Tanzanie"],
    context: ["Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée."],
  },

  politics: {
    system: "République présidentielle",
    actors: [{ name: "Gouvernement", type: "Government", role: "Exécutif" }],
    foreignRelations: ["France","Tanzanie"],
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
    languages: ["Comorien","Arabe","Français"],
  },

  environment: {
    overview: "Donnée de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    risks: ["Donnée de démonstration"],
  },

  keyActors: [{ name: "Gouvernement des Comores", type: "Government", country: "Comores", role: "Exécutif" }],
  relatedEvents: [],
  sources: [
    { id: "comores-demo-1", title: "Exemple de source institutionnelle (placeholder)", type: "institutional", accessedAt: "2026-12-16", reliability: 3, notes: "Source fictive — à remplacer." },
  ],
  updatedAt: "2026-12-16",
};
