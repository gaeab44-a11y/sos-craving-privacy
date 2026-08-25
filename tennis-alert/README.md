# tennis-alert 🎾

Reçois une notification Telegram **dès qu'un match de tennis en direct remplit
les conditions que tu as définies**. Les conditions portent aussi bien sur
l'instantané du score (balle de match, tie-break, set décisif) que sur ce qui
s'est accumulé depuis le début du set : jeux passés par 40A, balles de break
jouées, pourcentage de première balle.

- Aucune dépendance npm — uniquement Node.js 20+.
- Les conditions se décrivent dans un simple fichier JSON, sans toucher au code.
- Chaque alerte n'est envoyée **qu'une fois** par match (mémoire persistante).
- Un mode démo permet de tout tester sans clé API ni compte Telegram.
- Un mode `--explain` montre, match par match, quelle condition bloque.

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

Tout se passe dans `rules.json`. La règle active par défaut est celle-ci :

```json
{
  "id": "3e-set-sous-tension",
  "label": "3e set sous tension",
  "enabled": true,
  "repeat": false,
  "when": {
    "status": "live",
    "currentSet": 3,
    "minGamesInSet": 5,
    "deuceGames": { "min": 4 },
    "breakPoints": { "min": 6, "inAtLeastGames": 3 },
    "firstServePercent": { "below": 55 }
  }
}
```

→ *au 3ᵉ set, après au moins 5 jeux joués, au moins 4 jeux passés par 40A et au
moins 6 balles de break réparties sur au moins 3 jeux, avec un joueur sous 55 %
de première balle.*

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
| `currentSet` | `3` | Numéro du set en cours (décisif ou non). |
| `deuceGames` | `{ "min": 4 }` | Jeux passés par 40A (égalité) dans le set. |
| `breakPoints` | `{ "min": 6, "inAtLeastGames": 3 }` | Balles de break jouées, et leur répartition. |
| `firstServePercent` | `{ "below": 55 }` | Pourcentage de première balle. |

Toute condition inconnue est refusée au démarrage — `npm run check` te le dira
avant que tu ne rates une alerte.

### Les trois conditions cumulées

`deuceGames`, `breakPoints` et `firstServePercent` ne se lisent pas sur le score
affiché : elles se reconstituent depuis **l'historique point par point** du
match. Trois choses à savoir :

1. **Portée.** Par défaut, le compteur porte sur le **set en cours**. Ajoute
   `"scope": "match"` pour compter depuis le début du match :
   `{ "min": 12, "scope": "match" }`.
2. **Façon de compter les balles de break.** Chaque *état de score* où le
   relanceur est à un point de gagner le jeu compte pour une balle de break.
   Deux avantages successifs dans le même jeu font donc deux balles de break, et
   un 0-40 suivi de 15-40 en fait deux (deux points joués sur balle de break) —
   c'est la convention des statistiques officielles. `inAtLeastGames` exige en
   plus qu'elles soient réparties sur N jeux différents.
3. **Qui, pour la première balle.** `"who"` vaut `any` (défaut : au moins un des
   deux joueurs), `all` (les deux), `server`, `returner`, ou `0` / `1` pour
   viser un côté précis.

Ces conditions coûtent **un appel API supplémentaire** par match. Le programme ne
le fait que pour les matchs qui remplissent déjà toutes les autres conditions
(logique à trois valeurs : vrai / faux / indéterminé), et met le résultat en
cache pendant `DETAIL_TTL_SECONDS`. Concrètement, sur 40 matchs en direct, seuls
ceux qui sont vraiment au 3ᵉ set déclenchent un appel.

**Si la donnée manque, la règle ne se déclenche pas** — jamais l'inverse. Un
match dont on ignore le pourcentage de première balle ne passera pas la
condition, plutôt que de déclencher une fausse alerte.

### Mettre au point ses seuils

```bash
npm run explain              # pour chaque match : quelle règle passe, quoi bloque
npm run explain -- --verbose # le détail de chaque condition
```

```
── Corentin Moutet vs Alexander Bublik [sets 1-1 · set 3 : 3-2 · jeu 0-15]
   Moselle Open · Round of 16 · ATP
   ✅ 3e-set-sous-tension
        ✓ currentSet = 3 — observé : 3
        ✓ deuceGames = {"min":4} — observé : 4
        ✓ breakPoints = {"min":6,"inAtLeastGames":3} — observé : 7 sur 4 jeu(x)
        ✓ firstServePercent = {"below":55} — observé : 51% / 64%
```

C'est l'outil à utiliser si une règle ne se déclenche jamais : il dit
immédiatement si c'est le seuil qui est trop strict ou la donnée qui manque.

### Les règles livrées par défaut

| Règle | État | Se déclenche quand |
|---|---|---|
| `3e-set-sous-tension` | **active** | 3ᵉ set, ≥ 5 jeux joués, ≥ 4 jeux à 40A, ≥ 6 balles de break sur ≥ 3 jeux, < 55 % de première balle. |
| `balle-de-match` | désactivée | Un joueur ATP/WTA a une balle de match. |
| `set-decisif` | désactivée | Un match ATP/WTA entre dans son set décisif. |
| `jeu-decisif` | désactivée | Un tie-break démarre. |
| `remontada-possible` | désactivée | En 5 sets, un joueur mène 2 sets à 0. |
| `marathon` | désactivée | Un match dépasse 3 heures. |
| `mes-joueurs` | désactivée | Modèle à personnaliser avec tes joueurs. |

Les règles désactivées sont là comme exemples : passe `"enabled": true` pour en
activer une.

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
providers/  →  match.js   →  stats.js      →  rules/engine.js  →  state.js      →  notify/telegram.js
récupère       normalise     cumule 40A,      évalue les          anti-doublon     envoie
                             balles de break  règles
```

- **`src/providers/`** — accès à l'API de scores. `apiTennis.js` pour le direct,
  `mock.js` pour la démo. Pour changer de fournisseur, il suffit d'ajouter un
  fichier exposant `fetchRows()` et `normalize()`.
- **`src/match.js`** — le modèle commun (sets, jeux, points, serveur) et la
  logique de tennis : balle de break, de set, de match, tie-break, super
  tie-break.
- **`src/stats.js`** — reconstitue, depuis l'historique point par point, les
  jeux passés par 40A et les balles de break jouées, set par set ; lit aussi le
  pourcentage de première balle dans les statistiques du match.
- **`src/rules/engine.js`** — le mini-langage de conditions, sa validation, la
  logique à trois valeurs du pré-filtre et le mode `--explain`.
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
- **Disponibilité du pourcentage de première balle** : c'est la donnée la moins
  garantie des trois. Elle est cherchée dans les statistiques du match, avec une
  reconnaissance tolérante des noms de champs (`1st Serve`, `First Serve %`,
  `home_stat` / `player1`…), et elle **ne peut pas** se déduire du point par
  point : si l'API ne la fournit pas pour ton abonnement, la condition ne
  passera jamais. `npm run explain` l'affiche (`observé : ? / ?` quand elle
  manque) et `npm run dump` montre le bloc `statistics` brut ; l'adaptation se
  fait dans `extractFirstServePercent()` (`src/stats.js`).
- **Historique point par point** : si l'API ne le renvoie pas dans la réponse
  « livescore », le programme va chercher le détail du match
  (`method=get_fixtures&match_key=…`) uniquement pour les matchs candidats.

## 6. Tests

```bash
npm test    # 56 tests, sans réseau
```

Ils couvrent la logique de score (balles de break / set / match, tie-breaks), la
reconstitution des statistiques point par point, le moteur de règles, la lecture
de l'API, et des cycles complets : anti-doublon, cooldown, échec d'envoi, et
enrichissement (appels épargnés, cache, indisponibilité).

## 7. Déplacer le projet dans son propre dépôt

```bash
./scripts/eject.sh ~/projets/tennis-alert
```

Copie le dossier sans l'historique du dépôt d'origine, initialise un dépôt Git
propre et affiche les commandes à suivre pour le pousser sur GitHub.
