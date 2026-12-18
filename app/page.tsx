import { preconnect, preload } from "react-dom";
import { Suspense } from "react";
import GlobeWithLayers from "@/components/equinoxe/GlobeWithLayers";
import Header from "@/components/equinoxe/Header";
import HomeIntro from "@/components/equinoxe/HomeIntro";
import ZoneFromUrl from "@/components/equinoxe/ZoneFromUrl";
import HomeBody from "@/components/equinoxe/HomeBody";
import HomeNewsColumn from "@/components/equinoxe/HomeNewsColumn";
import Ticker from "@/components/equinoxe/Ticker";
import ZonesGrid from "@/components/equinoxe/ZonesGrid";
import { CESIUM_CDN_ORIGIN, CESIUM_SCRIPT_URL, CESIUM_STYLE_URL, TILES_ORIGIN } from "@/lib/cesiumCdn";
import { computeCountryRiskFromEvents } from "@/lib/computeCountryRisk";
import { fetchMilitaryAircraft } from "@/lib/layers/aircraft";
import { countryRiskFromAnalystEvents, fetchAnalystEvents } from "@/lib/layers/analystEvents";
import { fetchEarthquakes } from "@/lib/layers/earthquakes";
import { fetchUpcomingLaunches } from "@/lib/layers/launches";
import { fetchNaturalEvents } from "@/lib/layers/naturalEvents";
import { fetchSatellitePositions } from "@/lib/layers/satellites";
import { groupBriefsByZone, zoneBriefsSince } from "@/lib/homeZones";
import { supabase } from "@/lib/supabaseClient";
import { containsArabic } from "@/lib/arabicNews";
import { isSportsTitle } from "@/lib/sportsFilter";
import type { Article } from "@/types/article";
import type { ZoneBrief } from "@/types/brief";
import type { VesselPosition } from "@/types/vessel";
import styles from "./page.module.css";

export const revalidate = 3600;

async function getHomeBriefs(): Promise<ZoneBrief[]> {
  try {
    const { data, error } = await supabase
      .from("zone_briefs")
      .select(
        "id, zone_slug, title, category, primary_theme, secondary_themes, event_type, importance, veracity, summary, source_urls, source_domains, image_url, published_at"
      )
      .gte("published_at", new Date(Date.now() - 90 * 86400000).toISOString())
      .order("published_at", { ascending: false })
      .limit(60);

    if (error) {
      console.error("Failed to load home briefs:", error.message);
      return [];
    }

    // Synthèses de sport créées avant le filtre : masquées à l'affichage.
    return (data ?? []).filter((brief) => !isSportsTitle(brief.title));
  } catch (err) {
    console.error("Failed to reach Supabase:", err);
    return [];
  }
}

// Articles des cinq zones pour le bandeau d'une zone : les cinq derniers jours, quelle que soit
// l'activité du jour (au-delà : page Actualités de la zone). Colonnes réduites : la liste part
// dans la page, pas la synthèse complète.
async function getZoneBriefRows(): Promise<
  { id: number; zone_slug: string; title: string; image_url: string | null; published_at: string | null; veracity: string | null }[]
> {
  try {
    const { data, error } = await supabase
      .from("zone_briefs")
      .select("id, zone_slug, title, image_url, published_at, veracity")
      .gte("published_at", zoneBriefsSince())
      .order("published_at", { ascending: false })
      .limit(1000);
    if (error) {
      console.error("Failed to load zone briefs:", error.message);
      return [];
    }
    return data ?? [];
  } catch (err) {
    console.error("Failed to reach Supabase:", err);
    return [];
  }
}

const STALE_AFTER_HOURS = 48;

async function getGdeltStatus(): Promise<{ hoursSinceSuccess: number | null; stale: boolean }> {
  try {
    const { data } = await supabase
      .from("sync_status")
      .select("last_success_at")
      .eq("source", "gdelt")
      .maybeSingle();

    if (!data?.last_success_at) return { hoursSinceSuccess: null, stale: false };

    const hours = (Date.now() - new Date(data.last_success_at).getTime()) / (1000 * 60 * 60);
    return { hoursSinceSuccess: hours, stale: hours > STALE_AFTER_HOURS };
  } catch (err) {
    console.error("Failed to reach Supabase:", err);
    return { hoursSinceSuccess: null, stale: false };
  }
}

async function getHomeArticles(): Promise<Article[]> {
  try {
    const { data, error } = await supabase
      .from("articles")
      .select("title, url, domain, published_at")
      .order("published_at", { ascending: false })
      .limit(24);

    if (error) {
      console.error("Failed to load home articles:", error.message);
      return [];
    }

    // Titres arabes : source des synthèses seulement, jamais affichés tels quels.
    return (data ?? []).filter((a) => !containsArabic(a.title)).slice(0, 8);
  } catch (err) {
    console.error("Failed to reach Supabase:", err);
    return [];
  }
}

async function getVesselPositions(): Promise<VesselPosition[]> {
  try {
    const { data, error } = await supabase
      .from("vessel_positions")
      .select("mmsi, ship_name, latitude, longitude, speed, course, region, updated_at")
      .order("updated_at", { ascending: false })
      .limit(500);

    if (error) {
      console.error("Failed to load vessel_positions:", error.message);
      return [];
    }

    return data ?? [];
  } catch (err) {
    console.error("Failed to reach Supabase:", err);
    return [];
  }
}

export default async function Home() {
  // Le globe est la pièce la plus lourde de l'accueil : le navigateur peut commencer à récupérer
  // son moteur et ses tuiles dès la réception du HTML, sans attendre le reste du site.
  preconnect(CESIUM_CDN_ORIGIN);
  preconnect(TILES_ORIGIN, { crossOrigin: "anonymous" });
  preload(CESIUM_SCRIPT_URL, { as: "script" });
  preload(CESIUM_STYLE_URL, { as: "style" });

  const [gdeltRisk, analystEvents, briefs, zoneBriefRows, gdeltStatus, vessels, aircraft, satellites, earthquakes, naturalEvents, launches] =
    await Promise.all([
      computeCountryRiskFromEvents(),
      fetchAnalystEvents(),
      getHomeBriefs(),
      getZoneBriefRows(),
      getGdeltStatus(),
      getVesselPositions(),
      fetchMilitaryAircraft(),
      fetchSatellitePositions(),
      fetchEarthquakes(),
      fetchNaturalEvents(),
      fetchUpcomingLaunches(),
    ]);
  const articles = briefs.length === 0 ? await getHomeArticles() : [];
  // Couleurs des pays : d'après les événements des analystes (gravité, confiance, fraîcheur).
  // GDELT ne sert plus que de secours si les événements manquent (base injoignable, début de mois…).
  const analystRisk = countryRiskFromAnalystEvents(analystEvents);
  const useAnalysts = Object.keys(analystRisk).length >= 5;
  const countryRisk = useAnalysts ? analystRisk : gdeltRisk;

  const latestBrief = briefs[0];
  const latestArticle = articles[0];
  const latest = latestBrief
    ? {
        title: latestBrief.title,
        date: latestBrief.published_at,
        href: `/briefs/${latestBrief.id}`,
        imageUrl: latestBrief.image_url,
      }
    : latestArticle
      ? { title: latestArticle.title, date: latestArticle.published_at, href: latestArticle.url }
      : null;

  return (
    <main className={styles.main}>
      <HomeIntro />
      <Suspense fallback={null}>
        <ZoneFromUrl />
      </Suspense>
      <Header />
      <Ticker />

      <HomeBody
        newsSlot={<HomeNewsColumn briefs={briefs} articles={articles} />}
        zonesSlot={<ZonesGrid />}
        latest={latest}
        globeSlot={
          <GlobeWithLayers
            countryRisk={countryRisk}
            aircraft={aircraft}
            satellites={satellites}
            vessels={vessels}
            earthquakes={earthquakes}
            analystEvents={analystEvents}
            riskSource={useAnalysts ? "analystes" : "gdelt"}
            naturalEvents={naturalEvents}
            launches={launches}
            gdeltStatus={gdeltStatus}
            zoneBriefs={groupBriefsByZone(zoneBriefRows)}
          />
        }
      />

      <footer className={styles.footer}>
        <a href="#" aria-label="Instagram">
          IG
        </a>
        <a href="#" aria-label="X">
          X
        </a>
      </footer>
    </main>
  );
}
