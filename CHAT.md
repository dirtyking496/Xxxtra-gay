# XXXTRA Live Chat

Serveur sans dépendance : `npm start` (Node 22.13 ou plus récent), tests avec `npm test`.

## Configuration

| Variable | Rôle |
|---|---|
| `CHAT_DB_PATH` | Fichier SQLite. **À placer sur un disque persistant**, sinon les messages sont perdus à chaque déploiement. Défaut : `xxxtra-chat.db`. |
| `CHAT_ADMIN_TOKEN` | Secret des routes de modération. Sans lui, elles sont fermées. |
| `CHAT_BLOCKED_WORDS` | Mots refusés, séparés par des virgules. |
| `CHAT_ORIGIN` | Site autorisé à écrire. Défaut : `https://xxxpourtoi.netlify.app`. |
| `PORT` | Défaut : 3000. |

Une seule instance du serveur doit utiliser la base.

## Déployer (Railway)

Utiliser `chat.Dockerfile` (le `Dockerfile` de la racine lance les avatars) :

- Dockerfile path : `chat.Dockerfile`
- Volume monté sur `/data`
- Healthcheck : `/api/health`
- Une seule réplique, dans une seule région
- Variable secrète : `CHAT_ADMIN_TOKEN`

## Relier le site Netlify

Le site appelle `/api/chat` sur son propre domaine. Une fois le serveur hébergé,
ajouter cette ligne au fichier `_redirects` publié à la racine du site, avec
l'adresse réelle du serveur :

```
/api/chat/*  https://ADRESSE-DU-SERVEUR/api/chat/:splat  200
```

## Routes

- `GET /api/chat` : les 100 derniers messages, conservés 24 h.
- `POST /api/chat` : `{name, text, adult: true}`. Réponse 409 si le pseudo est pris, 403 si la personne est bannie, 422 si un mot est bloqué.
- `POST /api/chat/report` : `{id, reason}`. Trois signalements d'adresses différentes masquent le message.
- `GET /api/chat/admin/reports` : messages signalés.
- `POST /api/chat/admin/moderate` : `{id, action}`, avec `delete`, `restore` ou `ban` (30 jours).

Les routes `admin` exigent `Authorization: Bearer <CHAT_ADMIN_TOKEN>`.

## Limites

- Le pseudo est réservé au navigateur par un cookie, pendant 24 h après le dernier message. Ce n'est pas un compte. Le site doit donc appeler `/api/chat` sur son propre domaine (redirection proxy Netlify).
- L'adresse IP vient de `X-Forwarded-For`, qu'un client peut falsifier s'il joint le serveur directement. Les bannissements et le seuil de signalement sont donc contournables. Seule une empreinte de l'adresse est enregistrée.
- `adult: true` est une simple déclaration, **pas une vérification d'âge**.
