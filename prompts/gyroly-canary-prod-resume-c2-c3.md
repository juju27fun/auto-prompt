# Gyroly canary prod controlled reprise

Tu reprends une repetition canari production controlee sur `APP_VERCEL`.

Objectif global:
- reutiliser les resultats d'audit deja produits;
- ne pas refaire C0-C2 sauf smoke court de fraicheur;
- avancer vers C3/C4 uniquement si les garde-fous provider/paiement restent satisfaits;
- journaliser les preuves et effets de bord.

Etat acquis a traiter comme source de verite initiale, sauf si une verification courte prouve le contraire:
- C0 preflight prod: Better Auth OK, comptes test OK, sessions OK, runtime OK.
- C1 offre canari prod creee:
  - offerId: `315f2198-6c7e-4c96-9a86-ee30b627ac89`
  - checkout: `https://gyroly.com/fr/paiement?offerId=315f2198-6c7e-4c96-9a86-ee30b627ac89`
  - produit: `PROD AUDIT Lifecycle Phone 128 Go`
  - prix: `1,00 EUR`
  - vendeur: `test-seller-trustap@gyroly.com`
  - source: `GYROLY`
  - artefacts:
    - `/Users/julienleboulch/Documents/APP_VERCEL/test-results/production-canary-audit/2026-06-27-better-auth-preflight/c1-offer/2026-06-27-better-auth-c1.json`
    - `/Users/julienleboulch/Documents/APP_VERCEL/test-results/production-canary-audit/2026-06-27-better-auth-preflight/c1-offer/2026-06-27-better-auth-c1-postcheck.json`
- C2 checkout buyer valide sans creation de commande:
  - compte buyer: `test-buyer-checkout@gyroly.com`
  - chemin FR canonique: `/fr/paiement`, pas `/fr/checkout`
  - total pickup observe: `5,28 EUR` = `1,00 + 3,88 + 0,40`
  - point relais observe: `ARS INFORMATIQUE`, `38 RUE MAUCONSEIL, 75001 PARIS`
  - bouton `Payer maintenant` visible et active apres selection relais
  - DB apres C2: `0` commande creee, `0` transaction Trustap creee, offre toujours `ACTIVE`
  - artefacts:
    - `/Users/julienleboulch/Documents/APP_VERCEL/test-results/production-canary-audit/2026-06-27-better-auth-preflight/c2-checkout-ready.png`
    - `/Users/julienleboulch/Documents/APP_VERCEL/test-results/production-canary-audit/2026-06-27-better-auth-preflight/c2-checkout-pickup-ready.png`

Prochaine conduite attendue:
1. Faire un smoke C2 tres court:
   - verifier que l'offre est encore achetable/ACTIVE;
   - verifier que le checkout buyer charge encore sur `/fr/paiement?offerId=...`;
   - verifier total, relais ou readiness paiement sans cliquer sur paiement si le mode provider n'est pas clairement safe;
   - verifier en lecture seule qu'aucun ordre/transaction n'existe avant action C3.
2. Inspecter la configuration/provider pour prouver si Trustap est stage/test ou live.
3. Si et seulement si Trustap est prouve stage/test, preparer puis executer le minimum C3/C4 autorise:
   - creer la session Trustap depuis le checkout;
   - verifier que la page Trustap est bien test/stage avant toute saisie carte;
   - utiliser uniquement le scenario test `success_visa_4242` si la page est clairement test/stage;
   - verifier commande, transaction, offre, notifications, dashboards.
4. Si Trustap est live, ambigu, ou si une carte/paiement reel serait necessaire, bloquer et produire la decision requise.

Interdictions sans instruction humaine plus precise:
- paiement live reel;
- usage d'une vraie carte;
- generation d'etiquette Boxtal reelle;
- changement de secrets/env/prod infra;
- reset destructif ou rewrite d'historique;
- contact humain/tiers manuel.

Sortie attendue a chaque checkpoint:
- ce qui a ete reutilise depuis C0-C2;
- ce qui a ete reverifie;
- IDs crees ou confirmes;
- effets de bord DB/provider;
- artefacts nouveaux;
- prochain checkpoint recommande.
