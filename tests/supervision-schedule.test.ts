import assert from "node:assert/strict";
import test from "node:test";
import { isAuthorizedCron } from "../lib/cronAuth";
import { readFileSync } from "node:fs";
import { DEFAULT_TIME_BUDGET_MS, HARD_LIMIT_MS, SCHEDULED_MIN_INTERVAL_MINUTES, collectingStates, orderByStaleness, type Candidate } from "../lib/supervision/collect/schedule";

const c = (id: string, lastCollectedAt: string | null): Candidate => ({ id, ownerId: "o", lastCollectedAt });

test("ordre de passage : les Supervisions jamais collectées d'abord, puis les moins récemment collectées", () => {
  const ordered = orderByStaleness([c("recent", "2026-11-10T11:00:00Z"), c("jamais-b", null), c("ancienne", "2026-11-08T06:00:00Z"), c("jamais-a", null), c("milieu", "2026-11-10T01:00:00Z")]);
  assert.deepEqual(ordered.map((entry) => entry.id), ["jamais-a", "jamais-b", "ancienne", "milieu", "recent"]);
});

test("ordre de passage : déterministe, et la liste d'origine n'est pas modifiée", () => {
  const input = [c("b", "2026-11-10T01:00:00Z"), c("a", "2026-11-10T01:00:00Z")];
  const copy = [...input];
  assert.deepEqual(orderByStaleness(input).map((entry) => entry.id), ["a", "b"], "à égalité, l'identifiant départage");
  assert.deepEqual(input, copy);
  assert.deepEqual(orderByStaleness([]), []);
});

test("états qui collectent : seulement l'initialisation et l'activité (brouillon, pause, erreur, lecture seule, suppression : non)", () => {
  assert.deepEqual([...collectingStates()].sort(), ["active", "initializing"]);
});

test("écart minimal programmé : 3 heures, donc compatible avec trois passages par jour malgré la dérive de ±59 minutes de Vercel (Hobby)", () => {
  assert.equal(SCHEDULED_MIN_INTERVAL_MINUTES, 180);
  // Trois entrées à 6 h, 12 h et 18 h : l'écart le plus court possible est 6 h − 2 × 59 min ≈ 4 h 02 > 3 h : aucun passage n'est refusé à tort.
  assert.ok(6 * 60 - 2 * 59 > SCHEDULED_MIN_INTERVAL_MINUTES);
});

test("trois passages par jour (06:00, 12:00, 17:00 UTC) : le plus court écart possible reste au-dessus de l'écart minimal", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
  const hours = crons.filter((cron) => cron.path.startsWith("/api/cron/supervision-collect")).map((cron) => Number(cron.schedule.split(" ")[1])).sort((a, b) => a - b);
  assert.deepEqual(hours, [6, 6, 6, 12, 12, 12, 17, 17, 17]);
  // Hobby : un passage part entre l'heure indiquée et 59 minutes après ; le cas le pire est un passage tardif suivi d'un passage à l'heure.
  const slots = [...new Set(hours)];
  const gaps = slots.map((hour, index) => (index === 0 ? 24 - slots[slots.length - 1] + hour : hour - slots[index - 1]) * 60 - 59);
  for (const gap of gaps) assert.ok(gap > SCHEDULED_MIN_INTERVAL_MINUTES, `écart de ${gap} min`);
  // Chaque entrée a sa route, avec sa propre part (1, 2 ou 3) et la garde commune.
  for (const cron of crons.filter((entry) => entry.path.startsWith("/api/cron/supervision-collect"))) {
    const source = readFileSync(`app${cron.path}/route.ts`, "utf8");
    const part = Number(/-(\d)$/.exec(cron.path)?.[1] ?? 1) - 1;
    assert.ok(source.includes(`scheduledCollect(request, ${part})`), cron.path);
    assert.ok(source.includes("maxDuration = 60"), cron.path);
  }
});

test("une exécution programmée tient dans les 60 s : on ne démarre plus de veille tard, et chacune se resserre sur la fin imposée", () => {
  assert.ok(DEFAULT_TIME_BUDGET_MS + 30_000 <= HARD_LIMIT_MS, "une veille démarrée à la dernière minute a encore au moins 30 s");
  assert.ok(HARD_LIMIT_MS < 60_000);
});

test("la route programmée est refusée sans secret, ou avec un mauvais secret (même garde que les autres tâches planifiées)", () => {
  assert.equal(isAuthorizedCron(null, "secret"), false);
  assert.equal(isAuthorizedCron("Bearer autre", "secret"), false);
  assert.equal(isAuthorizedCron("Bearer secret", undefined), false, "secret non configuré : tout est refusé");
  assert.equal(isAuthorizedCron("Bearer secret", "secret"), true);
});

test("chaque veille revient à une tâche et une seule ; avec 3 veilles, chacune la sienne", async () => {
  const { inSlot, SCHEDULED_SLOTS } = await import("../lib/supervision/collect/schedule");
  for (const count of [2, 3, 7]) {
    const rows = Array.from({ length: count }, (_, i) => ({ id: "w" + i }));
    const parts = Array.from({ length: SCHEDULED_SLOTS }, (_, index) => inSlot(rows, { index, count: SCHEDULED_SLOTS }));
    assert.deepEqual(parts.flat().map((row) => row.id).sort(), rows.map((row) => row.id));
    if (count === 3) assert.deepEqual(parts.map((part) => part.length), [1, 1, 1]);
  }
});
