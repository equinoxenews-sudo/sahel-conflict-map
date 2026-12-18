import EspaceTitle from "@/components/espace/EspaceTitle";
import SectionGate from "@/components/espace/SectionGate";
import TrackingWorkspace from "@/components/tracking/TrackingWorkspace";

// Rubrique réservée au compte du fondateur : le contenu réel passe par SectionGate, le droit est vérifié côté serveur à chaque
// affichage (voir components/espace/SectionGate.tsx et tests/espace-access.test.ts). Les routes /api/tracking/* re-vérifient le droit.
export default function EspaceTrackingPage() {
  return (
    <SectionGate
      section="tracking"
      soon={{
        title: "Tracking",
        summary: "Le suivi de navires et d'avions que vous choisissez.",
        points: [
          "Vous inscrivez les appareils ou les navires à suivre (immatriculation, code, numéro IMO).",
          "Un contrôle quotidien de leurs déplacements, avec une alerte quand quelque chose change.",
          "Les avions viendront en premier, les navires ensuite.",
        ],
      }}
    >
      <EspaceTitle section="tracking">Tracking</EspaceTitle>
      <TrackingWorkspace />
    </SectionGate>
  );
}
