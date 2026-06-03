import type { NextStepsResponse, RunState } from "./types.js";

const DEFAULT_MISSION = "Continuer à produire du progrès utile dans le dépôt cible.";
const DEFAULT_AUTONOMY_POLICY =
  "Choisis l'option locale, réversible et la plus pertinente. Bloque seulement pour secret, paiement réel, accès externe manquant, permission système, push/merge, reset destructif ou migration risquée.";
const PUSH_AUTONOMY_POLICY =
  "Choisis l'option la plus pertinente pour faire avancer la mission. Les commit, push, merge, run fix push, run merge, eval work et commandes de validation associées sont autorisés. Bloque seulement pour secret, paiement réel, accès externe manquant, permission système, reset destructif ou migration risquée.";

function missionText(run: RunState): string {
  return run.mission ?? DEFAULT_MISSION;
}

function autonomyPolicyText(run: RunState): string {
  return run.autonomyPolicy ?? run.autoBlockerResponse ?? (run.permissions.allowPush ? PUSH_AUTONOMY_POLICY : DEFAULT_AUTONOMY_POLICY);
}

function humanDecisionRule(run: RunState): string {
  if (run.permissions.allowPush) {
    return 'Utilise "needs_human_decision" seulement pour secret, paiement réel, accès externe manquant, permission système, reset destructif ou migration risquée. Les push, merge, run fix push, run merge et eval work sont autorisés si utiles à la mission.';
  }

  return 'Utilise "needs_human_decision" seulement pour secret, paiement réel, accès externe manquant, permission système, push/merge, reset destructif ou migration risquée.';
}

function permissionSection(run: RunState): string {
  return `

Autorisations explicites:
- Push, merge, run fix push, run merge: ${run.permissions.allowPush ? "autorisé" : "interdit"}.
- Attente de déploiement via scripts/wait-deploy.sh: ${run.permissions.allowDeployWait ? "autorisée" : "interdite"}.
- Compactage de conversation /compact: ${run.permissions.allowCompact ? "autorisé" : "interdit"}.`;
}


function gyrolyAuditPolicyText(run: RunState): string {
  if (!run.gyrolyAuditMode || !run.gyrolyAuditContext) {
    return "";
  }

  const context = run.gyrolyAuditContext;
  const activeFindingLine = context.activeFinding ? `
Finding actif: ${context.activeFinding}` : "";
  const base = `Mode audit Gyroly: ${run.gyrolyAuditMode}
Dossier audit: ${context.auditDir}
Checkpoint autorisé: ${context.checkpoint}${activeFindingLine}`;

  if (run.gyrolyAuditMode === "audit") {
    return `${base}
Politique Audit:
- Audite uniquement le checkpoint indiqué.
- Collecte les preuves reproductibles et les bugs potentiels sans appliquer de correction.
- Classe les bugs candidats avec la taxonomie Critique, Grave, Moyen, Faible.
- Quand l'audit du checkpoint est terminé et que les notes locales suffisent pour rédiger, utilise transition_signal "gyroly_audit_complete" dans next_steps au lieu de bloquer.
- Ne fais pas de push, merge, run fix push, run merge ou wait deploy.`;
  }

  if (run.gyrolyAuditMode === "writeup") {
    return `${base}
Politique Rédaction:
- Transforme les preuves d'audit en documents actionnables dans le dossier audit.
- Mets à jour classifications.md avec finding id, checkpoint, sévérité Critique/Grave/Moyen/Faible, statut et résumé.
- Mets à jour findings.md et journal.md avec preuves, commandes et état.
- Crée ou mets à jour fix-plans/<finding-id>.md pour chaque finding actionnable.
- Ne corrige pas le code applicatif dans cette phase.
- Quand les documents sont terminés, utilise transition_signal "gyroly_writeup_complete" dans next_steps.`;
  }

  if (run.gyrolyAuditMode === "fix") {
    const queue = run.gyrolyFixQueue.length
      ? `
File fix priorisée:
${run.gyrolyFixQueue.map((item, index) => `${index + 1}. ${item.severity} ${item.findingId} (${item.status}) - ${item.planPath}`).join("\n")}`
      : "";
    return `${base}${queue}
Politique Fix:
- Seuil de fix autorisé: ${run.gyrolyFixSeverityThreshold}. Ignore les findings moins sévères que ce seuil.
- Consomme la file fix par ordre Critique, Grave, Moyen, Faible.
- Travaille sur le premier finding non terminé et reste dans son checkpoint.
- Lis seulement les fichiers d'audit nécessaires: README.md, 00-preflight.md, 04-execution-lanes.md, classifications.md, findings.md, journal.md et le plan fix-plans/<finding-id>.md dans le dossier audit.
- Implémente la correction demandée par le plan du finding courant, sans élargir vers d'autres checkpoints.
- Ajoute ou adapte un test de régression.
- Lance au minimum npm run lint, npm run typecheck et le test focalisé de la zone touchée.
- Mets à jour journal.md, findings.md, classifications.md et le fix plan avec les preuves et le statut.
- Ne poursuis pas vers un checkpoint suivant tant qu'un blocker Critique ou Grave reste ouvert.`;
  }

  return `${base}
Commit de déploiement attendu: ${context.deploySha}
Timeout déploiement: ${context.deployTimeoutSec}s
Politique Verify:
- Commence par scripts/wait-deploy.sh prod ${context.deploySha} ${context.deployTimeoutSec} seulement si l'autorisation wait deploy est active.
- Ensuite lance npm run test:production:audit.
- Ré-audite uniquement le checkpoint indiqué, avec des inputs canari explicitement autorisés.
- Ne lance aucune mutation production sans GO explicite documenté.
- Note le SHA déployé, les commandes, les erreurs observées et la prochaine action permise dans journal.md.`;
}

function gyrolySection(run: RunState): string {
  const policy = gyrolyAuditPolicyText(run);
  return policy ? `\n\nContexte audit Gyroly:\n${policy}` : "";
}

function gitOpsConstraint(run: RunState): string {
  const pushRule = run.permissions.allowPush
    ? "- Les opérations Git utiles à la mission sont autorisées: commit, push, merge, run fix push, run merge, eval work et commandes de validation associées. Ne fais pas de reset hard, migration destructive, changement de secrets ou ajout de dépendance de production sans nécessité explicite."
    : "- Ne fais pas de push, merge, run fix push, run merge, reset hard, migration, changement de secrets ou ajout de dépendance de production.";
  const deployRule = run.permissions.allowDeployWait
    ? "- scripts/wait-deploy.sh est autorisé si le mode courant le demande."
    : "- Ne lance pas scripts/wait-deploy.sh ni d'attente de déploiement.";
  const compactRule = run.permissions.allowCompact ? "- /compact est autorisé si utile pour préserver le contexte." : "- Ne lance pas /compact.";
  return `${pushRule}
${deployRule}
${compactRule}`;
}

export function renderNextStepsPrompt(run: RunState): string {
  return `Tu viens de terminer un tour de travail.

Mission globale:
${missionText(run)}

Politique d'autonomie:
${autonomyPolicyText(run)}${permissionSection(run)}${gyrolySection(run)}

Objectif:
- Cherche le prochain progrès local utile dans la mission globale.
- Si une sous-partie est terminée, passe à l'axe utile suivant: audit, test, bug restant, validation, cleanup, documentation technique ou préparation de la prochaine wave.
- Ne bloque que pour un vrai blocage non résoluble avec la politique d'autonomie.

Réponds uniquement avec ce JSON:

{
  "status": "continue|blocked|done|needs_human_decision",
  "summary": "résumé court de l'état actuel",
  "next_steps": [
    {
      "id": "step-1",
      "description": "action concrète à exécuter",
      "reason": "pourquoi cette action est nécessaire",
      "risk": "low|medium|high"
    }
  ],
  "blocking_reason": null,
  "human_question": null,
  "transition_signal": null
}

Règles:
- Utilise "continue" dès qu'une action locale utile et réversible existe.
- ${humanDecisionRule(run)}
- Utilise "done" seulement si tu as inspecté l'état courant et qu'aucun axe local utile ne reste dans la mission globale.
- Ne modifie aucun fichier dans ce tour.`;
}

export function renderRepairNextStepsPrompt(previousResponse: string): string {
  return `Ta réponse précédente n'était pas un JSON valide exploitable par le superviseur.

Réponds uniquement avec un objet JSON valide, sans markdown, sans texte avant ou après.

Réponse précédente:
${previousResponse}

Format obligatoire:
{
  "status": "continue|blocked|done|needs_human_decision",
  "summary": "résumé court",
  "next_steps": [],
  "blocking_reason": null,
  "human_question": null,
  "transition_signal": null
}`;
}

export function renderExecuteStepsPrompt(run: RunState, nextSteps: NextStepsResponse): string {
  return `Exécute maintenant l'intention des étapes suivantes, en restant dans le scope.

Mission globale:
${missionText(run)}

Politique d'autonomie:
${autonomyPolicyText(run)}${permissionSection(run)}${gyrolySection(run)}

Étapes:
${JSON.stringify(nextSteps, null, 2)}

Contraintes:
- Adapte localement si tu découvres une meilleure action équivalente, utile, réversible et dans la mission.
- Si une étape devient impossible ou risquée au sens de la politique d'autonomie, arrête-toi et explique le blocage.
${gitOpsConstraint(run)}
- Si tu lances des commandes, résume leur résultat.

À la fin, donne un rendu court:
- ce qui a été fait;
- ce qui a échoué;
- ce qui reste à faire;
- les commandes exécutées;
- les blocages éventuels.`;
}

export function renderAutoAnswerBlockerPrompt(run: RunState, nextSteps: NextStepsResponse, blocker: string, answer: string): string {
  return `Une question ou décision bloquante a été détectée.

Question/blocage:
${blocker}

Réponse utilisateur configurée pour cette boucle:
${answer}

Contexte next_steps:
${JSON.stringify(nextSteps, null, 2)}

Consignes:
- Interprète cette réponse comme l'autorisation de choisir l'option la plus pertinente dans le contexte actuel.
- Continue uniquement si cette réponse suffit réellement à lever le blocage.
- Si cette réponse ne suffit pas parce qu'il manque un secret, un accès externe, un paiement réel, une permission système ou une donnée impossible à créer proprement, arrête-toi et explique le blocage.
${gitOpsConstraint(run)}

À la fin, donne un rendu court:
- décision prise;
- actions exécutées;
- résultats;
- nouveau blocage éventuel.`;
}

export function renderDoneFollowupPrompt(run: RunState, doneResponse: NextStepsResponse): string {
  return `OK, cette sous-partie est terminée.

Reviens maintenant à la mission globale:
${missionText(run)}${gyrolySection(run)}

Dernière clôture déclarée:
${JSON.stringify(doneResponse, null, 2)}

Consigne:
- Identifie le prochain axe local utile: audit, test, bug restant, validation, cleanup, documentation technique ou préparation de la prochaine wave.
- Si tu trouves un axe utile, prépare-toi à le dérouler au prochain tour.
- Ne conclus à nouveau "done" que si tu as inspecté l'état courant et qu'aucun axe local utile ne reste.
- Respecte cette politique: ${autonomyPolicyText(run)}

Réponds brièvement avec l'axe que tu vas explorer ou la raison concrète pour laquelle aucun travail local utile ne reste.`;
}

export function renderUserPrompt(run: RunState, prompt: string): string {
  return `Un message utilisateur vient d'être ajouté à la conversation.

Mission globale:
${missionText(run)}

Politique d'autonomie:
${autonomyPolicyText(run)}${permissionSection(run)}${gyrolySection(run)}

Message utilisateur:
${prompt}

Consignes:
- Traite ce message comme une instruction prioritaire dans le contexte courant, tout en restant dans la mission globale.
- Si le message lève un blocage précédent, reprends le travail utile directement.
- Si le message demande un changement de direction, adapte le prochain travail en conséquence.
${gitOpsConstraint(run)}

À la fin, donne un rendu court:
- comment le message a été pris en compte;
- actions exécutées;
- résultats;
- blocages éventuels.`;
}
