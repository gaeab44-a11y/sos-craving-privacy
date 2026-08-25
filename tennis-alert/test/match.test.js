import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMatch,
  computeSetsWon,
  hasBreakPoint,
  hasGamePoint,
  hasMatchPoint,
  hasSetPoint,
  isCompletedSet,
  parsePair,
} from '../src/match.js';

function make(overrides) {
  return buildMatch({ id: 'x', players: [{ name: 'A' }, { name: 'B' }], ...overrides });
}

test('parsePair lit les scores et les avantages', () => {
  assert.deepEqual(parsePair('40 - 30'), { a: '40', b: '30' });
  assert.deepEqual(parsePair('A-40'), { a: 'A', b: '40' });
  assert.deepEqual(parsePair('ad - 40'), { a: 'A', b: '40' });
  assert.equal(parsePair(''), null);
  assert.equal(parsePair('bizarre'), null);
});

test('isCompletedSet distingue set fini et set en cours', () => {
  assert.equal(isCompletedSet({ a: 6, b: 4 }), true);
  assert.equal(isCompletedSet({ a: 7, b: 6 }), true);
  assert.equal(isCompletedSet({ a: 6, b: 5 }), false);
  assert.equal(isCompletedSet({ a: 5, b: 4 }), false);
  assert.equal(isCompletedSet({ a: 10, b: 8 }), true);
});

test('computeSetsWon ignore le set en cours', () => {
  assert.deepEqual(computeSetsWon([{ a: 6, b: 4 }, { a: 3, b: 6 }, { a: 2, b: 1 }]), [1, 1]);
});

test('balle de jeu : 40-30 oui, 40-40 non, avantage oui', () => {
  assert.equal(hasGamePoint(make({ points: { a: '40', b: '30' } }), 0), true);
  assert.equal(hasGamePoint(make({ points: { a: '40', b: '40' } }), 0), false);
  assert.equal(hasGamePoint(make({ points: { a: 'A', b: '40' } }), 0), true);
  assert.equal(hasGamePoint(make({ points: { a: '30', b: '40' } }), 0), false);
});

test('balle de break : seulement pour le relanceur', () => {
  const match = make({ points: { a: '30', b: '40' }, server: 0, games: [3, 4] });
  assert.equal(hasBreakPoint(match, 1), true);
  assert.equal(hasBreakPoint(match, 0), false);

  const surServe = make({ points: { a: '40', b: '30' }, server: 0, games: [3, 4] });
  assert.equal(hasBreakPoint(surServe, 0), false, 'servir n’est pas breaker');

  const serveurInconnu = make({ points: { a: '30', b: '40' }, server: null });
  assert.equal(hasBreakPoint(serveurInconnu, 1), false);
});

test('balle de set : il faut pouvoir conclure le set en gagnant le jeu', () => {
  assert.equal(hasSetPoint(make({ games: [5, 4], points: { a: '40', b: '30' } }), 0), true);
  assert.equal(hasSetPoint(make({ games: [6, 5], points: { a: 'A', b: '40' } }), 0), true);
  assert.equal(hasSetPoint(make({ games: [5, 5], points: { a: '40', b: '30' } }), 0), false, '6-5 ne finit pas le set');
  assert.equal(hasSetPoint(make({ games: [4, 1], points: { a: '40', b: '0' } }), 0), false);
});

test('jeu décisif : détection à 6-6 et points numériques', () => {
  const tb = make({ games: [6, 6], points: { a: '6', b: '5' } });
  assert.equal(tb.tiebreak, true);
  assert.equal(hasGamePoint(tb, 0), true);
  assert.equal(hasSetPoint(tb, 0), true);
  assert.equal(hasBreakPoint(tb, 0), false, 'pas de break dans un tie-break');

  const serre = make({ games: [6, 6], points: { a: '6', b: '6' } });
  assert.equal(hasGamePoint(serre, 0), false);
});

test('balle de match en 3 et en 5 sets', () => {
  const bo3 = make({ setsWon: [1, 0], games: [5, 3], points: { a: '40', b: '15' }, bestOf: 3 });
  assert.equal(hasMatchPoint(bo3, 0), true);

  const bo5Deux = make({ setsWon: [2, 0], games: [5, 3], points: { a: '40', b: '15' }, bestOf: 5 });
  assert.equal(hasMatchPoint(bo5Deux, 0), true, '2 sets gagnes + ce set = 3 sets = match');

  const bo5Un = make({ setsWon: [1, 0], games: [5, 3], points: { a: '40', b: '15' }, bestOf: 5 });
  assert.equal(hasMatchPoint(bo5Un, 0), false, 'un seul set gagne ne suffit pas en 5 sets');

  const sansBalleDeSet = make({ setsWon: [1, 0], games: [3, 3], points: { a: '40', b: '15' }, bestOf: 3 });
  assert.equal(hasMatchPoint(sansBalleDeSet, 0), false);
});

test('super tie-break : la cible est 10 points', () => {
  const superTb = make({ superTiebreak: true, games: [0, 0], points: { a: '9', b: '7' }, setsWon: [1, 1] });
  assert.equal(superTb.tiebreak, true);
  assert.equal(hasGamePoint(superTb, 0), true);
  const early = make({ superTiebreak: true, points: { a: '6', b: '4' } });
  assert.equal(hasGamePoint(early, 0), false);
});
