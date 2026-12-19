import Link from "next/link";
import Header from "@/components/equinoxe/Header";
import { zoneHomeHref } from "@/lib/homeZones";
import { getZone } from "@/lib/zones";
import type { CountryProfile } from "@/types/country";
import CountryFlag from "./CountryFlag";
import styles from "./CountryProfilePage.module.css";

interface CountryInPreparationProps {
  country: CountryProfile;
}

// Page affichée à la place d'une fiche qui ne contient que du contenu de démonstration : mieux vaut dire « en préparation »
// que présenter des chiffres et des analyses fictifs comme s'ils étaient sourcés.
export default function CountryInPreparation({ country }: CountryInPreparationProps) {
  const zone = getZone(country.zoneSlug);
  return (
    <main className={styles.main}>
      <Header />

      <div className={styles.topBar}>
        <Link href={`/zones/${country.zoneSlug}/approche`} className={styles.back}>
          &lsaquo; Retour
        </Link>
        <h1 className={styles.topBarTitle}>{(zone?.name ?? country.zoneSlug).toUpperCase()} — Approche</h1>
      </div>

      <div className={styles.headerWrap}>
        <div className={styles.breadcrumb}>
          <Link href={zoneHomeHref(country.zoneSlug)}>{zone?.name ?? country.zoneSlug}</Link>
          <span>/</span>
          <Link href={`/zones/${country.zoneSlug}/approche`}>Approche</Link>
          <span>/</span>
          <span>{country.name}</span>
        </div>

        <div className={styles.headerRow}>
          <div className={styles.titleGroup}>
            <CountryFlag iso2={country.iso2} name={country.name} />
            <div>
              <h2 className={styles.title}>{country.name.toUpperCase()}</h2>
              {country.officialName && <p className={styles.officialName}>{country.officialName}</p>}
            </div>
          </div>
        </div>

        <div className={styles.preparationNotice}>
          <h3>Fiche en préparation</h3>
          <p>
            La fiche stratégique de ce pays est en cours de rédaction. Nous la publions uniquement lorsque chaque chiffre et chaque affirmation
            sont rattachés à une source vérifiable et datée.
          </p>
          <p>
            <Link href={`/zones/${country.zoneSlug}/approche`}>Retour aux fiches de la zone</Link>
          </p>
        </div>
      </div>
    </main>
  );
}
