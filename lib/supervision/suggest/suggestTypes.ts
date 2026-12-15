// Types et bornes de la création assistée, partagés entre le serveur et le navigateur (aucun module serveur ici).

export const BRIEF_MIN = 10;
export const BRIEF_MAX = 1000;

export interface Suggestions {
  keywords: string[];
  entities: string[];
  exclusions: string[];
  alertBrief: string;
  media: { name: string; site: string }[];
  telegram: string[];
}

export interface VerifiedSource {
  url: string;
  kind: "feed" | "telegram";
  label: string;
  items: number;
}
