import type { CountryProfile } from "@/types/country";

// DEMO / PLACEHOLDER CONTENT — generated in batch (see project notes on
// lib/countries/syria.ts for the discipline this follows): capital,
// government form, currency and language(s) are real; population, area
// and every analytical section are explicitly marked as demonstration
// content, not researched figures. La fiche documentée est celle du moteur
// « Approche » (data/approche/MDV.json) ; ce fichier fournit la carte, le
// drapeau et le titre de la page.
export const MALDIVES: CountryProfile = {
  id: "maldives",
  slug: "maldives",
  zoneSlug: "indopacifique",
  name: "Maldives",
  officialName: "République des Maldives",
  iso3: "MDV",
  iso2: "MV",
  capital: "Malé",
  population: "Donnée de démonstration — à compléter",
  area: "Donnée de démonstration — à compléter",
  languages: ["Divehi"],
  currency: "Rufiyaa",
  government: "République présidentielle",

  overview: {
    summary: "Les Maldives sont un archipel de l'océan Indien formé d'environ 1 200 îles coralliennes groupées en atolls, au sud-ouest de l'Inde et du Sri Lanka. Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    neighbors: ["Inde", "Sri Lanka"],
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
    languages: ["Divehi"],
  },

  environment: {
    overview: "Donnée de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    risks: ["Donnée de démonstration"],
  },

  keyActors: [{ name: "Gouvernement des Maldives", type: "Government", country: "Maldives", role: "Exécutif" }],
  relatedEvents: [],
  sources: [
    { id: "maldives-demo-1", title: "Exemple de source institutionnelle (placeholder)", type: "institutional", accessedAt: "2026-12-22", reliability: 3, notes: "Source fictive — à remplacer." },
  ],
  updatedAt: "2026-12-22",
};
