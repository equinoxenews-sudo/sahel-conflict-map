"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TrackedAircraft } from "@/lib/tracking/adsb";
import { countryName, countryOfHex } from "@/lib/tracking/country";
import { AIRPORTS_URL, DEFAULT_AIRPORT_RADIUS_KM, airportLabel, searchAirports, type AirportRow } from "@/lib/tracking/airports";
import { addWatch, addZoneApi, checkNow, loadMilitary, loadState, markRead, removeWatchApi, removeZoneApi, searchAircraftApi, type TrackingState } from "@/lib/tracking/client";
import type { ZoneShape } from "@/lib/tracking/geo";
import type { Watch } from "@/lib/tracking/store";
import AircraftThumb from "./AircraftThumb";
import type { DrawMode, MapAircraft, TrackingMapProps } from "./TrackingMap";
import styles from "./Tracking.module.css";

const TrackingMap = dynamic<TrackingMapProps>(() => import("./TrackingMap"), { ssr: false, loading: () => <p className={styles.note}>Chargement de la carte…</p> });

const FLOW_REFRESH_MS = 60_000;
const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const when = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : "jamais");

const EVENT_LABEL: Record<string, string> = { moved: "Position", enter: "Entrée", exit: "Sortie", appeared: "Signal", lost: "Perte", emergency: "Urgence" };

const PAGE_SIZE = 40;
const ALL = "";

function detailOf(a: Pick<TrackedAircraft, "hex" | "type" | "altitude" | "speed" | "operator">): string {
  const iso2 = countryOfHex(a.hex);
  return [iso2 ? countryName(iso2) : null, a.type, a.operator, a.altitude !== null ? `${a.altitude.toLocaleString("fr-FR")} ft` : null, a.speed !== null ? `${a.speed} kt` : null].filter(Boolean).join(" · ");
}

/** Lignes de description d'un avion pour la liste : type complet, opérateur, altitude et vitesse. */
function linesOf(a: Pick<TrackedAircraft, "type" | "description" | "operator" | "altitude" | "speed">): string[] {
  const kind = [a.type, a.description].filter(Boolean).join(" · ");
  const motion = [a.altitude !== null ? `${a.altitude.toLocaleString("fr-FR")} ft` : null, a.speed !== null ? `${a.speed} kt` : null].filter(Boolean).join(" · ");
  return [kind, a.operator ?? "", motion].filter(Boolean);
}

/** Une ligne de liste : vignette (photo ou drapeau), titre, pays, description, et le bouton d'action à droite. */
function AircraftRow({ hex, title, lines, onFocus, action }: { hex: string; title: string; lines: string[]; onFocus: () => void; action: React.ReactNode }) {
  const iso2 = countryOfHex(hex);
  return (
    <li className={styles.aircraft}>
      <AircraftThumb hex={hex} iso2={iso2} />
      <button className={styles.link} onClick={onFocus}>
        <strong>{title}</strong>
        {iso2 ? (
          <span className={styles.country}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/flags/${iso2}.svg`} alt="" /> {countryName(iso2)}
          </span>
        ) : null}
        {lines.map((line, index) => (
          <span key={index} className={styles.line}>{line}</span>
        ))}
      </button>
      {action}
    </li>
  );
}

export default function TrackingWorkspace() {
  const [tab, setTab] = useState<"carte" | "mon">("carte");
  const [data, setData] = useState<TrackingState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [flow, setFlow] = useState<TrackedAircraft[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TrackedAircraft[]>([]);
  const [searched, setSearched] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draw, setDraw] = useState<DrawMode>(null);
  const [pending, setPending] = useState<ZoneShape | null>(null);
  const [zoneName, setZoneName] = useState("");
  const [airports, setAirports] = useState<AirportRow[] | null>(null);
  const [airportQuery, setAirportQuery] = useState("");
  const [radius, setRadius] = useState(DEFAULT_AIRPORT_RADIUS_KM);
  const [focus, setFocus] = useState<TrackingMapProps["focus"]>(null);
  const focusCount = useRef(0);
  const layoutRef = useRef<HTMLDivElement>(null);
  const [typeFilter, setTypeFilter] = useState(ALL);
  const [countryFilter, setCountryFilter] = useState(ALL);
  const [shown, setShown] = useState(PAGE_SIZE);

  // Tout l'écran sans défiler : la hauteur de la zone carte + liste = la fenêtre moins ce qui est au-dessus, recalculée quand la
  // fenêtre change. (Sur petit écran, la mise en page repasse en colonne et la hauteur redevient libre : voir le CSS.)
  useEffect(() => {
    const fit = () => {
      const el = layoutRef.current;
      if (!el) return;
      if (window.innerWidth <= 900) {
        el.style.height = "";
        return;
      }
      const MIN = 380;
      el.style.height = `${Math.max(MIN, Math.floor(window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - 12))}px`;
      // La page garde un peu d'espace sous la carte : on retire ce qui dépasse encore, pour ne rien avoir à faire défiler.
      const overflow = document.documentElement.scrollHeight - window.innerHeight;
      if (overflow > 0) el.style.height = `${Math.max(MIN, el.offsetHeight - overflow)}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  const refresh = useCallback(async () => {
    const result = await loadState();
    if (result.ok) {
      setData(result.data);
      setError(null);
    } else setError(result.error);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadState().then((result) => {
      if (cancelled) return;
      if (result.ok) setData(result.data);
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Flux des avions militaires : rafraîchi toutes les minutes tant que la carte générale est ouverte.
  useEffect(() => {
    if (tab !== "carte") return;
    let cancelled = false;
    const run = async () => {
      const result = await loadMilitary();
      if (!cancelled && result.ok) setFlow(result.data.aircraft);
    };
    void run();
    const timer = setInterval(run, FLOW_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [tab]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDraw(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const flyTo = (lat: number, lon: number) => setFocus({ lat, lon, nonce: ++focusCount.current });
  const watchedKeys = useMemo(() => new Set((data?.watches ?? []).map((w) => w.key)), [data]);
  const unread = (data?.events ?? []).filter((e) => !e.read).length;

  // Filtres du flux militaire : types et pays réellement présents en ce moment, avec le nombre d'appareils.
  const facets = useMemo(() => {
    const types = new Map<string, { label: string; count: number }>();
    const countries = new Map<string, { label: string; count: number }>();
    for (const a of flow) {
      const typeKey = a.type ?? "?";
      const known = types.get(typeKey);
      if (known) known.count++;
      else types.set(typeKey, { label: a.type ? [a.type, a.description].filter(Boolean).join(" — ") : "Type inconnu", count: 1 });
      const iso2 = countryOfHex(a.hex) ?? "?";
      const seen = countries.get(iso2);
      if (seen) seen.count++;
      else countries.set(iso2, { label: iso2 === "?" ? "Pays inconnu" : countryName(iso2), count: 1 });
    }
    const sorted = (map: Map<string, { label: string; count: number }>) => [...map.entries()].sort((x, y) => y[1].count - x[1].count || x[1].label.localeCompare(y[1].label, "fr"));
    return { types: sorted(types), countries: sorted(countries) };
  }, [flow]);

  const filteredFlow = useMemo(
    () => flow.filter((a) => (typeFilter === ALL || (a.type ?? "?") === typeFilter) && (countryFilter === ALL || (countryOfHex(a.hex) ?? "?") === countryFilter)),
    [flow, typeFilter, countryFilter],
  );
  const filtering = typeFilter !== ALL || countryFilter !== ALL;

  const mapAircraft = useMemo<MapAircraft[]>(() => {
    const watched: MapAircraft[] = (data?.watches ?? [])
      .filter((w) => w.lat !== null && w.lon !== null)
      .map((w) => ({
        hex: w.key,
        label: w.label,
        detail: w.state === "unseen" ? "Dernière position connue (n'émet plus)" : [w.typeCode, w.alt !== null ? `${w.alt.toLocaleString("fr-FR")} ft` : null].filter(Boolean).join(" · "),
        lat: w.lat as number,
        lon: w.lon as number,
        heading: w.heading,
        kind: "watch",
        watched: true,
        info: { registration: w.registration, callsign: w.callsign, type: w.typeCode, description: null, operator: null, altitude: w.alt, speed: w.speed, heading: w.heading, squawk: w.squawk, lastSeenAt: w.lastSeenAt, unseen: w.state === "unseen" },
      }));
    if (tab === "mon") return watched;
    const infoOf = (a: TrackedAircraft): MapAircraft["info"] => ({ registration: a.registration, callsign: a.callsign, type: a.type, description: a.description, operator: a.operator, altitude: a.altitude, speed: a.speed, heading: a.heading, squawk: a.squawk, lastSeenAt: null, unseen: false });
    const found = results.map<MapAircraft>((a) => ({ hex: a.hex, label: a.registration || a.callsign || a.hex.toUpperCase(), detail: detailOf(a), lat: a.lat, lon: a.lon, heading: a.heading, kind: "result", watched: watchedKeys.has(a.hex), info: infoOf(a) }));
    const military = filteredFlow.filter((a) => !watchedKeys.has(a.hex)).map<MapAircraft>((a) => ({ hex: a.hex, label: a.callsign || a.registration || a.hex.toUpperCase(), detail: detailOf(a), lat: a.lat, lon: a.lon, heading: a.heading, kind: "flow", watched: false, info: infoOf(a) }));
    return [...military, ...found, ...watched];
  }, [tab, data, filteredFlow, results, watchedKeys]);

  const search = async () => {
    const q = query.trim();
    if (q.length < 2) return;
    setBusy(true);
    setNotice(null);
    const result = await searchAircraftApi(q);
    setBusy(false);
    setSearched(q);
    if (!result.ok) return setNotice(result.error);
    setResults(result.data.aircraft);
    if (!result.data.reachable) setNotice("Les réseaux de suivi ne répondent pas : réessaie dans un moment.");
    else if (result.data.aircraft.length === 0) setNotice("Aucun avion trouvé : seuls les appareils qui émettent en ce moment apparaissent.");
    else flyTo(result.data.aircraft[0].lat, result.data.aircraft[0].lon);
  };

  const follow = async (hex: string) => {
    setBusy(true);
    const result = await addWatch(hex);
    setBusy(false);
    if (!result.ok) return setNotice(result.error);
    setNotice(`${result.data.watch.label} est dans ta watchlist.`);
    await refresh();
  };

  const unfollow = async (watch: Watch) => {
    const result = await removeWatchApi(watch.id);
    if (!result.ok) return setNotice(result.error);
    await refresh();
  };

  const saveZone = async (name: string, shape: ZoneShape) => {
    const result = await addZoneApi(name, shape);
    if (!result.ok) return setNotice(result.error);
    setPending(null);
    setZoneName("");
    setNotice(`Zone « ${name} » créée : tu seras alerté quand un avion de ta watchlist y entre ou en sort.`);
    await refresh();
  };

  const startDraw = (mode: Exclude<DrawMode, null>) => {
    setPending(null);
    setDraw(mode);
    setNotice(mode === "circle" ? "Clique sur le centre, puis sur le bord du cercle. Échap pour annuler." : "Clique sur un coin, puis sur le coin opposé. Échap pour annuler.");
  };

  const openAirports = async () => {
    if (airports) return;
    try {
      const res = await fetch(AIRPORTS_URL);
      setAirports(res.ok ? ((await res.json()) as AirportRow[]) : []);
    } catch {
      setAirports([]);
    }
  };

  const airportHits = useMemo(() => (airports ? searchAirports(airports, airportQuery) : []), [airports, airportQuery]);

  const verify = async () => {
    setBusy(true);
    setNotice(null);
    const result = await checkNow();
    setBusy(false);
    if (!result.ok) return setNotice(result.error);
    const { checked, events, skipped } = result.data;
    setNotice(`${checked} appareil(s) vérifié(s), ${events} nouvelle(s) alerte(s)${skipped ? `, ${skipped} non relevé(s) (réseaux injoignables ou temps écoulé)` : ""}.`);
    await refresh();
  };

  const readAll = async () => {
    await markRead();
    await refresh();
  };

  if (error && !data) return <p className={styles.error}>{error}</p>;

  return (
    <div className={styles.page}>
      <div className={styles.tabs} role="tablist">
        <button role="tab" aria-selected={tab === "carte"} className={styles.tab} onClick={() => setTab("carte")}>Carte générale</button>
        <button role="tab" aria-selected={tab === "mon"} className={styles.tab} onClick={() => setTab("mon")}>
          Mon tracking{unread > 0 ? <span className={styles.pill}>{unread}</span> : null}
        </button>
      </div>

      <div className={styles.layout} ref={layoutRef}>
        <aside className={styles.panel}>
          {notice ? <p className={styles.notice}>{notice}</p> : null}

          {tab === "carte" ? (
            <>
              <section>
                <h2>Rechercher un avion</h2>
                <form className={styles.row} onSubmit={(event) => { event.preventDefault(); void search(); }}>
                  <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Immatriculation, indicatif ou code OACI" maxLength={12} aria-label="Rechercher un avion" />
                  <button type="submit" disabled={busy || query.trim().length < 2}>Chercher</button>
                </form>
                <p className={styles.hint}>Seuls les appareils qui émettent leur position en ce moment sont visibles. Les navires arriveront ensuite.</p>
                {searched ? (
                  <ul className={styles.list}>
                    {results.map((a) => (
                      <AircraftRow
                        key={a.hex}
                        hex={a.hex}
                        title={a.registration || a.callsign || a.hex.toUpperCase()}
                        lines={linesOf(a)}
                        onFocus={() => flyTo(a.lat, a.lon)}
                        action={watchedKeys.has(a.hex) ? <span className={styles.tag}>Suivi</span> : <button onClick={() => void follow(a.hex)} disabled={busy}>Suivre</button>}
                      />
                    ))}
                  </ul>
                ) : null}
              </section>

              <section>
                <h2>Avions militaires en vol ({filtering ? `${filteredFlow.length} sur ${flow.length}` : flow.length})</h2>
                <p className={styles.hint}>Seuls les appareils qui diffusent leur position apparaissent : beaucoup d&apos;avions militaires n&apos;en émettent aucune et ne peuvent pas être placés sur une carte.</p>
                <div className={styles.filters}>
                  <select value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setShown(PAGE_SIZE); }} aria-label="Filtrer par type d'avion">
                    <option value={ALL}>Tous les types</option>
                    {facets.types.map(([key, f]) => (
                      <option key={key} value={key}>{f.label} ({f.count})</option>
                    ))}
                  </select>
                  <select value={countryFilter} onChange={(event) => { setCountryFilter(event.target.value); setShown(PAGE_SIZE); }} aria-label="Filtrer par pays d'immatriculation">
                    <option value={ALL}>Tous les pays</option>
                    {facets.countries.map(([key, f]) => (
                      <option key={key} value={key}>{f.label} ({f.count})</option>
                    ))}
                  </select>
                  {filtering ? <button onClick={() => { setTypeFilter(ALL); setCountryFilter(ALL); setShown(PAGE_SIZE); }}>Tout afficher</button> : null}
                </div>
                <p className={styles.hint}>Le pays est celui de l&rsquo;immatriculation (code OACI), pas toujours celui de l&rsquo;armée qui utilise l&rsquo;appareil. Les filtres s&rsquo;appliquent aussi à la carte.</p>
                {flow.length > 0 && filteredFlow.length === 0 ? <p className={styles.hint}>Aucun avion ne correspond à ces filtres en ce moment.</p> : null}
                <ul className={styles.list}>
                  {filteredFlow.slice(0, shown).map((a) => (
                    <AircraftRow
                      key={a.hex}
                      hex={a.hex}
                      title={a.callsign || a.registration || a.hex.toUpperCase()}
                      lines={linesOf(a)}
                      onFocus={() => flyTo(a.lat, a.lon)}
                      action={watchedKeys.has(a.hex) ? <span className={styles.tag}>Suivi</span> : <button onClick={() => void follow(a.hex)} disabled={busy}>Suivre</button>}
                    />
                  ))}
                </ul>
                {filteredFlow.length > shown ? <button onClick={() => setShown((n) => n + PAGE_SIZE)}>Afficher plus ({filteredFlow.length - shown} restants)</button> : null}
              </section>
            </>
          ) : (
            <>
              <section>
                <div className={styles.between}>
                  <h2>Ma watchlist ({data?.watches.length ?? 0})</h2>
                  <button onClick={() => void verify()} disabled={busy || !data?.watches.length}>Vérifier maintenant</button>
                </div>
                {data?.watches.length === 0 ? <p className={styles.hint}>Rien à suivre pour l&rsquo;instant. Cherche un avion dans « Carte générale » et clique sur « Suivre ».</p> : null}
                <ul className={styles.list}>
                  {data?.watches.map((w) => (
                    <AircraftRow
                      key={w.id}
                      hex={w.key}
                      title={w.label}
                      lines={[[w.typeCode, w.registration].filter(Boolean).join(" · "), `${w.state === "seen" ? "émet" : w.state === "unseen" ? "n'émet pas" : "pas encore relevé"} · contrôlé ${when(w.lastCheckedAt)}`].filter(Boolean)}
                      onFocus={() => w.lat !== null && w.lon !== null && flyTo(w.lat, w.lon)}
                      action={<button onClick={() => void unfollow(w)} aria-label={`Retirer ${w.label}`}>Retirer</button>}
                    />
                  ))}
                </ul>
                <p className={styles.hint}>Contrôle automatique 3 fois par jour (7 h, 13 h, 18 h, heure de Paris), sans IA.</p>
              </section>

              <section>
                <h2>Zones surveillées ({data?.zones.length ?? 0})</h2>
                <div className={styles.row}>
                  <button onClick={() => startDraw("circle")} data-active={draw === "circle"}>Cercle</button>
                  <button onClick={() => startDraw("rect")} data-active={draw === "rect"}>Rectangle</button>
                </div>
                <input value={airportQuery} onFocus={() => void openAirports()} onChange={(event) => setAirportQuery(event.target.value)} placeholder="Ou un aéroport : nom, ville, code IATA ou OACI" aria-label="Chercher un aéroport" />
                {airportHits.length > 0 ? (
                  <ul className={styles.list}>
                    {airportHits.map((row) => (
                      <li key={row[0]}>
                        <button className={styles.link} onClick={() => flyTo(row[5], row[6])}>{airportLabel(row)}</button>
                        <button onClick={() => void saveZone(`Aéroport ${row[2]}`.slice(0, 60), { kind: "place", center: [row[5], row[6]], radiusKm: radius })}>Surveiller</button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {airportQuery ? (
                  <label className={styles.hint}>
                    Rayon autour de l&rsquo;aéroport (km){" "}
                    <input type="number" min={1} max={200} value={radius} onChange={(event) => setRadius(Math.min(200, Math.max(1, Number(event.target.value) || DEFAULT_AIRPORT_RADIUS_KM)))} className={styles.small} />
                  </label>
                ) : null}
                {pending ? (
                  <form className={styles.row} onSubmit={(event) => { event.preventDefault(); void saveZone(zoneName.trim(), pending); }}>
                    <input value={zoneName} onChange={(event) => setZoneName(event.target.value)} placeholder="Nom de la zone" maxLength={60} autoFocus aria-label="Nom de la zone" />
                    <button type="submit" disabled={zoneName.trim().length < 2}>Enregistrer</button>
                    <button type="button" onClick={() => setPending(null)}>Annuler</button>
                  </form>
                ) : null}
                <ul className={styles.list}>
                  {data?.zones.map((z) => (
                    <li key={z.id}>
                      <span className={styles.zoneName}>{z.name} <em>{z.shape.kind === "rect" ? "rectangle" : `${z.shape.radiusKm} km`}</em></span>
                      <button onClick={() => void removeZoneApi(z.id).then(refresh)} aria-label={`Supprimer la zone ${z.name}`}>Supprimer</button>
                    </li>
                  ))}
                </ul>
              </section>

              <section>
                <div className={styles.between}>
                  <h2>Alertes</h2>
                  {unread > 0 ? <button onClick={() => void readAll()}>Tout marquer comme lu</button> : null}
                </div>
                {data?.events.length === 0 ? <p className={styles.hint}>Aucune alerte pour l&rsquo;instant.</p> : null}
                <ul className={styles.list}>
                  {data?.events.map((e) => (
                    <li key={e.id} data-unread={!e.read}>
                      <button className={styles.link} onClick={() => e.lat !== null && e.lon !== null && flyTo(e.lat, e.lon)}>
                        <span className={styles.tag}>{EVENT_LABEL[e.type] ?? e.type}</span> {e.message} <span className={styles.date}>{when(e.createdAt)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </aside>

        <div className={styles.map}>
          <TrackingMap
            aircraft={mapAircraft}
            zones={data?.zones ?? []}
            draw={draw}
            focus={focus}
            onDraw={(shape) => {
              setDraw(null);
              setPending(shape);
              setNotice("Donne un nom à la zone, puis enregistre-la.");
            }}
            onToggleWatch={(hex, isWatched) => {
              const watch = (data?.watches ?? []).find((w) => w.key === hex);
              if (isWatched && watch) void unfollow(watch);
              else if (!isWatched) void follow(hex);
            }}
            onCenter={flyTo}
          />
        </div>
      </div>
    </div>
  );
}
