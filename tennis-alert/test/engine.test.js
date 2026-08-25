import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMatch } from '../src/match.js';
import { evaluate, matchingRules, normalizeRule, validateRules, loosely } from '../src/rules/engine.js';

const alcarazSinner = buildMatch({
  id: '1',
  tournament: 'US Open',
  round: 'Quarter-finals',
  category: 'ATP',
  players: [{ name: 'Carlos Alcaraz' }, { name: 'Jannik Sinner' }],
  status: 'live',
  sets: [{ a: 6, b: 4 }, { a: 7, b: 6 }, { a: 5, b: 4 }],
  setsWon: [2, 0],
  currentSet: 3,
  games: [5, 4],
  points: { a: '40', b: '30' },
  server: 1,
  bestOf: 5,
  durationMinutes: 151,
});

test('comparaison souple : casse et accents ignorés', () => {
  assert.equal(loosely('Roland-Garros', 'roland'), true);
  assert.equal(loosely('Léa Bôé', 'lea boe'), true);
  assert.equal(loosely('Sinner', 'alcaraz'), false);
  assert.equal(loosely('Sinner', ''), false);
});

test('les clés d’un même objet sont combinées en ET', () => {
  assert.equal(evaluate(alcarazSinner, { category: 'ATP', setScore: '2-0' }), true);
  assert.equal(evaluate(alcarazSinner, { category: 'WTA', setScore: '2-0' }), false);
});

test('setScore accepte les deux sens', () => {
  assert.equal(evaluate(alcarazSinner, { setScore: '0-2' }), true);
  assert.equal(evaluate(alcarazSinner, { setScore: '2-1' }), false);
});

test('any, all et not', () => {
  assert.equal(evaluate(alcarazSinner, { any: [{ tiebreak: true }, { setsLead: 2 }] }), true);
  assert.equal(evaluate(alcarazSinner, { all: [{ player: 'Sinner' }, { inDecider: false }] }), true);
  assert.equal(evaluate(alcarazSinner, { not: { category: 'ATP' } }), false);
});

test('conditions de jeu : balle de match et balle de break', () => {
  assert.equal(evaluate(alcarazSinner, { matchPoint: true }), true);
  assert.equal(evaluate(alcarazSinner, { breakPoint: true }), true, 'Alcaraz relance et mène 40-30');
  assert.equal(evaluate(alcarazSinner, { tiebreak: true }), false);
});

test('durée et jeux joués', () => {
  assert.equal(evaluate(alcarazSinner, { minDurationMinutes: 150 }), true);
  assert.equal(evaluate(alcarazSinner, { minDurationMinutes: 240 }), false);
  assert.equal(evaluate(alcarazSinner, { minGamesInSet: 9 }), true);
  assert.equal(evaluate(alcarazSinner, { minGamesInSet: 12 }), false);
});

test('inDecider dépend du format du match', () => {
  assert.equal(evaluate(alcarazSinner, { inDecider: true }), false, '3e set sur 5 n’est pas décisif');
  const bo3 = buildMatch({ ...alcarazSinner, bestOf: 3, currentSet: 3 });
  assert.equal(evaluate(bo3, { inDecider: true }), true);
});

test('une expression vide ne filtre rien, une condition inconnue est fausse', () => {
  assert.equal(evaluate(alcarazSinner, {}), true);
  assert.equal(evaluate(alcarazSinner, { surfaceEnTerreBattue: true }), false);
});

test('validateRules signale les règles cassées', () => {
  const problems = validateRules([
    normalizeRule({ id: 'ok', when: { matchPoint: true } }, 0),
    normalizeRule({ id: 'vide' }, 1),
    normalizeRule({ id: 'inconnue', when: { pluie: true } }, 2),
    normalizeRule({ id: 'ok', when: { setsLead: 1 } }, 3),
  ]);
  assert.equal(problems.length, 3);
  assert.match(problems.join('\n'), /vide/);
  assert.match(problems.join('\n'), /condition inconnue/);
  assert.match(problems.join('\n'), /double/);
});

test('matchingRules ignore les règles désactivées', () => {
  const rules = [
    normalizeRule({ id: 'active', when: { matchPoint: true } }, 0),
    normalizeRule({ id: 'inactive', enabled: false, when: { matchPoint: true } }, 1),
  ];
  assert.deepEqual(matchingRules(alcarazSinner, rules).map((r) => r.id), ['active']);
});

test('le fichier rules.json livré est valide', async () => {
  const { loadRules } = await import('../src/index.js');
  const rules = loadRules(new URL('../rules.json', import.meta.url).pathname);
  assert.ok(rules.length > 0);
});

// ---------------------------------------------------------------------------
// Conditions cumulées (40A, balles de break, première balle)
// ---------------------------------------------------------------------------

import { analysePointByPoint } from '../src/stats.js';
import { couldMatch, usesDeepConditions, explain, evaluateWithUnknown } from '../src/rules/engine.js';

// Construit un 3e set : `deuce` jeux passés par 40A et `bpGames` jeux
// contenant chacun deux balles de break.
function troisiemeSet({ games = 5, deuce = 4, bpGames = 3 }) {
  const pointByPoint = [];
  for (let i = 1; i <= games; i += 1) {
    const scores = ['15 - 0', '30 - 15', '30 - 30'];
    if (i <= deuce) scores.push('40 - 40');
    // Le premier joueur sert les jeux impairs ; on met les balles de break
    // du côté du relanceur pour qu'elles soient comptées.
    const server = i % 2 === 1 ? 'First Player' : 'Second Player';
    if (i <= bpGames) {
      scores.push(server === 'First Player' ? '30 - 40' : '40 - 30');
      scores.push(server === 'First Player' ? '40 - A' : 'A - 40');
    }
    pointByPoint.push({
      set_number: 'Set 3',
      number_game: String(i),
      player_served: server,
      points: scores.map((score) => ({ score })),
    });
  }
  return analysePointByPoint(pointByPoint);
}

function matchTendu(overrides = {}) {
  const { statsOptions = {}, ...rest } = overrides;
  return buildMatch({
    id: 'tendu',
    tournament: 'Moselle Open',
    category: 'ATP',
    players: [{ name: 'Corentin Moutet' }, { name: 'Alexander Bublik' }],
    status: 'live',
    sets: [{ a: 6, b: 4 }, { a: 4, b: 6 }, { a: 3, b: 2 }],
    setsWon: [1, 1],
    currentSet: 3,
    games: [3, 2],
    points: { a: '0', b: '15' },
    server: 1,
    bestOf: 3,
    stats: troisiemeSet(statsOptions),
    firstServe: [51, 64],
    ...rest,
  });
}

const REGLE_DEMANDEE = {
  status: 'live',
  currentSet: 3,
  minGamesInSet: 5,
  deuceGames: { min: 4 },
  breakPoints: { min: 6, inAtLeastGames: 3 },
  firstServePercent: { below: 55 },
};

test('la règle demandée passe quand toutes les conditions sont réunies', () => {
  assert.equal(evaluate(matchTendu(), REGLE_DEMANDEE), true);
});

test('la règle demandée échoue si un seul critère manque', () => {
  assert.equal(evaluate(matchTendu({ statsOptions: { deuce: 3 } }), REGLE_DEMANDEE), false, '3 jeux à 40A');
  assert.equal(evaluate(matchTendu({ statsOptions: { bpGames: 2 } }), REGLE_DEMANDEE), false, '4 BP sur 2 jeux');
  assert.equal(evaluate(matchTendu({ firstServe: [61, 64] }), REGLE_DEMANDEE), false, '1re balle trop haute');
  assert.equal(evaluate(matchTendu({ currentSet: 2 }), REGLE_DEMANDEE), false, 'pas le 3e set');
  assert.equal(evaluate(matchTendu({ games: [2, 2] }), REGLE_DEMANDEE), false, 'moins de 5 jeux joués');
});

test('balles de break : le nombre et la répartition comptent tous les deux', () => {
  const match = matchTendu({ statsOptions: { bpGames: 3 } });
  assert.equal(evaluate(match, { breakPoints: { min: 6, inAtLeastGames: 3 } }), true);
  assert.equal(evaluate(match, { breakPoints: { min: 6, inAtLeastGames: 4 } }), false, 'réparties sur 3 jeux seulement');
  assert.equal(evaluate(match, { breakPoints: { min: 7 } }), false);
});

test('première balle : le choix du joueur concerné', () => {
  const match = matchTendu();
  assert.equal(evaluate(match, { firstServePercent: { below: 55, who: 'any' } }), true);
  assert.equal(evaluate(match, { firstServePercent: { below: 55, who: 'all' } }), false, 'seul Moutet est sous 55');
  assert.equal(evaluate(match, { firstServePercent: { below: 55, who: 0 } }), true);
  assert.equal(evaluate(match, { firstServePercent: { below: 55, who: 1 } }), false);
  // Bublik sert : le relanceur est Moutet, à 51 %.
  assert.equal(evaluate(match, { firstServePercent: { below: 55, who: 'returner' } }), true);
  assert.equal(evaluate(match, { firstServePercent: { below: 55, who: 'server' } }), false);
});

test('une statistique absente ne vaut jamais « condition remplie »', () => {
  const sansStats = matchTendu({ stats: null, firstServe: [null, null] });
  assert.equal(evaluate(sansStats, { deuceGames: { min: 1 } }), false);
  assert.equal(evaluate(sansStats, { breakPoints: { min: 1 } }), false);
  assert.equal(evaluate(sansStats, { firstServePercent: { below: 99 } }), false);
});

test('le pré-filtre garde les matchs dont seules les stats manquent', () => {
  const sansStats = matchTendu({ stats: null, firstServe: [null, null] });
  assert.equal(couldMatch(sansStats, REGLE_DEMANDEE), true, 'candidat : il faut aller chercher le détail');
  assert.equal(evaluateWithUnknown(sansStats, REGLE_DEMANDEE), null, 'indéterminé');

  const mauvaisSet = matchTendu({ stats: null, firstServe: [null, null], currentSet: 2 });
  assert.equal(couldMatch(mauvaisSet, REGLE_DEMANDEE), false, 'inutile d’appeler l’API');
});

test('le pré-filtre gère la négation sans se tromper', () => {
  const sansStats = matchTendu({ stats: null, firstServe: [null, null] });
  assert.equal(couldMatch(sansStats, { not: { deuceGames: { min: 4 } } }), true);
  assert.equal(couldMatch(sansStats, { any: [{ currentSet: 9 }, { deuceGames: { min: 4 } }] }), true);
  assert.equal(couldMatch(sansStats, { all: [{ currentSet: 9 }, { deuceGames: { min: 4 } }] }), false);
});

test('usesDeepConditions repère les conditions imbriquées', () => {
  assert.equal(usesDeepConditions({ any: [{ matchPoint: true }, { all: [{ breakPoints: { min: 2 } }] }] }), true);
  assert.equal(usesDeepConditions({ any: [{ matchPoint: true }, { tiebreak: true }] }), false);
});

test('explain indique la condition qui bloque et la valeur observée', () => {
  const lines = explain(matchTendu({ statsOptions: { deuce: 2 } }), REGLE_DEMANDEE);
  const bloquante = lines.find((line) => !line.ok);
  assert.match(bloquante.label, /deuceGames/);
  assert.match(bloquante.detail, /observé : 2/);
});
