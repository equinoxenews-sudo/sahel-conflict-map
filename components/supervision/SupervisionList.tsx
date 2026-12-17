"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { COUNTRY_CODES } from "@/lib/countryCodes";
import { OBJECTIVES, NAME_MAX, NAME_MIN } from "@/lib/supervision/core/scope";
import { TERMS_MAX, TERM_MAX, TERM_MIN } from "@/lib/supervision/core/scopeEdit";
import { MAX_SOURCES } from "@/lib/supervision/collect/sourceInput";
import { BRIEF_MAX, BRIEF_MIN, type Suggestions, type VerifiedSource } from "@/lib/supervision/suggest/suggestTypes";
import { ObjectiveChoice, SourcesEditor, TagEditor } from "./ScopePanel";
import SupervisionCard, { type SupervisionItem } from "./SupervisionCard";
import { useSupervisionCovers } from "./useCovers";
import { useSupervisionSummaries } from "./useSummaries";
import styles from "./Supervision.module.css";

export const STATE_LABELS: Record<string, string> = {
  draft: "Brouillon",
  initializing: "Initialisation",
  active: "Active",
  paused: "En pause",
  error: "Erreur",
  read_only_grace: "Lecture seule",
  pending_deletion: "Suppression en cours",
  deleted: "Supprimée",
};

interface ListResponse {
  supervisions: SupervisionItem[];
  access: { plan: string; mode: string; activeLimit: number; pausedLimit: number; creditLimit: number | null };
}

export default function SupervisionList() {
  const router = useRouter();
  const [data, setData] = useState<ListResponse | null>(null);
  const { covers, setCover } = useSupervisionCovers();
  const summaries = useSupervisionSummaries();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [country, setCountry] = useState("BEN");
  const [objectives, setObjectives] = useState<string[]>(["securite"]);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Création assistée : le texte libre de l'utilisateur, ce que l'IA propose, et ce qu'il garde.
  const [brief, setBrief] = useState("");
  const [keywords, setKeywords] = useState<string[]>([]);
  const [entities, setEntities] = useState<string[]>([]);
  const [exclusions, setExclusions] = useState<string[]>([]);
  const [alertBrief, setAlertBrief] = useState("");
  const [sources, setSources] = useState<string[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestNote, setSuggestNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const union = (current: string[], added: string[]) => [...current, ...added.filter((entry) => !current.some((known) => known.toLocaleLowerCase("fr-FR") === entry.toLocaleLowerCase("fr-FR")))];

  async function suggest() {
    setSuggesting(true);
    setSuggestNote(null);
    try {
      const response = await fetch("/api/supervision/suggest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief, country, objectives }) });
      const body = (await response.json().catch(() => ({}))) as { suggestions?: Suggestions; sources?: VerifiedSource[]; unverified?: number; code?: string };
      if (!response.ok || !body.suggestions) {
        const messages: Record<string, string> = { no_ai: "L'IA n'est pas activée sur cette installation.", budget: "Plafond de dépense IA du mois atteint : pas de suggestion.", unreadable: "L'IA a répondu de façon illisible : réessaie.", failed: "L'IA n'a pas répondu : réessaie dans un instant.", invalid_input: `Écris au moins ${BRIEF_MIN} caractères sur l'usage de la veille.` };
        setSuggestNote({ tone: "error", text: messages[body.code ?? ""] ?? "Suggestion impossible pour le moment." });
        return;
      }
      setKeywords((current) => union(current, body.suggestions!.keywords).slice(0, TERMS_MAX));
      setEntities((current) => union(current, body.suggestions!.entities).slice(0, TERMS_MAX));
      setExclusions((current) => union(current, body.suggestions!.exclusions).slice(0, TERMS_MAX));
      setSources((current) => union(current, (body.sources ?? []).map((source) => source.url)).slice(0, MAX_SOURCES));
      if (!alertBrief.trim() && body.suggestions.alertBrief) setAlertBrief(body.suggestions.alertBrief);
      const found = body.sources?.length ?? 0;
      setSuggestNote({ tone: "ok", text: `Propositions ajoutées ci-dessous : ${found} source${found > 1 ? "s" : ""} vérifiée${found > 1 ? "s" : ""}${body.unverified ? `, ${body.unverified} proposée${body.unverified > 1 ? "s" : ""} par l'IA écartée${body.unverified > 1 ? "s" : ""} faute d'avoir pu être vérifiée${body.unverified > 1 ? "s" : ""}` : ""}. Retire ce qui ne te convient pas avec ×, ajoute tes propres éléments.` });
    } catch {
      setSuggestNote({ tone: "error", text: "Suggestion impossible : réseau indisponible." });
    } finally {
      setSuggesting(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/supervision", { cache: "no-store" });
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) setError(body.error ?? "Chargement impossible.");
        else setData(body as ListResponse);
      } catch {
        if (!cancelled) setError("Chargement impossible : réseau indisponible.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setCreating(true);
    setFormError(null);
    try {
      const response = await fetch("/api/supervision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, country, objectives, brief, keywords, entities, exclusions, sources, alertBrief }) });
      const body = await response.json();
      if (!response.ok) {
        setFormError(body.code === "draft_limit_reached" ? "Trop de brouillons : ouvre-en un ou supprime-en un avant d'en créer un autre." : (body.errors?.join(" ") ?? body.error ?? "Création impossible."));
        return;
      }
      router.push(`/mon-espace/supervision/${body.id}`);
    } catch {
      setFormError("Création impossible : réseau indisponible.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1>Supervision</h1>
        {data ? (
          <span className={styles.muted}>
            Offre « {data.access.plan} » · {data.access.activeLimit} active{data.access.activeLimit > 1 ? "s" : ""} et {data.access.pausedLimit} en pause maximum
          </span>
        ) : null}
      </div>

      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {!data && !error ? <p className={styles.muted}>Chargement…</p> : null}

      {data ? (
        data.supervisions.length === 0 ? (
          <p className={styles.muted}>Aucune Supervision pour l&apos;instant : crée la première ci-dessous.</p>
        ) : (
          <div className={styles.grid}>
            {data.supervisions.map((item) => (
              <SupervisionCard
                key={item.id}
                item={item}
                cover={covers[item.id]}
                summary={summaries[item.id]}
                onCover={setCover}
                onRenamed={(id, nextName) => setData((current) => (current ? { ...current, supervisions: current.supervisions.map((entry) => (entry.id === id ? { ...entry, name: nextName } : entry)) } : current))}
                onDeleted={(id) => setData((current) => (current ? { ...current, supervisions: current.supervisions.filter((entry) => entry.id !== id) } : current))}
              />
            ))}
          </div>
        )
      ) : null}

      <form className={styles.form} onSubmit={create}>
        <h2>Nouvelle Supervision</h2>
        <p className={styles.muted}>Créée en brouillon, avec un tableau de bord déjà prêt. Active-la pour lancer la première collecte. Tu pourras tout modifier ensuite dans les réglages.</p>
        <label className={styles.field}>
          <span>Nom</span>
          <input value={name} onChange={(event) => setName(event.target.value)} minLength={NAME_MIN} maxLength={NAME_MAX} required placeholder="Ex. Nord Bénin" />
        </label>
        <label className={styles.field}>
          <span>Pays principal</span>
          <select value={country} onChange={(event) => setCountry(event.target.value)}>
            {COUNTRY_CODES.map((entry) => (
              <option key={entry.iso3} value={entry.iso3}>{entry.name}</option>
            ))}
          </select>
        </label>
        <ObjectiveChoice options={OBJECTIVES} selected={objectives} onChange={setObjectives} />
        <label className={styles.field}>
          <span>À quoi sert cette veille ? (écris librement)</span>
          <textarea
            rows={4}
            maxLength={BRIEF_MAX}
            value={brief}
            onChange={(event) => setBrief(event.target.value)}
            placeholder="Ex. Je suis analyste pour une ONG : je veux suivre les menaces sécuritaires dans le nord du pays, les attaques contre les forces de l'ordre, les déplacements de population et les décisions du gouvernement qui les concernent."
          />
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "center" }}>
          <button type="button" className={styles.primary} onClick={() => void suggest()} disabled={suggesting || brief.trim().length < BRIEF_MIN}>
            {suggesting ? "Recherche en cours… (jusqu'à 30 secondes)" : "✨ Suggérer des mots-clés et des médias"}
          </button>
          <span className={styles.muted}>Un appel IA de moins d&apos;un centime. Les médias et chaînes proposés sont vérifiés ; tu peux tout modifier.</span>
        </div>
        {suggestNote ? <p className={suggestNote.tone === "error" ? styles.error : styles.muted} role={suggestNote.tone === "error" ? "alert" : "status"}>{suggestNote.text}</p> : null}
        <TagEditor label="Mots-clés" help="Des termes que les publications doivent citer (en plus du pays). Laisse vide pour utiliser le vocabulaire général de l'objectif." values={keywords} onChange={setKeywords} limits={{ termMin: TERM_MIN, termMax: TERM_MAX, termsMax: TERMS_MAX }} disabled={creating} placeholder="Ex. enlèvement, pipeline (Entrée pour ajouter)" />
        <TagEditor label="Entités (lieux, groupes, personnes)" help="Même effet que les mots-clés, avec plus de poids." values={entities} onChange={setEntities} limits={{ termMin: TERM_MIN, termMax: TERM_MAX, termsMax: TERMS_MAX }} disabled={creating} placeholder="Ex. Boko Haram, Maiduguri" />
        <TagEditor label="Exclusions" help="Une publication qui contient l'un de ces mots est écartée." values={exclusions} onChange={setExclusions} limits={{ termMin: TERM_MIN, termMax: TERM_MAX, termsMax: TERMS_MAX }} disabled={creating} placeholder="Ex. football, mercato" />
        <SourcesEditor values={sources} onChange={setSources} max={MAX_SOURCES} disabled={creating} />
        <label className={styles.field}>
          <span>Qu&apos;est-ce qui doit t&apos;alerter ? (facultatif : sinon ton texte ci-dessus sert de critère)</span>
          <textarea rows={2} maxLength={400} value={alertBrief} onChange={(event) => setAlertBrief(event.target.value)} />
        </label>
        {formError ? <p className={styles.error} role="alert">{formError}</p> : null}
        <button type="submit" className={styles.primary} disabled={creating || name.trim().length < NAME_MIN}>
          {creating ? "Création…" : "Créer et ouvrir le tableau de bord"}
        </button>
      </form>
    </div>
  );
}
