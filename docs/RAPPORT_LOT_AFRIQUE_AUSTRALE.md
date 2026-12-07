# Lot Afrique australe V1 : rapport d'intégration

**Date :** 7 décembre 2026
**Archive :** `EQUINOXE_APPROCHE_LOT_10_PAYS_AFRIQUE_AUSTRALE_V1.zip` (datée du 14 novembre 2026)
**Pays :** BWA, LSO, MDG, MOZ, MWI, NAM, SWZ, ZAF, ZMB, ZWE
**Branche :** `approche-afrique-australe`, créée depuis `main`. **Fiches en `draft`, rien n'est fusionné ni publié.**

## 1. Résultat technique

| Contrôle | Résultat |
|---|---|
| Empreintes SHA-256 | 10 / 10 conformes |
| Zod, références, licences, enregistrement sur le site | 0 erreur |
| Import | fichiers identiques à l'archive, `publication: "draft"` |
| Séries Banque mondiale | récupérées pour les 10 pays, aucune collision |
| Six onglets × dix pays | 60 / 60 répondent, smoke test réussi |
| Rendu texte par texte | tout s'affiche, sauf la sécurité intérieure de ZAF et MOZ (défaut moteur connu) |
| TypeScript | 0 erreur |
| ESLint | 1 erreur préexistante (`tests/approche.test.ts:468`) |
| Tests | 594 / 594 |
| Adresses des sources | 46 répondent sur 58 |

## 2. À régler avant publication

### Visible pour le public

1. **Zimbabwe, tuile Inflation : « 104,7 % (2022) ».** C'est la dernière valeur de la série automatique Banque mondiale. La fiche donne 2,9 % (août 2026, monnaie locale) dans un panneau à part. Un lecteur pressé retiendra 104,7 %.
2. **Eswatini, tuile Inflation : valeur de 2019**, même cause.
3. **Namibie, chômage : 19,3 % dans la tuile, 36,9 % dans la fiche.** Les définitions diffèrent ; la fiche doit le dire clairement.
4. **Onglet Défense et sécurité vide pour les dix pays** : huit fiches n'ont aucun contenu, et les deux autres (ZAF, MOZ) sont touchées par le défaut moteur.
5. **Tuile « Premier ministre : Donnée non disponible »** pour ZAF, NAM, BWA, ZWE, ZMB, MOZ et MWI.
6. **Namibie et Mozambique ont, à ma connaissance, un Premier ministre** qui ne figure pas dans la fiche (`politics.head_of_government`). Non vérifié sur source : à confirmer par GPT.

### Éditorial (à renvoyer à GPT)

- **Identité incomplète :** monnaie et langue manquent pour BWA, ZMB, MWI, SWZ ; langue pour ZWE.
- **Fraîcheur :** `lastCheckedAt` au 14 novembre. Dirigeants, élections et crises à recontrôler.
- **`topic` à ajouter** sur les valeurs annuelles comparables (populations, croissance et inflation 2025, superficie NAM). Pas sur les valeurs mensuelles, trimestrielles ou projetées.
- **Chronologie :** un seul repère pour la plupart des pays.
- **Sources datées :** 13 sur 58 ; aucune pour BWA, NAM et SWZ.
- **Libellés à harmoniser :** « Chef de l'État », « Langue(s) officielle(s) », « Monnaie », « Capitale ».
- **Relations :** toutes de type coopération ; plusieurs reposent sur les seuls traités SADC/SACU (la notice le dit).

## 3. Adresses à ouvrir à la main

| Pays | Adresse | Motif |
|---|---|---|
| BWA | gov.bw/leadership ; gov.bw/about-our-country | pas de réponse ; certificat expiré |
| BWA, NAM | unece.org (feuille de route, PDF) | 403 |
| MOZ | afdb.org (Nacala) ; ine.gov.mz (annuaire 2024) | 403 ; certificat |
| NAM | op.gov.na/president | certificat |
| SWZ | parliament.gov.sz/about/pm ; dfat.gov.au | pas de réponse |
| ZMB | mofaic.gov.zm ; sh.gov.zm | pas de réponse ; certificat |
| ZWE | zimfa.gov.zw | certificat auto-signé |
