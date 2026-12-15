import { COUNTRY_CODES } from "../../countryCodes";
import { objectivesOf, type ScopeSnapshot } from "./majorChange";
import { MAX_SOURCES, parseSource } from "../collect/sourceInput";
import { readObjectives } from "./scope";

// Supervision V1, Lot 5 : modification du périmètre par l'utilisateur (pays, objectif, mots-clés, entités, exclusions).
// Module PUR et testé : il valide et normalise ce que le navigateur envoie, sans rien supposer. Le serveur reste maître de la décision
// « changement majeur ou non » (majorChange.ts) et de l'enregistrement versionné (store.ts).
//
// Ce que fait chaque liste dans la collecte (voir collect/match.ts) :
//  - mots-clés (poids 2) et entités (poids 3, lieux ou groupes) : dès qu'il y en a, SEULS eux comptent — les termes génériques de
//    l'objectif ne suffisent plus, et la règle « il faut un fait » ne s'applique plus ;
//  - exclusions : une publication qui en contient une est écartée, quoi qu'elle cite d'autre.

export const TERM_MIN = 2;
export const TERM_MAX = 60;
export const TERMS_MAX = 20;
export const COUNTRIES_MAX = 5;
export const ALERT_BRIEF_MAX = 400;

export interface ScopeEdit {
  /** Codes ISO 3 des pays de la zone (au moins un). */
  countries: string[];
  objective: string;
  objectives?: string[];
  keywords: string[];
  entities: string[];
  exclusions: string[];
  alertBrief?: string;
  /** Sources suivies en plus de la recherche générale (adresses enregistrées, voir collect/sourceInput.ts). Absent : on garde celles du périmètre. */
  sources?: string[];
}

export type ScopeEditValidation = { ok: true; value: ScopeEdit } | { ok: false; errors: string[] };

/** Forme comparable d'un terme : minuscules, sans accents, espaces simples (sert à repérer les doublons, pas à l'affichage). */
const comparable = (term: string) => term.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr-FR").replace(/\s+/g, " ").trim();

function cleanTerms(raw: unknown, label: string, errors: string[]): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors.push(`${label} : une liste est attendue.`);
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") {
      errors.push(`${label} : chaque élément doit être un texte.`);
      continue;
    }
    // Caractères de contrôle retirés, espaces regroupés : un terme est une ligne de texte simple.
    const term = entry.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (term.length === 0) continue;
    if (term.length < TERM_MIN || term.length > TERM_MAX) {
      errors.push(`${label} : « ${term.slice(0, 20)}${term.length > 20 ? "…" : ""} » doit faire de ${TERM_MIN} à ${TERM_MAX} caractères.`);
      continue;
    }
    const key = comparable(term);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  if (out.length > TERMS_MAX) errors.push(`${label} : ${TERMS_MAX} éléments au maximum (il y en a ${out.length}).`);
  return out;
}

/** Valide ce que le navigateur envoie pour modifier un périmètre : rien n'est supposé, tout est borné. */
export function validateScopeEdit(raw: unknown): ScopeEditValidation {
  const errors: string[] = [];
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;

  const countries: string[] = [];
  if (!Array.isArray(body.countries)) {
    errors.push("Pays : une liste est attendue.");
  } else {
    for (const entry of body.countries) {
      const code = typeof entry === "string" ? entry.trim().toUpperCase() : "";
      if (!COUNTRY_CODES.some((known) => known.iso3 === code)) errors.push(`Pays inconnu : « ${String(entry).slice(0, 12)} ».`);
      else if (!countries.includes(code)) countries.push(code);
    }
    if (countries.length === 0 && errors.length === 0) errors.push("Choisis au moins un pays.");
    if (countries.length > COUNTRIES_MAX) errors.push(`${COUNTRIES_MAX} pays au maximum.`);
  }

  const objectives = readObjectives(body);
  const objective = objectives[0];
  if (!objective) errors.push("Objectif inconnu.");

  const keywords = cleanTerms(body.keywords, "Mots-clés", errors);
  const entities = cleanTerms(body.entities, "Entités", errors);
  const exclusions = cleanTerms(body.exclusions, "Exclusions", errors);

  const alertBrief = typeof body.alertBrief === "string" ? body.alertBrief.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim() : "";
  if (alertBrief.length > ALERT_BRIEF_MAX) errors.push(`Critère d'alerte : ${ALERT_BRIEF_MAX} caractères au maximum.`);

  let sources: string[] | undefined;
  if (body.sources !== undefined) {
    sources = [];
    if (!Array.isArray(body.sources)) errors.push("Sources : une liste est attendue.");
    else {
      for (const entry of body.sources) {
        const parsed = parseSource(entry);
        if (!parsed.ok) errors.push(`Source « ${String(entry).slice(0, 30)} » : ${parsed.error}`);
        else if (!sources.includes(parsed.url)) sources.push(parsed.url);
      }
      if (sources.length > MAX_SOURCES) errors.push(`Sources : ${MAX_SOURCES} au maximum (il y en a ${sources.length}).`);
    }
  }

  return errors.length > 0 || !objective ? { ok: false, errors } : { ok: true, value: { countries, objective, objectives, keywords, entities, exclusions, alertBrief, ...(sources ? { sources } : {}) } };
}

/** Ce que l'écran affiche d'un périmètre existant (les listes absentes d'anciennes versions valent « vide »). */
export function editOf(snapshot: ScopeSnapshot): ScopeEdit {
  const zone = snapshot.scope.primaryZone;
  return {
    countries: zone.kind === "countries" ? [...zone.codes] : [...snapshot.scope.countries],
    objective: snapshot.scope.objective,
    objectives: [...objectivesOf(snapshot.scope)],
    keywords: [...snapshot.scope.keywords],
    entities: [...snapshot.scope.entities],
    exclusions: [...(snapshot.scope.exclusions ?? [])],
    alertBrief: snapshot.scope.alertBrief ?? "",
    sources: [...(snapshot.scope.sources ?? [])],
  };
}

/** La liste n'est suivie que si elle contient l'objectif principal ; sinon seul celui-ci compte. */
const objectiveList = (edit: ScopeEdit): string[] => (edit.objectives?.includes(edit.objective) ? edit.objectives : [edit.objective]);

/** Périmètre résultant : on remplace ce que l'écran gère, on conserve le reste (sources, estimation de volume et de coût). */
export function applyScopeEdit(current: ScopeSnapshot, edit: ScopeEdit): ScopeSnapshot {
  return {
    scope: {
      ...current.scope,
      primaryZone: { kind: "countries", codes: [...edit.countries] },
      countries: [...edit.countries],
      objective: edit.objective,
      objectives: objectiveList(edit),
      keywords: [...edit.keywords],
      entities: [...edit.entities],
      exclusions: [...edit.exclusions],
      alertBrief: edit.alertBrief ?? current.scope.alertBrief ?? "",
      sources: edit.sources ? [...edit.sources] : current.scope.sources,
    },
    estimate: current.estimate,
  };
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/** Vrai si l'édition ne change rien (même ordre, même graphie) : le serveur n'enregistre alors AUCUNE nouvelle version. */
export function isUnchanged(current: ScopeSnapshot, edit: ScopeEdit): boolean {
  const before = editOf(current);
  return sameList(objectiveList(before), objectiveList(edit)) && sameList(before.countries, edit.countries) && sameList(before.keywords, edit.keywords) && sameList(before.entities, edit.entities) && sameList(before.exclusions, edit.exclusions) && (edit.sources === undefined || sameList(before.sources ?? [], edit.sources)) && (edit.alertBrief === undefined || before.alertBrief === edit.alertBrief);
}
