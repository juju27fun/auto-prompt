# OpenClaw - faisabilité et spécifications

Date: 2026-05-02

## Synthèse

OpenClaw est faisable si le projet est conçu comme un orchestrateur déterministe autour de Codex, et non comme un agent libre qui interprète du texte en continu. Le bon modèle est:

1. OpenClaw choisit une wave de travail, construit un prompt cadré et lance Codex.
2. Codex applique les correctifs dans un repo cible, puis retourne une décision structurée.
3. OpenClaw exécute les vérifications locales, collecte les échecs et relance Codex avec le contexte minimal utile.
4. OpenClaw bloque ou demande validation humaine pour les actions à risque: push, merge, migration, dépendance, auth, staging/prod.
5. OpenClaw journalise chaque étape pour pouvoir reprendre après interruption.

La faisabilité est élevée pour la boucle locale `fix -> tests -> debug -> retest`, moyenne pour le push/merge autonome, et moyenne à faible pour la navigation web authentifiée totalement autonome tant que les parcours Playwright et les comptes de test ne sont pas bien stabilisés.

## Base technique confirmée

Le dossier courant est un dépôt Git vide, sans `package.json`, README ou lockfile. Sur cette machine, Codex CLI est installé (`codex-cli 0.128.0`), l'authentification Codex est active via ChatGPT, Node `v22.22.0` et `pnpm` sont disponibles.

La documentation officielle Codex confirme les briques utiles:

- `codex exec` sert aux runs scriptés ou CI qui doivent finir sans interaction humaine.
- `codex exec --json` produit des événements JSONL.
- `codex exec --output-last-message` écrit le dernier message assistant dans un fichier.
- `codex exec --output-schema` permet de valider la forme de la réponse finale.
- `codex exec resume` peut continuer une session non interactive.
- `--sandbox workspace-write` est le mode local à privilégier pour laisser Codex modifier le workspace sans accès complet.
- `--dangerously-bypass-approvals-and-sandbox` ne doit être utilisé que dans un runner isolé.

Sources: [Codex CLI reference](https://developers.openai.com/codex/cli/reference), [Codex sandboxing](https://developers.openai.com/codex/concepts/sandboxing), [Codex quickstart](https://developers.openai.com/codex/quickstart).

## Objectif produit

OpenClaw doit automatiser des cycles de développement sur `APP_VERCEL` / `GYROLY`:

- partir d'un audit ou d'une liste de problèmes;
- découper l'audit en waves actionnables;
- demander à Codex d'appliquer une wave;
- exécuter les vérifications locales;
- relancer Codex sur les erreurs;
- préparer un checkpoint Git;
- pousser ou merger selon la politique configurée;
- lancer une QA navigateur locale ou staging avec session authentifiée;
- transformer les bugs trouvés en nouvelle wave;
- arrêter quand les critères de sortie sont atteints.

## Non-objectifs

OpenClaw ne doit pas, en MVP:

- déployer automatiquement en production;
- bypasser le sandbox Codex sur la machine principale;
- modifier des secrets ou lire des `.env` sans autorisation explicite;
- installer des dépendances de production sans justification et validation;
- fusionner vers `develop` sans gate configurable;
- décider seul qu'une migration de données ou un changement d'auth est sans risque.

## Architecture cible

### 1. CLI OpenClaw

Interface initiale:

```bash
openclaw init --target /path/to/APP_VERCEL
openclaw run --project gyroly --plan audits/audit.md --wave next
openclaw status
openclaw resume <run-id>
openclaw stop <run-id>
```

Le CLI doit être utilisable en premier. Un dashboard peut venir plus tard.

### 2. Configuration projet

Fichier proposé: `.openclaw/config.yaml`

```yaml
project:
  name: gyroly
  repoPath: /absolute/path/to/APP_VERCEL
  baseBranch: develop
  workBranchPrefix: openclaw/
  packageManager: pnpm

codex:
  model: gpt-5.5
  sandbox: workspace-write
  approvalPolicy: never
  maxIterationsPerWave: 6
  maxRuntimeMinutesPerTurn: 45

verification:
  commands:
    typecheck: pnpm typecheck
    lint: pnpm lint
    test: pnpm test
    build: pnpm build
  requiredBeforePush:
    - typecheck
    - lint
    - test
    - build

browserQa:
  enabled: true
  localBaseUrl: http://localhost:3000
  stagingUrl: https://staging-or-preview-url.example
  storageStatePath: .openclaw/auth/gyroly-user.json
  scenariosPath: .openclaw/browser-scenarios

git:
  pushMode: supervised
  mergeMode: supervised
  allowDirectPushToDevelop: false
```

Note: `approvalPolicy: never` n'est acceptable que si OpenClaw limite les commandes et garde Codex dans `workspace-write`. En mode plus prudent, on peut utiliser un profil Codex `on-request`, mais cela réduit l'autonomie réelle en background.

### 3. Orchestrateur

Responsabilités:

- lire la config;
- vérifier que le repo cible est propre ou créer un worktree dédié;
- découper ou charger les waves;
- lancer Codex via `codex exec`;
- parser les événements JSONL;
- lire le dernier message structuré;
- exécuter les commandes de vérification;
- décider de continuer, bloquer, ou demander validation;
- écrire un journal durable.

Commande Codex type:

```bash
codex exec \
  --cd /absolute/path/to/APP_VERCEL \
  --sandbox workspace-write \
  --json \
  --output-schema .openclaw/schemas/codex-result.schema.json \
  --output-last-message .openclaw/runs/<run-id>/turn-003-final.md \
  - < .openclaw/runs/<run-id>/turn-003-prompt.md
```

### 4. Contrat de sortie Codex

OpenClaw ne doit pas déduire l'état depuis une réponse libre. Chaque run Codex doit finir avec un JSON validé.

```json
{
  "status": "needs_more_fixes",
  "summary": "string",
  "changes": [
    {
      "path": "string",
      "reason": "string"
    }
  ],
  "commands_ran": [
    {
      "command": "string",
      "result": "passed|failed|not_run",
      "notes": "string"
    }
  ],
  "next_actions": [
    {
      "kind": "codex|shell|browser_qa|git|human",
      "description": "string",
      "priority": "low|medium|high"
    }
  ],
  "risks": ["string"],
  "requires_human": false
}
```

États autorisés:

- `needs_more_fixes`: Codex sait quoi corriger ensuite.
- `needs_verification`: Codex pense avoir fini, OpenClaw doit tester.
- `blocked`: manque d'info, permission, secret, ou décision humaine.
- `ready_to_push`: toutes les vérifications locales configurées passent.
- `ready_for_browser_qa`: le code est prêt pour navigation automatisée.
- `wave_done`: la wave est terminée.

### 5. Machine d'état

```text
IDLE
  -> PREPARE_WAVE
  -> CODEX_FIX
  -> VERIFY_LOCAL
  -> CODEX_DEBUG
  -> VERIFY_LOCAL
  -> GIT_CHECKPOINT
  -> PUSH_OR_MERGE_GATE
  -> BROWSER_QA_LOCAL
  -> BROWSER_QA_STAGING
  -> BUG_TRIAGE
  -> NEXT_WAVE | DONE | BLOCKED
```

Règles:

- `VERIFY_LOCAL` est autoritaire: si une commande configurée échoue, la wave ne peut pas être `done`.
- `CODEX_DEBUG` reçoit uniquement les logs utiles, pas tout l'historique brut.
- `PUSH_OR_MERGE_GATE` est supervisé en MVP.
- `BROWSER_QA_STAGING` ne démarre qu'après confirmation que le déploiement cible correspond au commit attendu.
- `DONE` exige tests locaux verts et aucun bug bloquant en QA navigateur.

### 6. Waves

Format recommandé: Markdown + frontmatter.

```markdown
---
id: wave-001
title: Stabiliser l'audit auth et dashboard
priority: high
max_iterations: 6
required_checks:
  - typecheck
  - lint
  - test
  - build
---

## Objectif
Corriger les bugs P0/P1 liés à l'auth et aux vues dashboard.

## Entrées
- audit complet: audits/2026-05-02.md
- bugs concernés: AUTH-01, DASH-03, DASH-04

## Critères de sortie
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` passent.
- Les scénarios Playwright `auth-login`, `dashboard-load`, `settings-save` passent en local.
- Aucun changement de dépendance prod sans validation humaine.
```

## QA navigateur

MVP réaliste:

1. Capturer un `storageState` Playwright pour un compte de test.
2. Définir des scénarios stables en YAML ou TypeScript.
3. Lancer Playwright localement.
4. Sauvegarder screenshots, traces, console errors et network errors.
5. Demander à Codex d'analyser les artefacts et de proposer les correctifs.

Mode avancé:

- connecter un MCP navigateur ou Playwright à Codex pour que l'agent navigue lui-même;
- laisser OpenClaw encadrer les URL, les comptes autorisés, les limites de temps et les captures.

Le mode avancé est faisable, mais il sera plus instable que des scénarios Playwright explicites. Il faut donc le traiter comme une couche d'exploration, pas comme le seul oracle de validation.

## Git et branches

Politique recommandée:

- créer un worktree par run ou par wave;
- partir de `develop`;
- travailler sur `openclaw/wave-<id>`;
- commit uniquement si les checks requis passent;
- push en mode supervisé au début;
- merge vers `develop` uniquement après validation humaine ou règle explicite.

Actions interdites par défaut:

- `git reset --hard`;
- `git push --force`;
- push direct sur `main` ou production;
- merge si le working tree est sale hors fichiers touchés par la wave;
- commit de secrets, `.env`, traces auth sensibles, dumps DB.

## Sécurité

Garde-fous minimaux:

- sandbox Codex `workspace-write`;
- repo cible isolé dans un worktree;
- deny read sur `.env*`, clés, tokens et dossiers secrets si la configuration Codex le permet;
- allowlist de commandes shell critiques;
- timeouts par commande et par turn Codex;
- limite stricte d'itérations par wave;
- journal complet dans `.openclaw/runs`;
- arrêt automatique si Codex demande une action hors scope.

Validation humaine obligatoire pour:

- ajout de dépendance de production;
- migration DB;
- changement d'auth, permissions ou billing;
- suppression de données;
- push/merge tant que le mode `autonomous` n'a pas été prouvé;
- modification d'infrastructure Vercel, GitHub Actions ou secrets.

## Données et journalisation

Stockage recommandé:

- SQLite pour l'état durable;
- fichiers Markdown/JSON pour les prompts, réponses et résultats;
- artefacts Playwright par run.

Structure:

```text
.openclaw/
  config.yaml
  schemas/
    codex-result.schema.json
  runs/
    2026-05-02T20-30-00-wave-001/
      run.json
      turn-001-prompt.md
      turn-001-events.jsonl
      turn-001-result.json
      checks/
        typecheck.log
        lint.log
        test.log
        build.log
      browser/
        local/
        staging/
```

## Prompts système par étape

OpenClaw doit garder des templates séparés:

- `audit_to_waves`: transforme un audit en waves triées.
- `fix_wave`: demande à Codex de corriger une wave avec scope strict.
- `debug_checks`: relance Codex avec les logs de tests échoués.
- `browser_bug_triage`: transforme les erreurs navigateur en bugs actionnables.
- `decide_next`: demande une décision structurée sans modifier le code.

Chaque prompt doit inclure:

- scope exact;
- fichiers ou logs pertinents;
- commandes de vérification attendues;
- interdictions;
- format JSON final obligatoire.

## Critères d'acceptation MVP

OpenClaw MVP est accepté si:

- il peut lancer une wave depuis un audit Markdown;
- il exécute au moins deux itérations `Codex -> checks -> Codex debug`;
- il s'arrête proprement quand les checks passent ou quand le max d'itérations est atteint;
- il produit un résumé clair avec diff, checks lancés, logs et statut;
- il reprend un run interrompu;
- il ne push jamais sans gate configurée;
- il archive tous les prompts et sorties dans `.openclaw/runs`;
- il détecte et signale un changement de dépendance ou de fichier sensible.

## Roadmap

### Phase 0 - Cadrage repo cible

- Localiser `APP_VERCEL/GYROLY`.
- Inspecter `package.json`, lockfile, README et scripts.
- Définir les checks réels.
- Créer `.openclaw/config.yaml`.

### Phase 1 - Boucle locale

- Implémenter `openclaw run`.
- Lancer `codex exec` avec schema de sortie.
- Exécuter les checks.
- Relancer Codex sur échec.
- Journaliser les runs.

### Phase 2 - Git

- Créer worktrees dédiés.
- Créer commits après checks verts.
- Ajouter gate push/merge.
- Résumer les diffs avant action Git.

### Phase 3 - Browser QA locale

- Capturer storage state.
- Lancer scénarios Playwright.
- Sauvegarder artefacts.
- Relancer une wave bugfix depuis les erreurs navigateur.

### Phase 4 - Staging

- Associer commit -> déploiement Vercel preview/staging.
- Lancer QA staging.
- Bloquer si le staging ne correspond pas au commit attendu.

### Phase 5 - Mode daemon/dashboard

- Runs en background.
- `openclaw status`.
- notifications.
- dashboard web optionnel.

## Choix technique recommandé

Pour ce contexte, un CLI TypeScript/Node avec `pnpm` est le choix le plus direct:

- intégration naturelle avec Playwright;
- facile à exécuter dans un repo Next/Vercel;
- bonne manipulation JSON/YAML;
- appels process simples vers `codex exec`, `git`, `pnpm`.

Dépendances probables à justifier au moment du scaffold:

- `execa`: gestion robuste des processus, timeouts, stdout/stderr.
- `zod` ou JSON Schema validator: validation config et résultats Codex.
- `yaml`: lecture config et waves.
- `better-sqlite3` ou équivalent: état local durable.
- `playwright`: QA navigateur si pas déjà présent dans le repo cible.

## Risques principaux

- Codex peut terminer avec une réponse ambigüe: résolu par `--output-schema`.
- Tests flakys: résoudre par retries limités et classification flaky vs regression.
- Auth navigateur fragile: utiliser comptes de test, `storageState`, refresh contrôlé.
- Conflits avec travail humain local: utiliser worktrees séparés.
- Coûts et temps longs: limiter iterations, timeout, taille des logs.
- Push autonome dangereux: gate supervisée par défaut.
- Secrets exposés dans prompts/logs: denylist fichiers et redaction des logs.

## Décision de faisabilité

Le projet mérite d'être lancé en MVP. La première version ne doit pas chercher à tout automatiser jusqu'au merge staging. Elle doit prouver une boucle fiable sur une seule wave:

```text
audit -> wave -> codex fix -> local checks -> codex debug -> checks verts -> résumé + proposition de push
```

Une fois cette boucle stable sur `GYROLY`, l'automatisation Git et la QA navigateur peuvent être ajoutées sans changer le cœur de l'architecture.
