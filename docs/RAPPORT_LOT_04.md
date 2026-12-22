# Rapport d'intégration — Approche, lot 04 V1 (22/12/2026)

Archive `EQUINOXE_APPROCHE_LOT_04_V1.zip` + `NOTE_LOT_04.md`. Dix fiches livrées, **huit intégrées en `draft`**, deux refusées par le contrôle d'enregistrement. Aucun lot antérieur n'est modifié (seuls changent le registre généré et les seize fichiers nouveaux).

## Intégré (draft) : ARM, AZE, CYP, GEO, JPN, KWT, PRK, TUR

- Empreintes SHA-256 du manifeste : 10 sur 10 conformes ; fichiers enregistrés identiques octet pour octet à l'archive.
- `approche:import` : 0 erreur pour ces huit fiches (5 à 7 avertissements chacune), séries Banque mondiale générées, 0 collision.
- `approche:validate` sur chaque fiche : valide. `approche:contract` : aucun changement du contrat. `tsc` propre, 909 tests passent.
- `approche:smoke` (serveur local avec la préversion des brouillons) : 8 fiches × 6 onglets répondent 200, tous les libellés d'observations retrouvés dans les pages.
- Publication : `draft` pour les huit. Le bandeau « livraison documentaire en attente de relecture… Ne pas diffuser » s'affiche ; en production elles ne sont pas servies.

## Bahreïn (BHR) et Kazakhstan (KAZ) : refusés, puis ajoutés avec l'accord de Nicolas (22/12/2026)

L'import refusait ces deux pays : ni fiche « ancien modèle » (`lib/countries/`) ni configuration de carte (`lib/countryGeoConfig.ts`). Après accord, ajoutés : `lib/countries/bahrein.ts` et `kazakhstan.ts` (contenu de démonstration, comme les autres), configuration de carte, listes de zone régénérées (Bahreïn : Moyen-Orient ; Kazakhstan : Indo-Pacifique), et le **contour de Bahreïn** (Natural Earth 50 m, domaine public, absent du fond de carte ; celui du Kazakhstan existait). `BHR.json` et `KAZ.json` importés tels que livrés (identiques à l'archive), `draft`, 0 erreur, séries Banque mondiale générées, 6 onglets × 2 contrôlés, carte de Bahreïn vérifiée visuellement.

## Audit contradictoire

### Vérifié et conforme
- **Projections FMI** (croissance 2025-2027, inflation, solde courant, chômage, dette WEO) : chaque valeur des fiches a été recoupée avec l'API publique DataMapper du FMI : **toutes identiques**, y compris le Koweït à -16,7 % (2026) puis +17,1 % (2027).
- **Observations en attente (PRK, 5)** : aucune valeur affichée, mention « À vérifier sur la source officielle » ; la tuile croissance reste « Donnée non disponible » ; l'estimation de la Banque de Corée (3,5 %) est présentée comme « estimation externe ».
- **Chefs de gouvernement** : TUR et CYP n'ont aucune tuile « Chef du gouvernement » (régimes présidentiels). Les autres pays affichent un chef du gouvernement ; aucun nom ne contredit les affirmations de la même fiche.
- **Appartenances** : Chypre sans badge Schengen (cadre « Schengen » expliqué), Azerbaïdjan observateur OMC sans badge de membre.
- **Libellés de projection** : « prévision FMI », « estimation », « scénario conditionnel ; non réalisée » présents dans les volets « Autres sources ».
- **Jalons** : aucun daté après le 22/12/2026 ; aucun élément de module sans source ; SWOT cohérents avec leurs titres.
- **TRIPP** : le paraphe de 2025 et la déclaration de 2026 sont distingués d'un traité en vigueur et d'un corridor ouvert (ARM, AZE, TUR).

### Anomalies à corriger par l'auteur des fiches (non bloquantes, fiches en draft)
1. **Sources « vérifiées » non ouvertes** : la note de livraison admet ~22 références lues par extrait indexé (tableaux dynamiques du FMI, pages officielles), alors que les observations portent `verified` et `accessedAt` au 22/12. Les valeurs du FMI ont été recoupées ci-dessus ; les pages officielles (présidences, ministères) restent à vérifier à la main.
2. **Adresses mortes ou fragiles** : KWT, rapport FMI 26/52 (adresse interne `_next/data/<hash>` en 404 : à remplacer par le PDF) ; PRK, page FAO (404) ; TUR, tccb.gov.tr (aucune réponse) et source du Conseil des ministres ; UNESCO `node/66561` (ARM, GEO, PRK, coupure) ; CYP, manuel MFA (délai). 403 « blocked » (Interpol, OSCE, Consilium, OCDE, MOFA Japon) : sites qui refusent les robots, à vérifier à la main.
3. **Adresses du FMI qui visent un autre pays** : les tableaux WEO sont ouverts sur `GMB`, `ARE`, `AGO` (ou `WEOWORLD/KAZ/KGZ` pour la Corée du Nord) : le lecteur arrive sur la table d'un autre pays.
4. **Sources faibles ou indirectes** : TUR `institutions.g20` appuyée sur un communiqué du Conseil de l'UE sur un voyage au G20 de 2025 ; KWT `institutions.opec` appuyée sur la fiche MEAE ; AZE chef du gouvernement appuyé sur le compte rendu d'un entretien (Asadov–Pezechkian), AZE et GEO chefs d'État sur des comptes rendus de rencontres ; ARM chef du gouvernement appuyé sur la déclaration TRIPP plutôt que sur le décret de nomination du 2 août 2026 (déjà cité par l'affirmation arm-claim-28).
5. **Dettes publiques antérieures au WEO d'octobre** (voulu et signalé dans la méthode, mais à relire) : KWT 24,2 % (Article IV de février) contre 26,6 % au WEO ; CYP 46,3 % (Commission, automne) contre 51,4 % au WEO ; GEO 33,6 % (mai) contre 33,1 % au WEO. L'étiquette « Nature » de la tuile affiche « Déclaration officielle » (le schéma n'a pas de nature « projection »).
6. **Écarts entre séries** : croissance 2025 Banque mondiale contre FMI : CYP 4,8 % contre 3,8 %, GEO 8,4 % contre 7,5 % (présentés sans désigner de « bonne » valeur) ; superficie TUR 780 576 km² (fiche) contre 785 350 (Banque mondiale).
7. **Libellés et gabarit** : `economy.imf_growth_2026` et `2027` portent le même libellé ; libellés des chefs d'État et de gouvernement différents des fiches antérieures (« Chef du gouvernement » contre « Premier ministre ») ; une phrase identique dans ARM et AZE (« Point de départ de la veille… ») ; Koweït : capitale « Koweït (Kuwait City) » ; `geography.area.diplomatie` sans `topic` (s'affiche dans un panneau séparé) ; valeur 2023 pour la part du pétrole dans les exportations du Koweït (KWT).
8. **Vues absentes** : aucune des huit fiches n'a de vulnérabilités, ni de « forces et défis » ni d'« opportunités et risques » dans les modules (couverture 76 à 82 %).
9. **À recouper** : résolution 2815 du Conseil de sécurité (UNFICYP, CYP) et prorogation de l'EUMM du 3 décembre 2026 (GEO) : événements récents dont je n'ai pas pu relire la source.
