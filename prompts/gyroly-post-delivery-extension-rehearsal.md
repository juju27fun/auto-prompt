# Gyroly post-delivery extension rehearsal

Tu travailles dans `APP_VERCEL` pour rendre executable l'extension d'audit post-livraison C9-C13, sans mutation production par defaut.

Objectif global:
- debloquer la partie auth/E2E qui a bloque le premier lancement de l'extension;
- utiliser les credentials E2E stockes dans le Keychain macOS au lieu de supposer que le shell les expose;
- regenerer et verifier les sessions Playwright Better Auth;
- creer ou verifier les fixtures E2E necessaires aux scenarios returns/disputes/sourcing/notifications;
- executer le rehearsal C9 en staging/sandbox avant toute decision C10-C13.

Contexte fiable deja etabli:
- La matrice des comptes actifs vit dans `docs/audit/test-account-matrix.md`.
- Les comptes actifs sont:
  - buyer: `test-buyer-checkout@gyroly.com`;
  - seller Trustap: `test-seller-trustap@gyroly.com`;
  - admin: `test-admin@gyroly.com`;
  - seller clean: `test-seller-clean@gyroly.com`;
  - optionnels: `test-dispute-buyer@gyroly.com`, `test-return-seller@gyroly.com`.
- Les secrets ne doivent jamais etre imprimes ni copies dans les docs.
- Le wrapper `npm run readiness:staging-auth:keychain` sait lire:
  - `gyroly/e2e/admin` email/password;
  - `gyroly/e2e/buyer` email/password;
  - `gyroly/e2e/seller` email/password;
  - `gyroly/db/staging/url`.
- Le dry-run local a deja montre que ces entrees Keychain sont presentes. Si une verification courante contredit ce point, traiter la verification courante comme source de verite.
- Le blocage precedent "credentials E2E absents" est probablement un probleme de lancement direct de `npm run test:staging:auth`, sans injection Keychain.

Documents a charger en premier:
1. `README.md`
2. `docs/audit/test-account-matrix.md`
3. `docs/audit/production/07-post-delivery-extension.md`
4. `docs/audit/production/04-execution-lanes.md`
5. `docs/audit/production/06-agent-execution-guide.md`
6. `docs/audit/production/audit-parameters.md`
7. `docs/app/phases/canary-reconciliation.md`

Commandes de base a privilegier:

```bash
npm run readiness:staging-auth:keychain -- --dry-run
npm run readiness:staging-auth:keychain
npm run audit:staging:auth-states
npm run audit:staging:auth-smoke
npm run test:e2e:seed
npm run readiness:canary-preflight
```

Ordre de travail:
1. Verifier le contexte docs et l'etat courant du repo sans modifier les secrets.
2. Executer `npm run readiness:staging-auth:keychain -- --dry-run`.
   - Si une entree Keychain manque, bloquer avec le service/account manquant, sans demander ni afficher la valeur.
   - Si tout est present, continuer.
3. Executer `npm run readiness:staging-auth:keychain`.
   - Cette commande peut synchroniser les users Better Auth staging, puis regenerer les storage states.
   - Elle ne doit pas etre remplacee par `npm run test:staging:auth` brut sauf si les env E2E sont deja explicitement injectees dans le shell courant.
4. Executer `npm run audit:staging:auth-states`.
   - Les storage states doivent contenir les cookies Better Auth attendus pour `staging.gyroly.com`.
   - Les cookies Clerk legacy doivent etre absents pour cette rehearsal active.
5. Executer `npm run audit:staging:auth-smoke`.
   - Verifier buyer, seller, admin, routes refusees et routes autorisees.
   - Capturer les erreurs console critiques, redirects auth et screenshots produits.
6. Executer `npm run test:e2e:seed` seulement apres auth verte.
   - Attendu: `test-results/e2e-fixtures.json`.
   - Si la seed refuse staging ou manque une DB/test account, bloquer avec la cause exacte.
7. Executer `npm run readiness:canary-preflight`.
   - Si `GYROLY_STAGING_CANARY_GO=true` manque, ne pas forcer: documenter que les mutations staging commerce restent bloquees jusqu'a owner canari + matrice complete.
8. Reprendre C9:
   - staging/sandbox-first;
   - pas de production mutation;
   - journaliser ce qui est maintenant debloque pour E1/E2/E3.
9. Si C9 est vert, proposer le prochain checkpoint executable:
   - E1 returns/disputes/refunds staging;
   - E2 admin sourcing/Leboncoin staging ou sandbox;
   - E3 favoris/notifications navigateur.

Traitement du sujet Trustap webhook:
- Ne pas en faire le premier axe de cette mission.
- Le garder comme gate secondaire pour declarer E1 complet en production.
- Si les checks post-livraison exigent des evenements async Trustap (`delivered`, `funds_released`, refund/dispute), verifier l'etat `trustap_webhook_events` avant de conclure.
- Si le canal webhook Trustap reste non prouve, classer la preuve production comme incomplete plutot que bloquer le travail auth/fixtures/staging.

Interdictions:
- ne pas afficher de password, token, cookie, URL DB, signed URL ou provider key;
- ne pas modifier secrets, Keychain, Coolify, Trustap, Boxtal ou Cloudflare sans instruction explicite;
- ne pas declencher paiement live, remboursement, payout, label Boxtal, achat Leboncoin reel ou replay webhook production;
- ne pas creer une deuxieme ressource canari pour contourner un mutex;
- ne pas push/merge/deployer dans cette mission;
- ne pas patcher l'app pendant le rehearsal C9, sauf si la mission est explicitement convertie en fix mission.

Sortie attendue:
- etat auth Keychain: present/missing par role, sans valeurs;
- storage states regeneres ou raison de blocage;
- audit cookies Better Auth: passe/bloque;
- auth smoke: passe/bloque avec artefacts;
- fixture registry: present/missing;
- canary preflight: passe/bloque et decision C9;
- prochain checkpoint recommande;
- blocages restants avec commande sure suivante.

Critere done:
Declarer `done` seulement si le chemin auth/fixtures de C9 est clarifie et que l'etat final permet soit de lancer un rehearsal C9, soit de nommer un blocage concret non resoluble localement.
