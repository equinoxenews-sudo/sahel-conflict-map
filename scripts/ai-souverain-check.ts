// Contrôle d'une instance souveraine : pour chaque traitement IA, chez qui partiraient les données avec la configuration actuelle.
//   npm run ai:souverain
// Lit .env.local ou l'environnement (AI_INSTANCE_PROFILE, MISTRAL_API_KEY, AI_ROUTE_*_SOUVERAIN…) et la table ai_routes si la base est joignable.
// Aucun appel IA : lecture de configuration seulement. À montrer à un partenaire avec les tests de lib/ai.
import { config } from "dotenv";
import { loadRouteRules } from "../lib/ai/routeConfig";
import { sovereignReport } from "../lib/ai/souverainCheck";

config({ path: ".env.local", quiet: true });

const ICON = { ok: "OK     ", "sans-route": "À FAIRE", "sans-cle": "À FAIRE", refusee: "REFUSÉE" } as const;

async function main() {
  const report = sovereignReport(await loadRouteRules(), process.env);
  console.log(`Instance : ${report.instance === "souverain" ? "SOUVERAINE (AI_INSTANCE_PROFILE=souverain)" : "standard — l'interdiction des fournisseurs non européens n'est PAS active"}`);
  if (report.instance !== "souverain") console.log("Aperçu de ce que donnerait le mode souverain avec la configuration actuelle :");
  for (const task of report.tasks) {
    console.log(`  ${ICON[task.status]}  ${task.label}`);
    console.log(`           ${task.chain.length ? `${task.chain.join(" → ")} · ` : ""}${task.detail}`);
  }
  if (report.instance !== "souverain") {
    console.log("\nPour activer le mode souverain : AI_INSTANCE_PROFILE=souverain dans les variables de l'instance (voir docs/PROFIL_SOUVERAIN.md).");
    return;
  }
  const todo = report.tasks.filter((task) => task.status === "sans-route" || task.status === "sans-cle");
  console.log(todo.length === 0 ? "\nRien ne peut partir chez Anthropic ni OpenAI : les tâches sans version souveraine sont refusées, les autres passent par Mistral." : `\n${todo.length} tâche(s) à configurer avant la démonstration.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
