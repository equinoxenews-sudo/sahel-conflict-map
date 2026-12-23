// Types partagés entre la carte du Tracking, la fiche d'un avion et l'écran de travail.
export type MapAircraftKind = "watch" | "flow" | "result";

export interface MapAircraftInfo {
  registration: string | null;
  callsign: string | null;
  /** Code de type OACI (« C17 »). */
  type: string | null;
  /** Désignation complète (« Boeing C-17A Globemaster III »). */
  description: string | null;
  operator: string | null;
  /** Pieds. */
  altitude: number | null;
  /** Nœuds. */
  speed: number | null;
  heading: number | null;
  squawk: string | null;
  /** Dernier relevé (appareils suivis) : sert à dire depuis quand on l'a vu. */
  lastSeenAt: string | null;
  /** Suivi : l'appareil n'émet plus, la position est la dernière connue. */
  unseen: boolean;
}

export interface MapAircraft {
  hex: string;
  label: string;
  detail: string;
  lat: number;
  lon: number;
  heading: number | null;
  kind: MapAircraftKind;
  info: MapAircraftInfo;
  watched: boolean;
}
