import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyseGame,
  analysePointByPoint,
  extractFirstServePercent,
  parsePercent,
  parseSetNumber,
} from '../src/stats.js';

const game = (server, scores, set = 'Set 3', number = '1') => ({
  set_number: set,
  number_game: number,
  player_served: server,
  points: scores.map((score, i) => ({ number_point: String(i + 1), score })),
});

test('parseSetNumber lit « Set 3 » comme 3', () => {
  assert.equal(parseSetNumber('Set 3'), 3);
  assert.equal(parseSetNumber('3'), 3);
  assert.equal(parseSetNumber('troisième'), null);
});

test('un jeu passé par 40A est repéré', () => {
  const avec = analyseGame(game('First Player', ['30 - 30', '40 - 30', '40 - 40', 'A - 40']));
  const sans = analyseGame(game('First Player', ['15 - 0', '30 - 0', '40 - 0']));
  assert.equal(avec.deuce, true);
  assert.equal(sans.deuce, false);
});

test('les balles de break sont comptées du côté du relanceur', () => {
  // Le premier joueur sert : les balles de break sont pour le second.
  const surServeDuPremier = analyseGame(game('First Player', ['0 - 15', '0 - 30', '0 - 40', '15 - 40']));
  assert.equal(surServeDuPremier.breakPoints, 2, '0-40 puis 15-40 = deux balles de break jouées');

  // Même score, mais c'est le second qui sert : plus aucune balle de break.
  const surServeDuSecond = analyseGame(game('Second Player', ['0 - 15', '0 - 30', '0 - 40', '15 - 40']));
  assert.equal(surServeDuSecond.breakPoints, 0);
});

test('chaque avantage du relanceur compte pour une balle de break', () => {
  const analysed = analyseGame(
    game('First Player', ['40 - 40', '40 - A', '40 - 40', 'A - 40', '40 - 40', '40 - A']),
  );
  assert.equal(analysed.breakPoints, 2);
  assert.equal(analysed.deuce, true);
});

test('un jeu décisif n’a ni 40A ni balle de break', () => {
  const analysed = analyseGame(game('First Player', ['1 - 0', '3 - 2', '6 - 5', '6 - 6', '7 - 6']));
  assert.equal(analysed.tiebreak, true);
  assert.equal(analysed.breakPoints, 0);
  assert.equal(analysed.deuce, false);
});

test('serveur inconnu : on retombe sur le drapeau de l’API', () => {
  const analysed = analyseGame({
    set_number: 'Set 1',
    number_game: '4',
    points: [{ score: '30 - 40', break_point: '1' }, { score: '40 - 40', break_point: '' }],
  });
  assert.equal(analysed.server, null);
  assert.equal(analysed.derived, false);
  assert.equal(analysed.breakPoints, 1);
});

test('les compteurs sont cumulés par set', () => {
  const stats = analysePointByPoint([
    game('First Player', ['30 - 40', '40 - 40', '40 - A'], 'Set 3', '1'),
    game('Second Player', ['40 - 30', '40 - 40', 'A - 40'], 'Set 3', '2'),
    game('First Player', ['15 - 0', '30 - 0', '40 - 0'], 'Set 3', '3'),
    game('First Player', ['0 - 40'], 'Set 2', '9'),
  ]);

  const troisieme = stats.bySet[3];
  assert.equal(troisieme.gamesPlayed, 3);
  assert.equal(troisieme.deuceGames, 2);
  assert.equal(troisieme.breakPoints, 4);
  assert.equal(troisieme.breakPointGames, 2, 'le 3e jeu n’a aucune balle de break');

  assert.equal(stats.match.breakPoints, 5, 'le set 2 est inclus dans le total du match');
  assert.equal(stats.available, true);
});

test('pas d’historique = pas de statistiques inventées', () => {
  const stats = analysePointByPoint(null);
  assert.equal(stats.available, false);
  assert.deepEqual(stats.bySet, {});
});

test('parsePercent accepte les formats courants', () => {
  assert.equal(parsePercent('62%'), 62);
  assert.equal(parsePercent('35/56 (54%)'), 54);
  assert.equal(parsePercent('35/56'), 62.5);
  assert.equal(parsePercent('62'), 62);
  assert.equal(parsePercent('150'), null);
  assert.equal(parsePercent(''), null);
});

test('le pourcentage de première balle est retrouvé quel que soit le nom des champs', () => {
  assert.deepEqual(
    extractFirstServePercent([{ period: 'match', stat_name: '1st Serve', home_stat: '51%', away_stat: '64%' }]),
    [51, 64],
  );
  assert.deepEqual(extractFirstServePercent([{ type: 'First Serve %', player1: '48', player2: '70' }]), [48, 70]);
});

test('« 1st serve points won » n’est pas confondu avec le pourcentage de première balle', () => {
  assert.deepEqual(
    extractFirstServePercent([{ stat_name: '1st Serve Points Won', home_stat: '80%', away_stat: '70%' }]),
    [null, null],
  );
});

test('statistiques absentes : rien n’est deviné', () => {
  assert.deepEqual(extractFirstServePercent([]), [null, null]);
  assert.deepEqual(extractFirstServePercent(undefined), [null, null]);
});
