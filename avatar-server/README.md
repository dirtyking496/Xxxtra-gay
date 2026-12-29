# XXXTRA Avatar — Vercel

## Éditeur local (sans inscription)

L'éditeur photo autonome est servi par FastAPI sur `/` et `/editor`.
Il fonctionne sans Hugging Face, sans jeton API et sans téléversement de photo.
L'image est traitée dans le navigateur et l'export PNG est créé localement.

Le fichier `static/xxxtra-avatar.html` est inclus dans la fonction Python par
`vercel.json` via `includeFiles`.

### Déploiement

- Importer le dépôt `dirtyking496/Xxxtra-gay`.
- Choisir la branche `feature/xxxtra-local-editor`.
- Définir `avatar-server` comme Root Directory.
- Utiliser le runtime Python détecté par Vercel.
- Déployer en Preview avant toute promotion en production.
- Ouvrir l'URL Preview à la racine ou sur `/editor`.

Aucune variable d'environnement n'est requise pour l'éditeur local.

## API de génération distante facultative

L'ancien endpoint `POST /api/avatar` reste disponible, mais il est séparé de
l'éditeur local. Il nécessite :

- `AVATAR_API_KEY` : secret envoyé en Bearer.
- `HF_SPACE_ID` : identifiant du Space Gradio.
- `HF_TOKEN` : jeton Hugging Face, facultatif pour un Space public, sinon selon ses permissions.

Sans ces variables, l'éditeur local continue de fonctionner; seule la génération
distante demeure indisponible.

La photo est envoyée au Space comme fichier temporaire, puis supprimée du serveur
avec le résultat. Après 180 secondes sans réponse, l'API renvoie une erreur 504.
Les fonctions Vercel refusent par défaut les requêtes de plus de 4,5 Mo : réduire
la photo côté navigateur avant l'envoi.

## Tests

```sh
pip install -r requirements.txt gradio pytest httpx
pytest
```

Les tests remplacent le Space par un serveur Gradio local. Ils n'exécutent pas
Stable Diffusion.

## Routes

- `GET /` et `GET /editor` : éditeur local.
- `GET /api/health` : état de l'éditeur et de la configuration distante.
- `POST /api/avatar` : génération distante facultative, consentement requis.

## Limites

Les six styles locaux sont des filtres et des superpositions visuelles. Ils ne
constituent pas une génération IA, ne reconstruisent pas le visage et ne créent
pas de nouveaux détails. Pour une vraie transformation générative, il faudra un
moteur de modèle séparé avec une capacité GPU suffisante.
