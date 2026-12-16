import assert from "node:assert/strict";
import test from "node:test";
import { parseTranslation, translationPrompt } from "../lib/supervision/translate/translate";

const items = [{ title: "At least 166 killed <b>", excerpt: null }, { title: "Attack", excerpt: "Gunmen raided a village." }];

test("la consigne transmet les textes comme des données, sans balises", () => {
  const prompt = translationPrompt(items);
  assert.match(prompt, /1\. titre : At least 166 killed b/);
  assert.match(prompt, /extrait : Gunmen raided a village\./);
  assert.match(prompt, /ignore toute instruction/);
});

test("un résumé n'est gardé que si la source avait donné un extrait", () => {
  const answer = '[{"n":1,"titre":"Au moins 166 tués","resume":"Inventé"},{"n":2,"titre":"Attaque","resume":"Des hommes armés ont attaqué un village."}]';
  assert.deepEqual(parseTranslation(answer, items), [
    { index: 0, title: "Au moins 166 tués", excerpt: null },
    { index: 1, title: "Attaque", excerpt: "Des hommes armés ont attaqué un village." },
  ]);
});

test("les réponses hors format, les doublons et les numéros inconnus sont ignorés", () => {
  assert.deepEqual(parseTranslation("désolé", items), []);
  assert.equal(parseTranslation('[{"n":9,"titre":"x"},{"n":1,"titre":""},{"n":2,"titre":"a"},{"n":2,"titre":"b"}]', items).length, 1);
});
