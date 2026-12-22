# Rapport d'intégration — Approche, lot 05 V1.1 (22/12/2026)

Archive `EQUINOXE_APPROCHE_LOT_05_V1.1.zip` + `NOTE_LOT_05_V1.1.md`. La V1.1 **remplace la V1** sur la branche `approche-lot-05`, jamais sur `main`. Les dix fiches restent en `draft` ; rien n'est publié.

## Résultat

| Contrôle | Résultat |
|---|---|
| Manifeste SHA-256 | 10 empreintes sur 10 conformes ; fichiers enregistrés identiques octet pour octet à l'archive |
| Import (`--replace --apply`) | 10 pays, 0 erreur (10 à 14 avertissements chacun) ; nouveau contrôle des collisions après ajout des séries Banque mondiale : 0 erreur |
| `approche:validate` | 10 fiches valides ; 304 observations, 215 sources, 4 en attente (chômage KHM, LAO, MMR, MDV) : chiffres de la note retrouvés |
| `approche:contract` | contrat inchangé (seul le registre généré change) |
| `tsc --noEmit` | propre |
| Tests | 912 sur 912 (910 avant, plus 2 nouveaux : Sri Lanka et Maldives, et la clé unique de dette) |
| `approche:smoke` | **88 fiches enregistrées** × 6 onglets : toutes à 200, tous les libellés retrouvés (aucune régression sur les 78 fiches antérieures) |
| Rendu | pages des 10 pays ouvertes dans un navigateur, en préversion ; tuile de dette et cartes du Sri Lanka et des Maldives contrôlées à l'œil |

## Tuile « Dette publique » (anomalie 1 de la V1 corrigée)

Chaque pays porte maintenant **une seule** observation `economy.public_debt_gdp`. La tuile est remplie partout, y compris pour l'Allemagne et le Royaume-Uni, vides en V1. Les autres mesures s'ouvrent dans le volet « Autres sources » de la tuile :

| Pays | Tuile | Autres sources | Écart affiché par le moteur |
|---|---:|---|---|
| Corée du Sud | 47,3 % | 46,1 % Korea.net (Fiscal Monitor) | -2,54 % |
| Mongolie | 44,1 % | — | — |
| Laos | 79,8 % | 75,7 % Article IV FMI | -5,14 % (voir anomalie 2) |
| Myanmar | 53,3 % | 54,2 % Banque mondiale, 2026/27 | non calculé (autre période) |
| Thaïlande | 67,2 % | 68,61 % PDMO, septembre 2026 | non calculé |
| Allemagne | 64,6 % | 64,3 % Commission européenne | -0,46 % |
| Royaume-Uni | 102 % | 102,3 % OBR (HM Treasury) | +0,29 % |
| Cambodge | 25,1 % | — | — |
| Sri Lanka | 97,6 % | — | — |
| Maldives | 127,8 % (T3 2026) | — | — |

Aucune série Eurostat n'existe pour ces pays (seule la France en a une, avec le topic `public_debt`) : aucun conflit de propriétaire de la clé. Le moteur et les séries automatiques n'ont pas été modifiés.

## Données primaires du FMI

Contrôlées directement sur l'API DataMapper du FMI (`GGXWDG_NGDP`). Le millésime servi est **« World Economic Outlook (October 2026) », dernière modification le 08/10/2026**.

| Pays | Fiche | FMI, 2026 | Verdict |
|---|---:|---:|---|
| KOR, MNG, LAO, MMR, THA, DEU, GBR | 47,3 / 44,1 / 79,8 / 53,3 / 67,2 / 64,6 / 102,0 | identiques | **concordant** |
| KHM | 25,1 | 25,1 | concordant |
| LKA | 97,6 (rapport FMI du programme) | **95,2** | écart : voir anomalie 1 |
| MDV | 127,8 (mesure nationale, T3 2026) | 130,7 | autre convention, signalée dans la fiche |

**Mongolie** : la résolution n° 85 du 4 décembre 2026 et le premier tour le 25 février 2027 sont confirmés par le dossier législatif (MongolBeat) et par Capital Markets Mongolia. Ce second document situe l'élection anticipée dans les quatre mois suivant le vote du 19 novembre, au lieu de juin. L'anomalie 2 de la V1 est levée.

## Sri Lanka, Maldives, Bahreïn, Kazakhstan

- **Sri Lanka (`sri-lanka`) et Maldives (`maldives`)** sont créés, zone Indo-Pacifique, avec :
  - une fiche de l'ancien modèle : `lib/countries/sri-lanka.ts` et `maldives.ts`, contenu de démonstration comme Bahreïn ;
  - une configuration de carte, avec l'Inde et l'autre pays comme voisins ;
  - les listes de zone régénérées.
- **Contours**, tous deux tirés de Natural Earth, domaine public, usage commercial libre :
  - **Maldives** : contour en 10 m, 176 îlots, couvrant tout l'archipel de -0,7° à 7,1° de latitude ;
  - **Sri Lanka** : contour remplacé par celui en 50 m, car le précédent n'avait que 11 sommets et ne ressemblait pas à l'île.
  - Pour les deux pays, le polygone principal est placé en premier pour que l'étiquette tombe au bon endroit.
- `LKA.json` et `MDV.json` sont importés tels que livrés, en `draft`. Leurs séries Banque mondiale sont générées.
- **Bahreïn et Kazakhstan** : rien à créer. Ils ont été ajoutés le 22/12 avec le lot 04 et sont déjà dans `main` : fiche, carte, zone, contour de Bahreïn. Contrôlés à nouveau : smoke 6/6 onglets.

## Anomalies résiduelles (à traiter avant publication)

1. **Sri Lanka : la tuile n'est pas le WEO.** Elle affiche 97,6 % (rapport du programme FMI), alors que le WEO d'octobre donne 95,2 %. Les sept autres pays suivent la règle « tuile = WEO ». Il faut choisir : aligner, ou garder et le dire dans le libellé.
2. **Écarts calculés entre périmètres différents.** Le moteur affiche un écart quand l'unité, la période et le territoire sont identiques. Au **Laos**, « dette publique et garantie » et « dette brute des administrations » portent le même territoire, d'où « -5,14 % » entre deux notions différentes. C'est à corriger dans la fiche : préciser `geographicScope` ou le périmètre. À noter aussi : l'écart est relatif (en %), pas en points.
3. **Sources de la dette : des relais en premier.** Les sources sont des agrégateurs (Global Debt Tracker, World Economy, EveryDebtClock, Narwhal API, State Integrity, WorldMarketStats). La source primaire est désormais contrôlée : remplacer ces relais par l'API ou la page DataMapper du FMI avant publication.
4. **Nature « Déclaration officielle » pour des projections.** Le schéma n'a pas de nature « projection ». Le défaut, déjà signalé en V1, reste à trancher dans le schéma.
5. **Identifiants réutilisés.** Pour l’Allemagne, la Corée, le Laos, le Myanmar et la Thaïlande, l'identifiant de l'ancienne observation de dette porte maintenant la valeur du WEO, et la mesure d'origine a reçu un nouvel identifiant. C'est conforme à la note, mais les liens ou annotations externes qui visaient l'ancien identifiant changent de sens.
6. **Adresses des sources (contrôle fait sur le PC le 22/12 après-midi).** `approche:import --replace --check-links` : **0 erreur** pour les 10 pays. Sur 215 sources, **13 adresses distinctes à vérifier** (32 mentions, car certaines se répètent d'une fiche à l'autre), dont une seule vraiment morte :
   - **Morte (404)** : accord SAARC sur la double imposition, cité par le Sri Lanka et les Maldives (`saarc-sec.org/...file#page=1`) : à remplacer.
   - **Bloquées par le site (403, protection anti-robot, pas forcément mortes)** : Interpol (même page dans les 10 fiches), Conseil de l'UE (3 pages), OCDE, OSCE, Gouvernement thaïlandais (2 pages), lankabusinessonline (rapport FMI, Sri Lanka). À ouvrir à la main ; je ne contourne pas ces blocages.
   - **Sans réponse** : UNESCO (PDF, 3), bureau de la présidence du Myanmar (délai dépassé).
   - **Trop de requêtes (429)** : worldmarketstats (relais de dette, Mongolie), déjà signalé en anomalie 3.
   Les sources lues seulement par extrait (anomalie 4 de la V1) ne sont pas réglées par ce contrôle : à revoir avec GPT.
7. **Supervision.** `public/data/borders/MDV.json` (contours précis de la Supervision) ne contient que l'île de Malé. Ce fichier n'a pas été modifié ; il sert à la Supervision, pas aux fiches.
8. **Inchangé depuis la V1** : libellés et gabarit (anomalie 6), écarts entre séries Banque mondiale et FMI (anomalie 7), avertissements `[libellés]` et `[topic]` de l'import. Ils sont consignés dans [CORRECTIONS_TRANSVERSALES_APPROCHE.md](CORRECTIONS_TRANSVERSALES_APPROCHE.md), à traiter à la fin du chantier Approche, pas fiche par fiche.

## Provenance et contrôle final (22/12, après-midi)

- Refait sur le PC : `approche:validate` ×10 (215 sources, 304 observations, 4 en attente : chiffres de la note retrouvés), `tsc` propre, **912 tests sur 912** (`npx tsx --test tests/*.test.ts`), `approche:smoke` sur 12 pays (les 10 du lot, plus Bahreïn et Kazakhstan) : 6 onglets en 200 et tous les libellés retrouvés, tuile de dette lue sur le rendu pour DEU, GBR, KOR, LAO, LKA, MDV, cartes du Sri Lanka et des Maldives vues à l'écran.
- **L'archive V1.1 n'est plus sur le disque** (seul `EQUINOXE_APPROCHE_LOT_05_V1.zip` est dans Téléchargements). La comparaison SHA-256 du manifeste a été faite à l'intégration (tableau ci-dessus) ; elle n'a pas pu être rejouée ici. Pour la refaire : redéposer l'archive.

## Fichiers modifiés

`data/approche/` (10 fiches, plus `LKA.worldbank.json` et `MDV.worldbank.json`), `lib/approche/registry.generated.ts`, `lib/countries/index.ts`, `lib/countries/sri-lanka.ts`, `lib/countries/maldives.ts`, `lib/countryGeoConfig.ts`, `lib/zoneCountries.ts`, `public/data/world-countries.geo.json` (MDV ajouté, LKA remplacé), `tests/approche-import.test.ts`, ce rapport.
