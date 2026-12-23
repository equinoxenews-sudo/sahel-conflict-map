# Rapport d'intégration — Approche, lot 05 V1 (22/12/2026)

Archive `EQUINOXE_APPROCHE_LOT_05_V1.zip` + `NOTE_LOT_05.md`. Dix fiches livrées, **huit intégrées en `draft`** sur la branche `approche-lot-05` (rien dans `main`, la note du lot l'interdit sans validation expresse), deux refusées par le contrôle d'enregistrement. Aucun lot antérieur n'est modifié.

## Intégré (draft) : KOR, MNG, KHM, LAO, MMR, THA, DEU, GBR

- Manifeste SHA-256 : 10 empreintes sur 10 conformes ; fichiers enregistrés identiques à l'archive.
- `approche:import` : 0 erreur (11 à 15 avertissements), séries Banque mondiale générées. `approche:validate` x8 : valide. Contrat inchangé. `tsc` propre, 910 tests passent.
- `approche:smoke` : 8 fiches × 6 onglets répondent 200, tous les libellés d'observations retrouvés (preuve sur le HTML servi, serveur local avec la préversion des brouillons).

## Refusé : Sri Lanka (LKA) et Maldives (MDV)

Ni fiche « ancien modèle » ni configuration de carte (même cas que Bahreïn et Kazakhstan). **Décision de Nicolas attendue.** Contour : présent pour le Sri Lanka, **absent pour les Maldives** (archipel, Natural Earth 50 m à télécharger).

## Audit contradictoire

### Vérifié et conforme
- **Projections FMI** : 48 valeurs (croissance 2025-2027, inflation, solde courant, chômage, dette WEO) recoupées avec l'API publique du FMI : **identiques**. Les chômages « en attente » du Cambodge, du Laos et du Myanmar sont bien absents du FMI et s'affichent « À vérifier sur la source officielle », sans valeur.
- **Changements de dirigeants** recoupés dans la presse du moment : Andy Burnham Premier ministre depuis le 20/07/2026 ; Han Seong-sook Première ministre (confirmée le 30/06, en fonction au 01/07/2026) ; Saleumxay Kommasith élu Premier ministre du Laos le 05/10/2026 ; Anutin Charnvirakul reconduit le 19-20/03/2026 ; Min Aung Hlaing élu président par le Parlement le 03/04/2026 puis investi le 10/04 ; démission du président mongol Khürelsükh annoncée le 17/11/2026, Sandag Byambatsogt exerçant l'intérim.
- **Affichage** : Myanmar sans tuile « Chef du gouvernement » ; Min Aung Hlaing et Byambatsogt présentés avec leur qualificatif (« statut politique contesté », « exerce provisoirement »). Royaume-Uni sans badge UE, euro ou Schengen. Libellés « prévision / estimation » et « Autres sources » présents.
- **Ratios de dette** : périmètres distincts signalés dans la méthode (Thaïlande dette nationale PDMO de septembre, Royaume-Uni dette brute FMI et non dette nette ONS, Maldives T3 2026, Laos projection de février).

### Anomalies à corriger (non bloquantes, fiches en draft)
1. **Allemagne et Royaume-Uni : tuile « Dette publique » vide** (« Donnée non disponible ») alors que la valeur (64,3 % et 102 %) apparaît dans un panneau séparé « Dette publique — projection » : les clés `economy.debt_gdp_ec_2026` et `economy.debt_gdp_imf_2026` ne sont pas celles que lit la tuile. À corriger côté fiche (clé `economy.public_debt_gdp`, possible puisque ces deux pays n'ont pas de série Eurostat) ou côté moteur.
2. **Mongolie, date du scrutin** : la fiche annonce le 25/02/2027 (MONTSAME) ; une partie de la presse parle de juin 2027. À recouper sur une source officielle avant publication.
3. **Dettes antérieures au WEO d'octobre** (voulu, signalé dans la méthode) : Corée du Sud 46,1 % (WEO 47,3), Laos 75,7 % (WEO 79,8), Myanmar 54,2 % (WEO 53,3), Thaïlande 68,61 % (WEO 67,2), Allemagne 64,3 % (WEO 64,6). L'étiquette « Nature » de la tuile affiche « Déclaration officielle » (le schéma n'a pas de nature « projection »).
4. **Sources « vérifiées » non ouvertes** : la note admet 17 références lues par extrait indexé (ONU, FMI, Banque mondiale, MONTSAME, ASEAN, Auswärtiges Amt, UE…) ; leur statut `verified` n'est donc qu'un contrôle documentaire.
5. **Adresses mortes ou fragiles** : Allemagne, Auswärtiges Amt (400, redirigée) ; Myanmar, président.gov.mm (délai) et PDF de l'UNESCO (coupure). Les 403 « blocked » (Consilium, OCDE…) sont des sites qui refusent les robots : à vérifier à la main.
6. **Libellés et gabarit** : mêmes avertissements que le lot 04 (« Chef du gouvernement » contre « Premier ministre », libellés de projection identiques d'une année à l'autre, `geography.area.diplomatie` sans `topic`).
7. **Écarts entre séries** : croissance 2025 Banque mondiale contre FMI très proche partout (écart d'au plus 0,1 point) ; Laos 2026 FMI 4,5 % contre Banque mondiale 4,1 %, Myanmar 1 %/23 % (Banque mondiale) contre 2 %/20 % (FMI), présentés sans « bonne » valeur.
