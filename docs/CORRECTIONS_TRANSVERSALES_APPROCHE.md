# Approche : corrections transversales (à traiter à la fin du chantier)

Liste tenue au fil des lots. Ces points reviennent à l'identique dans presque toutes les fiches : on les corrige **une fois, pour toutes les fiches**, à la fin du chantier Approche, et non fiche par fiche. Aucun ne bloque l'import (ce sont des avertissements, pas des erreurs). Dernière mise à jour : lot 05 V1.1 (22/12/2026).

## 1. Libellés non uniformes

Les mêmes clés portent des libellés différents d'un lot ou d'un pays à l'autre. Il faut choisir **un libellé par clé** et l'appliquer partout.

| Clé | Libellés rencontrés (exemples) | Fréquence (lot 05) |
|---|---|---|
| `identity.capital` | « Capitale » / « Capitale administrative » / « Capitales » | 10 fiches sur 10 |
| `identity.language` | « Langue(s) » / « Langue(s) officielle(s) » | 10 sur 10 |
| `identity.currency` | « Monnaie » / « Monnaies ayant cours légal » | 10 sur 10 |
| `politics.head_of_state` | « Chef de l'État » / « Président » | 10 sur 10 |
| `politics.head_of_government` | « Chef du gouvernement » / « Premier ministre » / « Chef du gouvernement unifié » | 8 sur 10 |
| `institutions.un_membership` | « Organisation des Nations unies » / « Membre des Nations unies » | 10 sur 10 |
| `institutions.nato`, `oecd`, `osce`, `commonwealth`, `apec` | nom complet de l'organisation / « Membre de … » / « État participant de … » | 2 à 3 fiches chacune |
| `economy.imf_growth_2026` et `2027` | même libellé (« Croissance réelle, projection FMI ») pour deux clés | 10 sur 10 |

Décision à prendre : forme « nom de l'organisation » ou forme « Membre de … », et nom de la fonction (« Président » ou « Chef de l'État »).

## 2. Projections

- **Nature « Déclaration officielle » pour des projections.** Le schéma n'a pas de nature « projection » ; les prévisions du FMI et des institutions sont rangées en « déclaration officielle ». À trancher : ajouter une nature « projection » au schéma, ou garder et le dire dans le libellé.
- **Deux clés pour deux années** (`..._2026`, `..._2027`) avec le même libellé : à distinguer par l'année dans le libellé.
- **Règle « tuile = WEO ».** La tuile affiche la valeur du FMI (WEO, dernier millésime), les autres mesures vont dans « Autres sources ». Écart connu : Sri Lanka, où la tuile montre le chiffre du programme FMI (97,6 %) et non le WEO (95,2 %). À rendre uniforme ou à expliquer dans le libellé.
- **Écart affiché entre deux mesures.** Le moteur le calcule en pourcentage relatif, pas en points, et même entre deux notions de dette qui portent le même territoire (Laos : « dette publique et garantie » contre « dette brute des administrations », −5,14 %). À corriger côté fiche (préciser le périmètre) ou côté moteur (afficher des points).
- **Projections datées d'avant le dernier WEO.** Plusieurs dettes sont antérieures au millésime d'octobre 2026 (KOR, LAO, MMR, THA, DEU en V1) : prévoir une date de référence visible.

## 3. Gabarit

- **Topic qui ne regroupe pas d'indicateurs comparables** : `current_account` (10 fiches), `unemployment` (4), `debt` (4). Un topic doit réunir plusieurs mesures de même grandeur ou reprendre celui d'une tuile. À retirer ou à renommer (`public_debt` pour la dette, qui est celui de la tuile).
- **Superficie** : `geography.area.*` peut doubler la tuile « Superficie » (11 occurrences) ; ajouter le topic `area` pour la ranger dans « Autres sources ».
- **Contenu minimal manquant** : le bloc « Vulnérabilités » est vide (0 sur 3 attendus) dans les 10 fiches.
- **Dette : sources relais.** Les sources de dette sont des agrégateurs (Global Debt Tracker, World Economy, EveryDebtClock, WorldMarketStats…). À remplacer par l'API ou la page DataMapper du FMI.
- **Identifiants réutilisés.** Dans l'Allemagne, la Corée, le Laos, le Myanmar et la Thaïlande, l'ancien identifiant de la dette porte maintenant la valeur du WEO. Tout lien ou annotation externe qui visait l'ancien identifiant change de sens.

## 4. Sources et réutilisation

- **« citation_only » partout** : 215 sources du lot sans licence lue ; seul un fait cité avec attribution est permis. À revoir avant tout lancement commercial.
- **Sources datées** : très peu de sources portent une date de publication (3 sur 24 pour l'Allemagne). 
- **Affirmations recoupées** : seulement 2 sur 5 par fiche reposent sur au moins deux sources.
- **Sources lues par extrait** (17 références en V1 pour le lot 05) mais marquées « vérifiées » : définir ce que « vérifiée » veut dire.
- **Pages bloquées ou mortes** (contrôle du 22/12) : Interpol, Conseil de l'UE, OCDE, OSCE, gouvernement thaïlandais, lankabusinessonline en 403 (blocage anti-robot, à ouvrir à la main) ; accord SAARC en 404 (à remplacer) ; UNESCO et présidence du Myanmar sans réponse ; worldmarketstats en 429.

## 5. Hors fiches (pour mémoire)

- `public/data/borders/MDV.json` (contours précis de la Supervision) ne contient que l'île de Malé. Sert à la Supervision, pas aux fiches Approche.
- Fiches « ancien modèle » (`lib/countries/*.ts`) de Bahreïn, Kazakhstan, Sri Lanka et Maldives : contenu de démonstration, à remplacer par le contenu de la fiche Approche ou à retirer le jour où l'ancien modèle disparaît.

## 6. Publication du 23/12/2026

Les 50 fiches en brouillon (lots 01, 02, 04, 05 et Afrique australe) sont publiées sur ordre de Nicolas : seul le champ `publication` change, 88 fiches servies. Les défauts ci-dessus restent à corriger. En priorité :

- **Moldavie** : `politics.head_of_government` est en attente (« À vérifier »). La presse donne Vasile Tofan, investi en juillet 2026 : à sourcer sur gov.md.
- **Sri Lanka et Maldives** : lien SAARC mort (404).
- **Sri Lanka** : dette du programme FMI (97,6 %) au lieu du WEO (95,2 %).
- **Laos** : écart calculé entre deux notions de dette différentes.
