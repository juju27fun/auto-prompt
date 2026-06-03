import type { NextStepsResponse, RunState } from "./types.js";

const DEFAULT_MISSION = "Continuer à produire du progrès utile dans le dépôt cible.";
const DEFAULT_AUTONOMY_POLICY =
  "Choisis l'option locale, réversible et la plus pertinente. Bloque seulement pour secret, paiement réel, accès externe manquant, permission système, push/merge, reset destructif ou migration risquée.";
const GIT_OPS_AUTONOMY_POLICY =
  "Choisis l'option la plus pertinente pour faire avancer la mission. Les commit, push, merge, run fix push, run merge, eval work et commandes de validation associées sont autorisés. Bloque seulement pour secret, paiement réel, accès externe manquant, permission système, reset destructif ou migration risquée.";

function missionText(run: RunState): string {
  return run.mission ?? DEFAULT_MISSION;
}

function autonomyPolicyText(run: RunState): string {
  return run.autonomyPolicy ?? run.autoBlockerResponse ?? (run.allowGitOps ? GIT_OPS_AUTONOMY_POLICY : DEFAULT_AUTONOMY_POLICY);
}

function humanDecisionRule(run: RunState): string {
  if (run.allowGitOps) {
    return 'Utilise "needs_human_decision" seulement pour secret, paiement réel, accès externe manquant, permission système, reset destructif ou migration risquée. Les push, merge, run fix push, run merge et eval work sont autorisés si utiles à la mission.';
  }

  return 'Utilise "needs_human_decision" seulement pour secret, paiement réel, accès externe manquant, permission système, push/merge, reset destructif ou migration risquée.';
}

function gitOpsConstraint(run: RunState): string {
  if (run.allowGitOps) {
    return "- Les opérations Git utiles à la mission sont autorisées: commit, push, merge, run fix push, run merge, eval work et commandes de validation associées. Ne fais pas de reset hard, migration destructive, changement de secrets ou ajout de dépendance de production sans nécessité explicite.";
  }

  return "- Ne fais pas de push, merge, reset hard, migration, changement de secrets ou ajout de dépendance de production.";
}

export function renderNextStepsPrompt(run: RunState): string {
  return `Tu viens de terminer un tour de travail.

Mission globale:
${missionText(run)}

Politique d'autonomie:
${autonomyPolicyText(run)}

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
  "human_question": null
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
  "human_question": null
}`;
}

export function renderExecuteStepsPrompt(run: RunState, nextSteps: NextStepsResponse): string {
  return `Exécute maintenant l'intention des étapes suivantes, en restant dans le scope.

Mission globale:
${missionText(run)}

Politique d'autonomie:
${autonomyPolicyText(run)}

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
${missionText(run)}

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
${autonomyPolicyText(run)}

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
