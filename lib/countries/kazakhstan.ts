import type { CountryProfile } from "@/types/country";

// DEMO / PLACEHOLDER CONTENT — generated in batch (see project notes on
// lib/countries/syria.ts for the discipline this follows): capital,
// government form, currency and language(s) are real; population, area
// and every analytical section are explicitly marked as demonstration
// content, not researched figures. La fiche documentée est celle du moteur
// « Approche » (data/approche/KAZ.json) ; ce fichier fournit la carte, le
// drapeau et le titre de la page.
export const KAZAKHSTAN: CountryProfile = {
  id: "kazakhstan",
  slug: "kazakhstan",
  zoneSlug: "indopacifique",
  name: "Kazakhstan",
  officialName: "République du Kazakhstan",
  iso3: "KAZ",
  iso2: "KZ",
  capital: "Astana",
  population: "Donnée de démonstration — à compléter",
  area: "Donnée de démonstration — à compléter",
  languages: ["Kazakh", "Russe"],
  currency: "Tenge",
  government: "République présidentielle",

  overview: {
    summary: "Le Kazakhstan est le plus vaste pays d'Asie centrale, entre la Russie et la Chine. Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    neighbors: ["Russie", "Chine", "Kirghizistan", "Ouzbékistan", "Turkménistan"],
    context: ["Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée."],
  },

  politics: {
    system: "République présidentielle",
    actors: [{ name: "Gouvernement", type: "Government", role: "Exécutif" }],
    foreignRelations: ["Russie", "Chine"],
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
    languages: ["Kazakh", "Russe"],
  },

  environment: {
    overview: "Donnée de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    risks: ["Donnée de démonstration"],
  },

  keyActors: [{ name: "Gouvernement du Kazakhstan", type: "Government", country: "Kazakhstan", role: "Exécutif" }],
  relatedEvents: [],
  sources: [
    { id: "kazakhstan-demo-1", title: "Exemple de source institutionnelle (placeholder)", type: "institutional", accessedAt: "2026-12-22", reliability: 3, notes: "Source fictive — à remplacer." },
  ],
  updatedAt: "2026-12-22",
};
