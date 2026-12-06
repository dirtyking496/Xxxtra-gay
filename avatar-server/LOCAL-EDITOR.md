# XXXTRA Avatar — éditeur local

Cette version ajoute un éditeur photo exécuté dans le navigateur, sans fournisseur IA, compte tiers, clé API ni téléversement de la photo.

## Ouvrir l'éditeur

Après déploiement de ce dossier FastAPI, ouvrir `/` ou `/editor`.

## Fonctions incluses

- Import local JPG, PNG et WebP (limite 15 Mo).
- Six préréglages : cinématique, cyberpunk néon, luxe doré, streetwear, holographique bleu et rétro.
- Réglages de luminosité, contraste, saturation et température.
- Comparaison visuelle avant/après.
- Export PNG.

## Confidentialité et limites

Le fichier est lu par le navigateur et dessiné dans un canvas local. Le code de l'éditeur ne fait aucun appel réseau pour traiter l'image. Le bouton d'export crée le PNG localement.

Les préréglages sont des filtres et des superpositions graphiques, pas une génération d'image par IA. Ils ne changent pas la forme du visage, ne créent pas de nouveaux détails et ne remplacent pas un modèle de diffusion. Le endpoint distant `POST /api/avatar` demeure séparé et continue d'exiger sa configuration d'API; l'éditeur local n'en dépend pas.

## Déploiement Vercel

- Root Directory : `avatar-server`
- Framework / runtime : configuration FastAPI existante du projet.
- Aucune variable `HF_SPACE_ID`, `HF_TOKEN` ou `AVATAR_API_KEY` n'est nécessaire pour utiliser `/` ou `/editor`.
- Les variables restent nécessaires uniquement pour l'ancien endpoint distant `/api/avatar`.

Tester d'abord sur un déploiement Preview. Cette branche ne modifie pas `main` et ne remplace pas la production.
