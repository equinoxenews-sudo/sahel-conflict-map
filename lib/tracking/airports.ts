// Recherche d'aéroports dans public/data/airports.json (OurAirports, domaine public : grands et moyens aéroports, et petits à vols
// réguliers). Module pur (testé dans tests/tracking.test.ts) ; le fichier est chargé par le navigateur à la demande.

/** [code OACI, code IATA, nom, ville, pays (ISO 2), latitude, longitude] */
export type AirportRow = [string, string, string, string, string, number, number];

export const AIRPORTS_URL = "/data/airports.json";
/** Rayon de la zone tracée autour d'un aéroport (km) : large pour couvrir les approches, modifiable à la création. */
export const DEFAULT_AIRPORT_RADIUS_KM = 10;

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function searchAirports(rows: readonly AirportRow[], query: string, limit = 8): AirportRow[] {
  const q = plain(query.trim());
  if (q.length < 2) return [];
  const exact: AirportRow[] = [];
  const partial: AirportRow[] = [];
  for (const row of rows) {
    const [icao, iata, name, city] = row;
    if (plain(icao) === q || plain(iata) === q) exact.push(row);
    else if (plain(name).includes(q) || plain(city).includes(q) || plain(icao).startsWith(q)) partial.push(row);
    if (exact.length >= limit) break;
  }
  return [...exact, ...partial].slice(0, limit);
}

export const airportLabel = ([icao, iata, name, city]: AirportRow) => `${name}${city ? `, ${city}` : ""} (${[iata, icao].filter(Boolean).join(" / ")})`;
