# Mettre le bot en ligne (Railway)

Objectif : le bot tourne 24h/24 sur un serveur, sans ton ordinateur.
Compte environ 15 minutes, tout se fait depuis le navigateur.

---

## Avant de commencer, prépare 3 informations

Note-les quelque part, tu vas les coller à l'étape 4.

| Quoi | Où la trouver |
|---|---|
| **Token du bot Telegram** | Telegram → écris à **@BotFather** → `/mybots` → « Alerte tennis » → *API Token* |
| **Ton identifiant de conversation** | Voir l'encadré ci-dessous |
| **Clé api-tennis** | Sur api-tennis.com, dans ton compte (elle commence par `1a20a6…`) |

> **Trouver ton identifiant de conversation Telegram**
> 1. Sur Telegram, cherche **@userinfobot** et écris-lui n'importe quoi.
> 2. Il te répond avec un numéro : `Id: 123456789`. C'est celui-là.
> 3. Écris aussi un message à ton bot « Alerte tennis » — sans ça, il n'a pas
>    le droit de t'écrire en premier.

---

## Étape 1 — Créer le compte

Va sur **railway.com**, clique sur *Login*, choisis **« Continue with GitHub »**.
Autorise Railway à voir tes dépôts.

## Étape 2 — Créer le projet

1. Clique sur **New Project**
2. Choisis **Deploy from GitHub repo**
3. Sélectionne le dépôt **sos-craving-privacy**

## Étape 3 — Indiquer où se trouve le bot

Le dépôt contient aussi ton site, donc il faut préciser deux choses.
Ouvre l'onglet **Settings** du service :

- **Branch** : `claude/tennis-alert-system-lrkg0z`
- **Root Directory** : `tennis-alert`

## Étape 4 — Coller tes 3 clés

Onglet **Variables** → *New Variable*, une par une :

```
TELEGRAM_BOT_TOKEN   = (ton token @BotFather)
TELEGRAM_CHAT_ID     = (ton numéro @userinfobot)
API_TENNIS_KEY       = (ta clé api-tennis)
```

Rien d'autre à ajouter : tous les autres réglages ont déjà une valeur par défaut.

## Étape 5 — Garder la mémoire du bot

Sans ça, le bot oublie les alertes déjà envoyées à chaque redémarrage et peut
te renvoyer deux fois la même — exactement le défaut de ton ancien bot.

Onglet **Settings** → **Volumes** → *Add Volume* → chemin de montage : `/data`

## Étape 6 — Lancer

Clique sur **Deploy**. Au bout d'une minute, ouvre l'onglet **Deploy Logs**.
Tu dois voir :

```
Source : api-tennis · 1/1 règle(s) active(s)
Surveillance démarrée (vérification toutes les 15 s). Ctrl+C pour arrêter.
```

C'est bon : le bot tourne. Il t'écrira sur Telegram quand un match remplira tes
conditions.

---

## Si ça ne marche pas

Regarde la dernière ligne des **Deploy Logs** :

| Message | Cause | Solution |
|---|---|---|
| `TELEGRAM_BOT_TOKEN est vide` | Une variable manque | Étape 4 |
| `Telegram a refusé le message : chat not found` | Mauvais identifiant, ou tu n'as jamais écrit à ton bot | Écris un message à ton bot |
| `api-tennis a répondu HTTP 403` | Clé invalide ou abonnement expiré | Vérifie ton compte api-tennis |
| `Fichier de règles introuvable` | Le *Root Directory* n'est pas bon | Étape 3 |

## Combien ça coûte

- **Railway** : environ 5 $/mois pour un service allumé en permanence.
- **api-tennis** : gratuit jusqu'au **9 septembre 2026**, payant ensuite.

## Vérifier plus ou moins souvent

Onglet **Variables**, ajoute `POLL_INTERVAL_SECONDS` :

| Valeur | Réactivité | Appels par jour |
|---|---|---|
| `10` | maximale | ~8 600 |
| `15` | défaut | ~5 800 |
| `60` | économe | ~1 400 |

À surveiller si ton abonnement api-tennis limite le nombre d'appels.

## Arrêter le bot

Onglet **Settings** → *Remove service*. Ou mets `DRY_RUN` à `true` dans les
variables : il continue de tourner mais n'envoie plus rien.
