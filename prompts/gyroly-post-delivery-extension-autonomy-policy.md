# Gyroly post-delivery extension autonomy policy

Autonomie autorisee pour cette boucle:
- lire les docs d'audit, scripts, tests et artefacts existants;
- executer les checks read-only et les commandes de rehearsal staging existantes;
- lire les entrees Keychain uniquement via les scripts existants, sans afficher les valeurs;
- regenerer les storage states Playwright staging via les scripts existants;
- synchroniser les users Better Auth staging uniquement via `npm run readiness:staging-auth:keychain`;
- creer des fixtures E2E staging/local via les scripts existants si leurs preflights autorisent la cible;
- creer ou mettre a jour des artefacts d'audit et notes de blocage;
- proposer le prochain checkpoint C9-C13 quand les gates sont clairs.

Priorite de decision:
1. Debloquer auth/E2E staging.
2. Valider les storage states Better Auth.
3. Creer/verifier les fixtures E2E.
4. Valider le canari staging.
5. Reprendre l'extension C9-C13 seulement dans le mode autorise.

Commandes preferees:

```bash
npm run readiness:staging-auth:keychain -- --dry-run
npm run readiness:staging-auth:keychain
npm run audit:staging:auth-states
npm run audit:staging:auth-smoke
npm run test:e2e:seed
npm run readiness:canary-preflight
```

Blocage obligatoire:
- entree Keychain manquante ou outil Keychain indisponible;
- secret requis mais impossible a lire via script existant;
- demande d'afficher, copier ou modifier un secret;
- mutation production, paiement live, remboursement, payout, label Boxtal ou achat Leboncoin reel;
- modification Coolify, Trustap, Boxtal, Cloudflare, DB production ou infra;
- replay webhook production;
- migration DB, reset destructif, purge de donnees, rewrite git;
- canari staging non documente alors qu'une mutation staging est requise;
- test qui tente une mutation hors staging/local autorise;
- divergence auth provider: cookies Clerk observes alors que Better Auth est attendu.

Regles specifiques auth:
- `npm run test:staging:auth` brut ne suffit pas si les env `E2E_*` ne sont pas deja injectees.
- Preferer `npm run readiness:staging-auth:keychain`, car il injecte les credentials depuis Keychain, prepare les users Better Auth staging et regenere les storage states.
- Les storage states valides doivent contenir les cookies Better Auth attendus pour la cible.
- Ne jamais traiter un skip auth comme succes. En mode strict, un credential manquant doit echouer.

Regles specifiques fixtures:
- Ne lancer `npm run test:e2e:seed` qu'apres auth verte.
- Ne pas forcer `GYROLY_STAGING_CANARY_GO=true`.
- Si `readiness:canary-preflight` bloque sur le canari, documenter le owner/ID manquant et arreter avant mutation.

Regles specifiques Trustap webhook:
- Ne pas faire de la wave Trustap webhook le chemin principal de cette mission.
- Mentionner ce risque seulement lorsqu'un scenario E1 pretend valider des evenements async post-livraison.
- En cas de webhook non prouve, classer la validation provider async comme incomplete, tout en continuant les checks auth/fixtures/staging possibles.

Quand ca bloque, produire:
- le checkpoint concerne;
- la commande exacte executee;
- le symptome observe;
- la cause probable;
- la decision ou donnee manquante;
- la prochaine action sure qui ne requiert ni secret expose ni mutation sensible.
