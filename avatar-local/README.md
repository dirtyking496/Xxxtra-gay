# XXXTRA Avatar — version statique sans compte

Ce dossier est une application web autonome. Il n'utilise ni FastAPI, ni fonction serveur, ni API distante, ni compte tiers.

## Déploiement Vercel

- Dépôt : `dirtyking496/Xxxtra-gay`
- Branche : `feature/xxxtra-local-editor`
- Root Directory : `avatar-local`
- Framework Preset : Other
- Build Command : vide
- Output Directory : vide (par défaut)
- Install Command : vide

Déployer en Preview et ouvrir l'URL fournie. Le fichier `index.html` est la page d'accueil.

## Fonctions

- Import local JPG, PNG, WebP.
- Six styles visuels.
- Réglages luminosité, contraste, saturation et température.
- Comparaison avant/après avec curseur.
- Export PNG.
- Limite d'import de 15 Mo.

## Confidentialité et limites

La photo est lue et traitée dans le navigateur, sans envoi vers un serveur. L'export est généré dans le navigateur.

Les six styles sont des filtres et des superpositions, pas une génération IA. Ils ne reconstruisent pas le visage et ne créent pas de nouveaux détails. Le module fonctionne sans inscription et sans abonnement, mais ne fournit pas les capacités d'un modèle de diffusion.
