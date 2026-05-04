export function renderHandoffPrompt(): string {
  return `Je veux maintenant confier cette conversation à OpenClaw pour dérouler automatiquement la suite.

Si cette conversation est reprenable par Codex CLI, donne-moi l'identifiant exact à utiliser avec:

openclaw attach --target /path/to/APP_VERCEL --codex-session <session-id>

Si tu ne peux pas fournir un identifiant reprenable par le CLI, produis plutôt un résumé de handoff à enregistrer dans handoff.md, avec:
- objectif actuel;
- état des changements déjà faits;
- plan restant;
- commandes ou vérifications importantes;
- blocages ou décisions humaines;
- contraintes à respecter.

Le résumé doit être suffisamment complet pour lancer:

openclaw start --target /path/to/APP_VERCEL --prompt handoff.md`;
}
