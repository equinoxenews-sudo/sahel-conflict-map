import { isIntegratedProfile } from "@/lib/countryOverlays";
import type { CountryProfile } from "@/types/country";
import { demoEnabled } from "./demo";
import { getApprocheData } from "./repository";

// Serveur seulement. Une fiche « de démonstration » est une fiche de l'ancien modèle (lib/countries/<pays>.ts) que ni le
// nouveau modèle sourcé (data/approche/) ni un lot daté et contrôlé (data/country-profiles/) n'a remplacée : son texte est un
// remplissage. Elle n'est jamais présentée comme une fiche réelle, sauf dans l'environnement de démonstration (Preview).
export function isPlaceholderCountry(country: CountryProfile): boolean {
  if (demoEnabled()) return false;
  if (getApprocheData(country.iso3)) return false;
  return !isIntegratedProfile(country);
}
