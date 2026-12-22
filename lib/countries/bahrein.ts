import type { CountryProfile } from "@/types/country";

// DEMO / PLACEHOLDER CONTENT — generated in batch (see project notes on
// lib/countries/syria.ts for the discipline this follows): capital,
// government form, currency and language(s) are real; population, area
// and every analytical section are explicitly marked as demonstration
// content, not researched figures. La fiche documentée est celle du moteur
// « Approche » (data/approche/BHR.json) ; ce fichier fournit la carte, le
// drapeau et le titre de la page.
export const BAHREIN: CountryProfile = {
  id: "bahrein",
  slug: "bahrein",
  zoneSlug: "moyen-orient",
  name: "Bahreïn",
  officialName: "Royaume de Bahreïn",
  iso3: "BHR",
  iso2: "BH",
  capital: "Manama",
  population: "Donnée de démonstration — à compléter",
  area: "Donnée de démonstration — à compléter",
  languages: ["Arabe"],
  currency: "Dinar bahreïnien",
  government: "Monarchie constitutionnelle",

  overview: {
    summary: "Bahreïn est un archipel du golfe Persique, relié à l'Arabie saoudite par une chaussée. Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    neighbors: ["Arabie saoudite", "Qatar"],
    context: ["Contenu de démonstration — à remplacer par une analyse vérifiée et sourcée."],
  },

  politics: {
    system: "Monarchie constitutionnelle",
    actors: [{ name: "Gouvernement", type: "Government", role: "Exécutif" }],
    foreignRelations: ["Arabie saoudite", "États-Unis"],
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
    languages: ["Arabe"],
  },

  environment: {
    overview: "Donnée de démonstration — à remplacer par une analyse vérifiée et sourcée.",
    risks: ["Donnée de démonstration"],
  },

  keyActors: [{ name: "Gouvernement de Bahreïn", type: "Government", country: "Bahreïn", role: "Exécutif" }],
  relatedEvents: [],
  sources: [
    { id: "bahrein-demo-1", title: "Exemple de source institutionnelle (placeholder)", type: "institutional", accessedAt: "2026-12-22", reliability: 3, notes: "Source fictive — à remplacer." },
  ],
  updatedAt: "2026-12-22",
};
