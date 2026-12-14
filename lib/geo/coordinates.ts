// Coordonnées saisies à la main : MGRS, latitude/longitude, degrés minutes secondes, UTM. Lecture, conversion et écriture,
// par le seul calcul (ellipsoïde WGS84), sans réseau ni IA. Module pur, testé. Ce qui n'est pas reconnu n'est jamais deviné.

export interface Point {
  lat: number;
  lon: number;
}

export type GridFormat = "mgrs" | "latlon" | "dms" | "utm";

export const GRID_LABELS: Record<GridFormat, string> = { mgrs: "MGRS", latlon: "Latitude, longitude", dms: "Degrés, minutes, secondes", utm: "UTM" };
export const GRID_EXAMPLES: Record<GridFormat, string> = { mgrs: "31P EN 07790 65622", latlon: "11.45120, 3.07140", dms: "11°27'04\"N 3°04'17\"E", utm: "31P 507790 1265622" };

export interface ReadCoordinate extends Point {
  format: GridFormat;
}

const A = 6378137;
const F = 1 / 298.257223563;
const K0 = 0.9996;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const BANDS = "CDEFGHJKLMNPQRSTUVWX";
const COLUMNS = ["ABCDEFGH", "JKLMNPQR", "STUVWXYZ"];
const ROWS = "ABCDEFGHJKLMNPQRSTUV";
const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (value: number) => (value * 180) / Math.PI;
const centralMeridian = (zone: number) => zone * 6 - 183;
const valid = (lat: number, lon: number) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

function toUtm(lat: number, lon: number, zone = Math.min(60, Math.floor((lon + 180) / 6) + 1)) {
  const phi = rad(lat);
  const n = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const t = Math.tan(phi) ** 2;
  const c = EP2 * Math.cos(phi) ** 2;
  const a = Math.cos(phi) * rad(lon - centralMeridian(zone));
  const m = A * ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * phi - ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * E2 ** 3) / 3072) * Math.sin(6 * phi));
  const easting = K0 * n * (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5) / 120) + 500000;
  const northing = K0 * (m + n * Math.tan(phi) * (a ** 2 / 2 + ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 + ((61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6) / 720)) + (lat < 0 ? 10_000_000 : 0);
  return { zone, easting, northing };
}

function fromUtm(zone: number, easting: number, northing: number, south: boolean): Point {
  const x = easting - 500000;
  const y = south ? northing - 10_000_000 : northing;
  const mu = y / K0 / (A * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const phi1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const n1 = A / Math.sqrt(1 - E2 * Math.sin(phi1) ** 2);
  const t1 = Math.tan(phi1) ** 2;
  const c1 = EP2 * Math.cos(phi1) ** 2;
  const r1 = (A * (1 - E2)) / (1 - E2 * Math.sin(phi1) ** 2) ** 1.5;
  const d = x / (n1 * K0);
  const lat = phi1 - ((n1 * Math.tan(phi1)) / r1) * (d ** 2 / 2 - ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * EP2) * d ** 4) / 24 + ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * EP2 - 3 * c1 * c1) * d ** 6) / 720);
  const lon = (d - ((1 + 2 * t1 + c1) * d ** 3) / 6 + ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * EP2 + 24 * t1 * t1) * d ** 5) / 120) / Math.cos(phi1);
  return { lat: deg(lat), lon: centralMeridian(zone) + deg(lon) };
}

function fromMgrs(zone: number, band: string, column: string, row: string, digits: string): Point | null {
  const bandIndex = BANDS.indexOf(band);
  const col = COLUMNS[(zone - 1) % 3].indexOf(column);
  const rowIndex = ROWS.indexOf(row);
  if (zone < 1 || zone > 60 || bandIndex < 0 || col < 0 || rowIndex < 0 || digits.length % 2 !== 0 || digits.length > 10) return null;
  const half = digits.length / 2;
  const scale = 10 ** (5 - half);
  const easting = (col + 1) * 100_000 + (half ? Number(digits.slice(0, half)) * scale : 0);
  const south = bandIndex < BANDS.indexOf("N");
  // Les lettres de ligne se répètent tous les 2 000 km : la bande de latitude dit laquelle est la bonne.
  let northing = ((rowIndex - (zone % 2 === 0 ? 5 : 0) + 20) % 20) * 100_000;
  const floor = toUtm(-80 + bandIndex * 8, centralMeridian(zone), zone).northing;
  while (northing < floor - 100_000) northing += 2_000_000;
  const point = fromUtm(zone, easting, northing + (half ? Number(digits.slice(half)) * scale : 0), south);
  return valid(point.lat, point.lon) ? point : null;
}

const MGRS = /(?<![A-Z0-9])(\d{1,2})\s?([C-HJ-NP-X])\s?([A-HJ-NP-Z])([A-HJ-NP-V])\s?(\d{1,10})(?:\s(\d{1,5}))?(?![A-Z0-9])/i;
const UTM = /(?<![A-Z0-9.])(\d{1,2})\s?([C-HJ-NP-X])\s+(\d{6})\s*(?:m?E)?[\s,]+(\d{6,7})\s*(?:m?N)?(?![0-9.])/i;
const DMS_PART = String.raw`(\d{1,3}(?:[.,]\d+)?)\s*°\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*['′’]\s*)?(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:["″”]|'')\s*)?`;
const DMS = new RegExp(`${DMS_PART}([NS])[\\s,;/]*${DMS_PART}([EWO])`, "i");

const num = (text: string | undefined) => (text ? Number(text.replace(",", ".")) : 0);

function readMgrs(text: string, minDigits: number): ReadCoordinate | null {
  const match = MGRS.exec(text);
  if (!match) return null;
  const [, zone, band, column, row, first, second] = match;
  if (second !== undefined && second.length !== first.length) return null;
  const digits = first + (second ?? "");
  if (digits.length < minDigits) return null;
  const point = fromMgrs(Number(zone), band.toUpperCase(), column.toUpperCase(), row.toUpperCase(), digits);
  return point ? { ...point, format: "mgrs" } : null;
}

function readDms(text: string): ReadCoordinate | null {
  const match = DMS.exec(text);
  if (!match) return null;
  const [, d1, m1, s1, h1, d2, m2, s2, h2] = match;
  const value = (d: string, m: string | undefined, s: string | undefined) => num(d) + num(m) / 60 + num(s) / 3600;
  if (num(m1) >= 60 || num(s1) >= 60 || num(m2) >= 60 || num(s2) >= 60) return null;
  const lat = value(d1, m1, s1) * (h1.toUpperCase() === "S" ? -1 : 1);
  const lon = value(d2, m2, s2) * (h2.toUpperCase() === "E" ? 1 : -1);
  return valid(lat, lon) ? { lat, lon, format: "dms" } : null;
}

function readUtm(text: string): ReadCoordinate | null {
  const match = UTM.exec(text);
  if (!match) return null;
  const [, zone, band, easting, northing] = match;
  if (Number(zone) < 1 || Number(zone) > 60) return null;
  const point = fromUtm(Number(zone), Number(easting), Number(northing), BANDS.indexOf(band.toUpperCase()) < BANDS.indexOf("N"));
  return valid(point.lat, point.lon) ? { ...point, format: "utm" } : null;
}

/** « 11.45, 3.07 », « 11,45 N 3,07 E », « N11.45 E3.07 ». `decimals` : exigence de précision pour fouiller un texte libre. */
function readDecimal(text: string, decimals: number): ReadCoordinate | null {
  const n = String.raw`([+-]?\d{1,3}(?:\.\d{${decimals},})${decimals ? "" : "?"})`;
  // Virgules décimales : admises seulement quand les deux nombres sont séparés par autre chose qu'une virgule seule.
  const flat = text.replace(/(\d),(\d+)(?=\s*(?:°|[NSEWO]\b|;|\s[+-]?\d|$))/gi, "$1.$2");
  const match = new RegExp(`(?<![\\d.])(?:([NS])\\s*)?${n}\\s*°?\\s*([NS])?\\s*[,;/\\s]\\s*(?:([EWO])\\s*)?${n}\\s*°?\\s*([EWO])?(?![\\d.])`, "i").exec(flat);
  if (!match) return null;
  const [, h1a, a, h1b, h2a, b, h2b] = match;
  const north = (h1a ?? h1b)?.toUpperCase();
  const east = (h2a ?? h2b)?.toUpperCase();
  const lat = Number(a) * (north === "S" ? -1 : 1);
  const lon = Number(b) * (east === "W" || east === "O" ? -1 : 1);
  return valid(lat, lon) ? { lat, lon, format: "latlon" } : null;
}

/** La coordonnée d'un champ « Lieu », quelle que soit sa forme ; null pour un nom de lieu. */
export function parseCoordinate(value: string): ReadCoordinate | null {
  const text = value.trim();
  if (!text) return null;
  // Un champ entièrement numérique accepte aussi des entiers (« 11 3 ») ; dans une phrase, il faut des décimales.
  const bare = /^[\sNSEWO+\-\d.,;/°]+$/i.test(text);
  return readMgrs(text, 2) ?? readDms(text) ?? readUtm(text) ?? readDecimal(text, bare ? 0 : 3);
}

/** La première coordonnée citée dans un texte libre (note) : formes non ambiguës seulement. */
export function findCoordinate(text: string): ReadCoordinate | null {
  return readMgrs(text, 4) ?? readDms(text) ?? readUtm(text) ?? readDecimal(text, 4);
}

export function toMgrs({ lat, lon }: Point): string | null {
  if (!valid(lat, lon) || lat < -80 || lat >= 84) return null;
  const { zone, easting, northing } = toUtm(lat, lon);
  const band = BANDS[Math.min(19, Math.floor((lat + 80) / 8))];
  const e = Math.floor(easting);
  const n = Math.floor(northing);
  const column = COLUMNS[(zone - 1) % 3][Math.floor(e / 100_000) - 1];
  const row = ROWS[(Math.floor(n / 100_000) + (zone % 2 === 0 ? 5 : 0)) % 20];
  const five = (value: number) => String(value % 100_000).padStart(5, "0");
  return `${zone}${band} ${column}${row} ${five(e)} ${five(n)}`;
}

/** Écrit un point dans la grille demandée. */
export function formatCoordinate(point: Point, format: GridFormat): string {
  const { lat, lon } = point;
  const decimal = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  if (format === "latlon") return decimal;
  if (format === "mgrs") return toMgrs(point) ?? decimal;
  if (format === "utm") {
    if (lat < -80 || lat >= 84) return decimal;
    const { zone, easting, northing } = toUtm(lat, lon);
    return `${zone}${BANDS[Math.min(19, Math.floor((lat + 80) / 8))]} ${Math.round(easting)} ${Math.round(northing)}`;
  }
  const dms = (value: number, positive: string, negative: string) => {
    const total = Math.round(Math.abs(value) * 3600);
    return `${Math.floor(total / 3600)}°${String(Math.floor(total / 60) % 60).padStart(2, "0")}'${String(total % 60).padStart(2, "0")}"${value < 0 ? negative : positive}`;
  };
  return `${dms(lat, "N", "S")} ${dms(lon, "E", "W")}`;
}
