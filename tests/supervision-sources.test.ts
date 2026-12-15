process.env.EQUINOXE_FAKE_DB = "1";

import assert from "node:assert/strict";
import test from "node:test";
import { parseFeedXml } from "../lib/rss";
import { feedLinksOf } from "../lib/supervision/collect/sources";
import { MAX_SOURCES, hostProblem, isPrivateAddress, parseSource, sourceLabel, telegramItems } from "../lib/supervision/collect/sourceInput";
import { applyScopeEdit, editOf, isUnchanged, validateScopeEdit } from "../lib/supervision/core/scopeEdit";
import type { ScopeSnapshot } from "../lib/supervision/core/majorChange";

const snapshot: ScopeSnapshot = {
  scope: { primaryZone: { kind: "countries", codes: ["BEN"] }, objective: "securite", countries: ["BEN"], sources: [], keywords: [], entities: [] },
  estimate: { volumePerMonth: null, volumeConfidence: "unknown", aiCostUsdPerMonth: null, costConfidence: "unknown" },
};

test("sources : chaînes Telegram sous toutes leurs formes, invitations privées refusées", () => {
  for (const text of ["https://t.me/afriqueintel", "t.me/s/afriqueintel", "@afriqueintel", "http://telegram.me/afriqueintel/1234", "https://t.me/s/afriqueintel?before=10"]) {
    assert.deepEqual(parseSource(text), { ok: true, kind: "telegram", url: "https://t.me/s/afriqueintel", handle: "afriqueintel" }, text);
  }
  for (const text of ["https://t.me/+AbCdEf123", "https://t.me/joinchat/xyz", "https://t.me/ab", "@a b"]) assert.equal(parseSource(text).ok, false, text);
  assert.equal(sourceLabel("https://t.me/s/afriqueintel"), "Telegram · afriqueintel");
});

test("sources : sites et flux ; le réseau interne n'est jamais lu", () => {
  assert.deepEqual(parseSource("lemonde.fr/afrique/rss_full.xml"), { ok: true, kind: "feed", url: "https://lemonde.fr/afrique/rss_full.xml" });
  assert.equal((parseSource("https://www.rfi.fr/fr/afrique/#haut") as { url: string }).url, "https://www.rfi.fr/fr/afrique/");
  assert.equal(sourceLabel("https://www.rfi.fr/fr/afrique/"), "rfi.fr/fr/afrique");
  for (const text of ["http://localhost/feed", "http://127.0.0.1/rss", "http://192.168.1.10/rss", "http://10.0.0.5", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://2130706433/", "https://user:pass@exemple.fr/rss", "https://exemple.fr:8080/rss", "ftp://exemple.fr/rss", "https://intranet/feed", "https://serveur.local/rss", "file:///etc/passwd", "", "   "]) {
    assert.equal(parseSource(text).ok, false, `${text} doit être refusé`);
  }
  assert.ok(isPrivateAddress("10.1.2.3") && isPrivateAddress("::1") && isPrivateAddress("fd00::1") && isPrivateAddress("::ffff:127.0.0.1"));
  assert.equal(isPrivateAddress("93.184.216.34"), false);
  assert.equal(hostProblem(new URL("https://exemple.fr/")), null);
});

test("sources : flux RSS lu, flux déclaré par une page retrouvé", () => {
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel><item><title>Bénin : un budget voté</title><link>https://exemple.bj/a</link><pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate><description>Le Parlement a voté.</description></item></channel></rss>`;
  assert.deepEqual(parseFeedXml(rss)?.map((item) => item.title), ["Bénin : un budget voté"]);
  assert.equal(parseFeedXml("<html><body>pas un flux</body></html>"), null);
  assert.equal(parseFeedXml("pas du xml"), null);
  const html = `<head><link rel="alternate" type="application/rss+xml" href="/flux.xml"><link rel="stylesheet" href="x.css"><link rel='alternate' type='application/atom+xml' href='https://exemple.bj/atom?a=1&amp;b=2'></head>`;
  assert.deepEqual(feedLinksOf(html, "https://exemple.bj/accueil"), ["https://exemple.bj/flux.xml", "https://exemple.bj/atom?a=1&b=2"]);
});

test("sources : un message Telegram devient un élément de flux, sans rien inventer", () => {
  const items = telegramItems([
    { channel: "afriqueintel", url: "https://t.me/afriqueintel/10", text: "🔴\nAttaque contre un poste militaire près de Kandi\nBilan provisoire de 3 soldats tués.", imageUrl: null, publishedAt: "2026-12-14T08:00:00.000Z" },
    { channel: "afriqueintel", url: "https://t.me/afriqueintel/11", text: "   ", imageUrl: null, publishedAt: null },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Attaque contre un poste militaire près de Kandi");
  assert.equal(items[0].domain, "t.me/afriqueintel");
  assert.ok(items[0].excerpt.includes("Bilan provisoire"));
});

test("périmètre : les sources se valident, se dédoublonnent, se plafonnent et s'enregistrent", () => {
  const ok = validateScopeEdit({ countries: ["BEN"], objective: "securite", keywords: [], entities: [], exclusions: [], sources: ["t.me/afriqueintel", "https://t.me/s/afriqueintel", "rfi.fr/fr/afrique"] });
  assert.ok(ok.ok);
  assert.deepEqual(ok.value.sources, ["https://t.me/s/afriqueintel", "https://rfi.fr/fr/afrique"]);
  const next = applyScopeEdit(snapshot, ok.value);
  assert.deepEqual(next.scope.sources, ok.value.sources);
  assert.equal(isUnchanged(snapshot, ok.value), false);
  assert.equal(isUnchanged(next, ok.value), true);
  // Sans le champ, les sources du périmètre sont conservées.
  const keep = validateScopeEdit({ countries: ["BEN"], objective: "securite", keywords: [], entities: [], exclusions: [] });
  assert.ok(keep.ok && keep.value.sources === undefined);
  assert.deepEqual(applyScopeEdit(next, keep.value).scope.sources, next.scope.sources);
  assert.deepEqual(editOf(next).sources, ok.value.sources);
  const bad = validateScopeEdit({ countries: ["BEN"], objective: "securite", sources: ["http://localhost/rss"] });
  assert.ok(!bad.ok && bad.errors.some((line) => line.includes("localhost")));
  const tooMany = validateScopeEdit({ countries: ["BEN"], objective: "securite", sources: Array.from({ length: MAX_SOURCES + 1 }, (_, i) => `site${i}.fr`) });
  assert.ok(!tooMany.ok && tooMany.errors.some((line) => line.includes(String(MAX_SOURCES))));
});
