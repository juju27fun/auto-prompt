# OpenClaw MVP v0 - boucle minimaliste Codex

Date: 2026-05-02

## Objectif

La v0 ne cherche pas encore à gérer les waves, Git, Playwright, staging ou les tests de manière intelligente. Elle sert uniquement de superviseur léger autour d'une session Codex:

1. lancer ou reprendre une session Codex;
2. attendre le rendu final de Codex;
3. demander à Codex quelles sont les prochaines étapes concrètes;
4. demander à Codex d'exécuter ces étapes;
5. répéter;
6. notifier l'utilisateur si la boucle devient bloquante.

Le principe central: OpenClaw ne code pas lui-même et ne décide pas le plan technique. Il cadence Codex avec deux prompts alternés: `next_steps` puis `execute_steps`.

## Scope v0

Inclus:

- lancer `codex exec` dans le repo cible;
- reprendre la même session avec `codex exec resume`;
- capturer le dernier rendu Codex;
- envoyer un prompt `next_steps`;
- envoyer un prompt `execute_steps`;
- détecter des blocages simples;
- notifier l'utilisateur;
- écrire un journal local des tours.

Exclus:

- génération automatique de waves;
- intégration Git avancée;
- push, merge, PR;
- QA navigateur;
- gestion staging;
- dashboard web;
- orchestration multi-agent;
- analyse sophistiquée de logs de tests.

## Boucle fonctionnelle

```text
START
  -> CODEX_RUN_OR_RESUME
  -> WAIT_FINAL_RENDER
  -> ASK_NEXT_STEPS
  -> WAIT_NEXT_STEPS
  -> BLOCKER_CHECK
  -> EXECUTE_STEPS
  -> WAIT_FINAL_RENDER
  -> BLOCKER_CHECK
  -> ASK_NEXT_STEPS
  -> ...
```

La boucle s'arrête si:

- Codex indique explicitement qu'il est bloqué;
- OpenClaw détecte une boucle répétitive;
- un nombre maximum de tours est atteint;
- une durée maximum est atteinte;
- l'utilisateur arrête le run;
- Codex demande une décision humaine;
- Codex demande une permission que OpenClaw ne doit pas accorder automatiquement.

## CLI minimal

```bash
openclaw start --target /path/to/APP_VERCEL --prompt prompts/initial.md
openclaw resume <run-id>
openclaw status
openclaw stop <run-id>
```

Options utiles:

```bash
openclaw start \
  --target /path/to/APP_VERCEL \
  --prompt "Continue l'audit et applique les fixes nécessaires" \
  --max-turns 20 \
  --max-stale-turns 3 \
  --notify terminal
```

## Configuration v0

Fichier: `.openclaw/config.yaml`

```yaml
project:
  name: gyroly
  repoPath: /absolute/path/to/APP_VERCEL

codex:
  command: codex
  sandbox: workspace-write
  approvalPolicy: never
  model: gpt-5.5
  maxTurns: 20
  turnTimeoutMinutes: 45

loop:
  maxStaleTurns: 3
  maxRepeatedPlans: 2
  minMeaningfulDiffLines: 3
  requireNextStepsJson: true

notifications:
  channels:
    - terminal
  terminalBell: true
  webhookUrl: null
```

`approvalPolicy: never` est acceptable uniquement pour cette v0 si Codex reste en `workspace-write` et si OpenClaw ne lance pas de commandes destructrices hors Codex. Si des validations humaines sont nécessaires, OpenClaw doit notifier et suspendre.

## Commandes Codex

Premier tour:

```bash
codex exec \
  --cd /absolute/path/to/APP_VERCEL \
  --sandbox workspace-write \
  --json \
  --output-last-message .openclaw/runs/<run-id>/turn-001-final.md \
  - < .openclaw/runs/<run-id>/turn-001-prompt.md
```

Tours suivants:

```bash
codex exec resume <session-id> \
  --json \
  --output-last-message .openclaw/runs/<run-id>/turn-002-final.md \
  - < .openclaw/runs/<run-id>/turn-002-prompt.md
```

Si le `session-id` n'est pas récupérable depuis les événements JSONL, fallback autorisé:

```bash
codex exec resume --last --json
```

Ce fallback doit rester scoped au repo cible pour éviter de reprendre une autre conversation.

## Prompt `next_steps`

But: demander à Codex de transformer son dernier rendu en prochaines étapes concrètes.

Template:

```markdown
Tu viens de terminer un tour de travail.

Objectif d'OpenClaw:
- Continuer uniquement si tu peux définir des prochaines étapes concrètes et utiles.
- Ne pas inventer du travail.
- Signaler immédiatement tout blocage réel.

Analyse ton dernier rendu et réponds uniquement avec ce JSON:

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
- Si les prochaines étapes répètent le tour précédent sans information nouvelle, mets "status": "blocked".
- Si une décision produit, Git, secret, migration, dépendance ou accès externe est nécessaire, mets "status": "needs_human_decision".
- Si tout est terminé selon les informations disponibles, mets "status": "done".
- Ne modifie aucun fichier dans ce tour.
```

## Prompt `execute_steps`

But: demander à Codex d'exécuter les étapes proposées au tour précédent.

Template:

```markdown
Exécute maintenant les étapes suivantes, dans l'ordre, en restant dans le scope.

Étapes:
{{NEXT_STEPS_JSON}}

Contraintes:
- Fais uniquement ces étapes.
- Si une étape devient impossible ou risquée, arrête-toi et explique le blocage.
- Ne fais pas de push, merge, reset hard, migration, changement de secrets ou ajout de dépendance de production.
- Si tu lances des commandes, résume leur résultat.

À la fin, donne un rendu court:
- ce qui a été fait;
- ce qui a échoué;
- ce qui reste à faire;
- les commandes exécutées;
- les blocages éventuels.
```

## Détection de boucle bloquante

OpenClaw doit notifier et suspendre si une de ces conditions est vraie:

- Codex retourne `blocked` ou `needs_human_decision`.
- Le même plan `next_steps` revient plus de `maxRepeatedPlans` fois.
- Le résumé final de Codex est quasi identique pendant `maxStaleTurns` tours.
- Aucune modification Git significative n'apparaît après plusieurs tours d'exécution.
- Codex mentionne explicitement un besoin humain: décision, secret, accès, confirmation, credentials, migration, production, paiement, permission.
- Codex échoue plusieurs fois sur la même commande ou le même type d'erreur.
- Le temps maximum par tour est dépassé.
- Le nombre maximum de tours est atteint.

Pour la comparaison de plans, OpenClaw peut commencer simplement:

- normaliser le JSON `next_steps`;
- supprimer les champs de formulation non essentiels;
- calculer un hash;
- comparer aux hashes précédents.

Pour la comparaison des rendus:

- garder les 3 derniers rendus;
- calculer une similarité approximative;
- ou, en v0 encore plus simple, comparer les hashes après normalisation légère.

## Notifications

Canaux v0:

- sortie terminal visible;
- terminal bell;
- fichier `.openclaw/runs/<run-id>/notification.json`;
- option webhook générique plus tard.

Format:

```json
{
  "runId": "2026-05-02T21-10-00",
  "level": "blocked",
  "reason": "needs_human_decision",
  "message": "Codex demande une décision humaine avant de continuer.",
  "lastTurn": 8,
  "suggestedAction": "Lire le dernier rendu et répondre à la question bloquante."
}
```

Exemples de messages:

- `OpenClaw bloqué: Codex demande une décision humaine.`
- `OpenClaw suspendu: le même plan est revenu 3 fois.`
- `OpenClaw suspendu: aucun progrès significatif détecté sur les 3 derniers tours.`
- `OpenClaw suspendu: timeout du tour Codex.`

## État persistant

Structure minimale:

```text
.openclaw/
  config.yaml
  runs/
    <run-id>/
      run.json
      turn-001-prompt.md
      turn-001-events.jsonl
      turn-001-final.md
      turn-002-next-steps.json
      turn-002-prompt.md
      notification.json
```

`run.json`:

```json
{
  "id": "2026-05-02T21-10-00",
  "target": "/absolute/path/to/APP_VERCEL",
  "codexSessionId": "uuid-or-null",
  "status": "running|blocked|done|stopped|failed",
  "turn": 4,
  "startedAt": "2026-05-02T21:10:00+02:00",
  "updatedAt": "2026-05-02T21:42:00+02:00",
  "blocker": null,
  "planHashes": [],
  "finalRenderHashes": []
}
```

## Critères d'acceptation v0

La v0 est suffisante si:

- elle lance une session Codex initiale;
- elle capture le rendu final;
- elle envoie automatiquement le prompt `next_steps`;
- elle parse un JSON de prochaines étapes;
- elle envoie automatiquement le prompt `execute_steps`;
- elle boucle au moins 5 tours sans intervention quand Codex continue normalement;
- elle suspend et notifie quand Codex demande une décision humaine;
- elle suspend et notifie quand le même plan se répète;
- elle écrit tous les prompts, rendus et notifications sur disque;
- elle peut reprendre un run depuis `run.json`.

## Phase 2 explicitement reportée

À ne pas implémenter avant stabilisation de la v0:

- découpage d'audit en waves;
- checks locaux automatiques;
- règles Git et push/merge;
- QA Playwright;
- staging Vercel;
- dashboard;
- analyse fine de logs;
- planification multi-agent.

La phase 2 pourra réutiliser la boucle v0 comme moteur de cadence, mais remplacera progressivement les décisions implicites par des états structurés: checks, Git gates, browser QA et waves.
