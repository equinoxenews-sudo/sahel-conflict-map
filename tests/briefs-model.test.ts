import assert from "node:assert/strict";
import test from "node:test";
import { usesThinkingByDefault } from "../lib/synthesizeBriefs";

test("la réflexion est désactivée pour la famille 5, pas pour Haiku 4.5", () => {
  assert.equal(usesThinkingByDefault("claude-haiku-5-5"), true);
  assert.equal(usesThinkingByDefault("claude-sonnet-5-5"), true);
  assert.equal(usesThinkingByDefault("claude-opus-5-5"), true);
  assert.equal(usesThinkingByDefault("claude-haiku-4-5-20251001"), false);
});
