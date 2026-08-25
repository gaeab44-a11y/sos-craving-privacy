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
