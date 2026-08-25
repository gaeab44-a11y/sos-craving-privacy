import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiTennisProvider, normalizeApiTennisRow } from '../src/providers/apiTennis.js';

function fakeFetch(response) {
  return async (url) => {
    fakeFetch.lastUrl = String(url);
    return response;
  };
}

const okResponse = (body) => ({ ok: true, status: 200, statusText: 'OK', json: async () => body });

test('la requête envoie bien la clé et la méthode livescore', async () => {
  const provider = createApiTennisProvider({
    apiKey: 'CLE',
    timezone: 'UTC',
    fetchImpl: fakeFetch(okResponse({ success: 1, result: [] })),
  });
  await provider.fetchRows();
  assert.match(fakeFetch.lastUrl, /method=get_livescore/);
  assert.match(fakeFetch.lastUrl, /APIkey=CLE/);
});

test('une erreur HTTP est remontée clairement', async () => {
  const provider = createApiTennisProvider({
    apiKey: 'CLE',
    fetchImpl: fakeFetch({ ok: false, status: 401, statusText: 'Unauthorized', json: async () => ({}) }),
  });
  await assert.rejects(() => provider.fetchRows(), /HTTP 401/);
});

test('une réponse « success: 0 » est remontée clairement', async () => {
  const provider = createApiTennisProvider({
    apiKey: 'CLE',
    fetchImpl: fakeFetch(okResponse({ success: 0, error: 'clé invalide' })),
  });
  await assert.rejects(() => provider.fetchRows(), /clé invalide/);
});

test('un résultat absent ou mal formé ne fait pas planter', async () => {
  const provider = createApiTennisProvider({ apiKey: 'CLE', fetchImpl: fakeFetch(okResponse({ success: 1 })) });
  assert.deepEqual(await provider.fetchRows(), []);
});

test('normalisation d’un match sans scores ni joueurs connus', () => {
  const match = normalizeApiTennisRow({ event_key: '42' });
  assert.equal(match.id, '42');
  assert.equal(match.status, 'scheduled');
  assert.deepEqual(match.setsWon, [0, 0]);
  assert.equal(match.games, null);
  assert.equal(match.points, null);
  assert.equal(match.bestOf, 3);
});

test('les Grand Chelem masculins en simple sont reconnus en 5 sets', () => {
  const base = { event_key: '1', event_type_type: 'Atp Singles', event_live: '1', scores: [] };
  assert.equal(normalizeApiTennisRow({ ...base, tournament_name: 'Wimbledon' }).bestOf, 5);
  assert.equal(normalizeApiTennisRow({ ...base, tournament_name: 'Cincinnati Masters' }).bestOf, 3);
  assert.equal(
    normalizeApiTennisRow({ ...base, event_type_type: 'Wta Singles', tournament_name: 'Wimbledon' }).bestOf,
    3,
  );
  assert.equal(
    normalizeApiTennisRow({ ...base, event_type_type: 'Atp Doubles', tournament_name: 'Wimbledon' }).bestOf,
    3,
  );
});

test('une heure de début aberrante retombe sur la première observation', () => {
  const now = Date.parse('2026-08-25T16:00:00Z');
  const firstSeenAt = now - 12 * 60000;
  const match = normalizeApiTennisRow(
    { event_key: '1', event_date: '2026-08-25', event_time: '23:30', event_live: '1', scores: [] },
    { now, timezone: 'UTC', firstSeenAt },
  );
  assert.equal(match.durationMinutes, 12);
});

test('le set en cours est distingué des sets terminés', () => {
  const match = normalizeApiTennisRow({
    event_key: '1',
    event_live: '1',
    event_final_result: '1 - 0',
    event_game_result: '15 - 40',
    event_serve: 'First Player',
    scores: [
      { score_set: '1', score_first: '6', score_second: '3' },
      { score_set: '2', score_first: '2', score_second: '4' },
    ],
  });
  assert.deepEqual(match.setsWon, [1, 0]);
  assert.deepEqual(match.games, [2, 4]);
  assert.equal(match.currentSet, 2);
  assert.deepEqual(match.points, { a: '15', b: '40' });
  assert.equal(match.server, 0);
});
