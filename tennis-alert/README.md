# tennis-alert 🎾

Reçois une notification Telegram **dès qu'un match de tennis en direct remplit
les conditions que tu as définies** : balle de match, set décisif, tie-break,
adversaire mené 2 sets à 0, match qui dépasse 3 heures, ou n'importe quelle
combinaison de ces critères.

- Aucune dépendance npm — uniquement Node.js 20+.
- Les conditions se décrivent dans un simple fichier JSON, sans toucher au code.
- Chaque alerte n'est envoyée **qu'une fois** par match (mémoire persistante).
- Un mode démo permet de tout tester sans clé API ni compte Telegram.

---

## 1. Démarrage rapide

```bash
npm run demo     # rejoue 3 matchs de test, affiche les alertes dans la console
```

Aucune configuration nécessaire : c'est le meilleur moyen de voir à quoi
ressemblent les messages et de valider tes règles.

## 2. Configuration réelle

```bash
cp .env.example .env
```

### a. Le bot Telegram (2 minutes)

1. Sur Telegram, écris à **@BotFather** → `/newbot` → choisis un nom.
   Il te renvoie un token du type `123456789:AAE...` → `TELEGRAM_BOT_TOKEN`.
2. **Envoie un message à ton bot** (« salut »), sinon il n'a pas le droit de
   t'écrire en premier.
3. Récupère ton identifiant de conversation :

```bash
npm run telegram:whoami     # affiche TELEGRAM_CHAT_ID=...
npm run telegram:test       # envoie un message de vérification
```

### b. La source des scores

Le fournisseur par défaut est [api-tennis.com](https://api-tennis.com) : crée un
compte, récupère la clé et mets-la dans `API_TENNIS_KEY`. C'est le seul élément
payant du projet (il existe une période d'essai gratuite).

```bash
npm run check    # valide la configuration et les règles
npm run dump     # affiche les matchs en direct, bruts et normalisés
```

`npm run dump` est l'outil à utiliser si quelque chose semble mal interprété :
il montre côte à côte ce que renvoie l'API et ce que le programme en comprend.

### c. Lancer la surveillance

```bash
npm start        # boucle en continu (vérification toutes les 60 s)
npm run once     # une seule vérification, pour un cron
```

---

## 3. Écrire ses règles

Tout se passe dans `rules.json`. Une règle ressemble à ceci :

```json
{
  "id": "balle-de-match",
  "label": "Balle de match !",
  "enabled": true,
  "repeat": false,
  "cooldownMinutes": 120,
  "when": {
    "status": "live",
    "matchPoint": true,
    "category": ["ATP", "WTA"]
  }
}
```

| Champ | Rôle |
|---|---|
| `id` | Identifiant unique (sert à la mémoire anti-doublon). |
| `label` | Titre affiché en haut du message Telegram. |
| `enabled` | `false` pour désactiver sans supprimer. |
| `repeat` | `false` (défaut) : une seule alerte par match. `true` : peut se répéter. |
| `cooldownMinutes` | Délai minimum entre deux alertes si `repeat` vaut `true`. |
| `when` | Les conditions à remplir. |

### Combiner les conditions

- Plusieurs clés dans un même objet = **ET** (toutes doivent être vraies).
- `"all": [...]` = ET · `"any": [...]` = OU · `"not": {...}` = négation.

```json
"when": {
  "player": ["Alcaraz", "Swiatek"],
  "any": [
    { "matchPoint": true },
    { "all": [{ "inDecider": true }, { "breakPoint": true }] }
  ]
}
```
→ *un de mes deux joueurs, et (balle de match **ou** balle de break dans le set
décisif)*.

### Conditions disponibles

| Condition | Exemple | Signification |
|---|---|---|
| `player` | `["Alcaraz", "Sinner"]` | Un des joueurs correspond (accents et casse ignorés). |
| `tournament` | `"Roland"` | Le tournoi contient ce texte. |
| `round` | `["Final", "Semi"]` | Le tour du tournoi. |
| `category` | `["ATP", "WTA"]` | `ATP`, `WTA`, `CHALLENGER`, `ITF`, `AUTRE`. |
| `doubles` | `false` | Simple ou double. |
| `status` | `"live"` | `live`, `finished`, `scheduled`. |
| `setsLead` | `2` | Un joueur mène d'au moins N sets. |
| `setScore` | `"2-0"` | Score en sets exact, dans un sens ou l'autre. |
| `inDecider` | `true` | Le set décisif est en cours (3ᵉ en BO3, 5ᵉ en BO5). |
| `tiebreak` | `true` | Un jeu décisif est en cours. |
| `breakPoint` | `true` | Balle de break pour le relanceur. |
| `setPoint` | `true` | Balle de set pour l'un des deux. |
| `matchPoint` | `true` | Balle de match pour l'un des deux. |
| `gamesLead` | `3` | Écart d'au moins N jeux dans le set en cours. |
| `minGamesInSet` | `10` | Set en cours qui s'éternise (N jeux joués). |
| `minDurationMinutes` | `180` | Match commencé il y a au moins N minutes. |
| `bestOf` | `5` | Format du match (3 ou 5 sets). |

Toute condition inconnue est refusée au démarrage — `npm run check` te le dira
avant que tu ne rates une alerte.

### Les règles livrées par défaut

| Règle | Se déclenche quand |
|---|---|
| `balle-de-match` | Un joueur ATP/WTA a une balle de match. |
| `set-decisif` | Un match ATP/WTA entre dans son set décisif. |
| `jeu-decisif` | Un tie-break démarre (peut se répéter, 45 min d'écart). |
| `remontada-possible` | En 5 sets, un joueur mène 2 sets à 0. |
| `marathon` | Un match dépasse 3 heures. |
| `mes-joueurs` | *(désactivée)* Modèle à personnaliser avec tes joueurs. |

---

## 4. Où faire tourner le programme

| Solution | Réactivité | Remarque |
|---|---|---|
| `npm start` sur un VPS / Raspberry Pi / Mac allumé | ~60 s | Le plus fiable. |
| Docker : `docker build -t tennis-alert . && docker run --env-file .env -v tennis:/data tennis-alert` | ~60 s | Idem, isolé. |
| GitHub Actions (`.github/workflows/watch.yml`) | 10 à 25 min | Sans serveur, mais les crons GitHub sont souvent en retard : les balles de match seront ratées. |

Le mode GitHub Actions est fourni pour les règles « lentes » (`marathon`,
`remontada-possible`). Pour les moments chauds d'un match, il faut un processus
qui tourne en continu.

---

## 5. Comment ça marche

```
providers/  →  match.js   →  rules/engine.js  →  state.js  →  notify/telegram.js
récupère       normalise     évalue les règles   anti-doublon   envoie
```

- **`src/providers/`** — accès à l'API de scores. `apiTennis.js` pour le direct,
  `mock.js` pour la démo. Pour changer de fournisseur, il suffit d'ajouter un
  fichier exposant `fetchRows()` et `normalize()`.
- **`src/match.js`** — le modèle commun (sets, jeux, points, serveur) et la
  logique de tennis : balle de break, de set, de match, tie-break, super
  tie-break.
- **`src/rules/engine.js`** — le mini-langage de conditions et sa validation.
- **`src/state.js`** — `.state.json`, écrit de façon atomique : quelles alertes
  ont déjà été envoyées, et quand chaque match a été vu pour la première fois.
- **`src/notify/telegram.js`** — envoi avec 3 tentatives ; une coupure réseau
  n'interrompt pas la surveillance.

### Points de vigilance

- **Meilleur des 5 sets** : déduit du tournoi (Grand Chelem masculin en simple).
  Ça influence `inDecider` et `matchPoint`.
- **Durée du match** : calculée depuis l'heure officielle de l'API ; si celle-ci
  est absente ou aberrante, le programme retombe sur l'heure à laquelle il a vu
  le match pour la première fois. Une durée peut donc être sous-estimée au
  premier lancement.
- **Noms des champs de l'API** : la lecture est défensive (champs manquants
  tolérés), mais si api-tennis fait évoluer son format, `npm run dump` permet de
  voir immédiatement ce qui ne correspond plus, et l'adaptation se fait dans le
  seul fichier `src/providers/apiTennis.js`.

## 6. Tests

```bash
npm test    # 32 tests, sans réseau
```

Ils couvrent la logique de score (balles de break / set / match, tie-breaks),
le moteur de règles, la lecture de l'API, et un cycle complet avec anti-doublon,
cooldown et échec d'envoi.

## 7. Déplacer le projet dans son propre dépôt

```bash
./scripts/eject.sh ~/projets/tennis-alert
```

Copie le dossier sans l'historique du dépôt d'origine, initialise un dépôt Git
propre et affiche les commandes à suivre pour le pousser sur GitHub.
