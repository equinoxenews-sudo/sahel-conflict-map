// Passage « du soir (18 h) » de la collecte programmée des Supervisions : même traitement que le passage du matin
// (app/api/cron/supervision-collect), sous un autre chemin parce que Vercel exige un chemin propre à chaque horaire.
export { GET } from "../supervision-collect/route";
export const maxDuration = 60;
