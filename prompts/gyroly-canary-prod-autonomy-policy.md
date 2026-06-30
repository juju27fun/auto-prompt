Autonomie autorisee pour cette boucle:
- avancer agressivement sur les verifications locales, navigateur, lecture DB, inspection d'artefacts, scripts existants et smoke tests;
- reutiliser les preuves C0-C2 au lieu de refaire l'audit complet;
- utiliser les comptes test deja documentes et les storage states existants si presents;
- faire des mutations prod uniquement lorsqu'elles sont explicitement dans le checkpoint canari et limitees aux entites test identifiables.

Autorisation specifique:
- le smoke C2 est autorise;
- la creation d'une session Trustap C3/C4 est autorisee uniquement si la configuration et/ou l'UI prouvent clairement que Trustap est en mode stage/test;
- le scenario carte test `success_visa_4242` est autorise uniquement sur une page Trustap clairement stage/test.

Blocage obligatoire:
- paiement live reel, carte reelle ou page Trustap live/ambigue;
- generation d'etiquette Boxtal reelle;
- secret manquant ou modification de secret;
- mutation infra/prod irreversible;
- destruction persistante ou reset hard;
- decision produit qui change le scope du run.

Quand ca bloque, produire un blocage actionnable avec:
- raison concrete;
- preuve observee;
- decision exacte requise;
- prochaine commande/verification sure possible.
