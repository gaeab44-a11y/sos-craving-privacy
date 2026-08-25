import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMockProvider } from '../src/providers/mock.js';
import { createState } from '../src/state.js';
import { normalizeRule } from '../src/rules/engine.js';
import { runCycle } from '../src/index.js';
import { setLevel } from '../src/log.js';

setLevel('error');

async function withTempState(fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tennis-alert-'));
  try {
    return await fn(path.join(dir, 'state.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function fakeNotifier() {
  const sent = [];
  return { sent, name: 'fake', async send(text) { sent.push(text); return { ok: true }; } };
}

const config = { apiTennisTimezone: 'UTC', provider: 'mock' };
// Pas d'attente entre les tentatives d'envoi pendant les tests.
const sendOptions = { waitMs: 0 };

test('un cycle envoie une alerte par règle satisfaite', async () => {
  await withTempState(async (stateFile) => {
    const notifier = fakeNotifier();
    const rules = [normalizeRule({ id: 'match-point', label: 'Balle de match', when: { matchPoint: true } }, 0)];
    const { matches, alerts } = await runCycle({
      provider: createMockProvider(),
      notifier,
      rules,
      state: createState(stateFile),
      config,
      sendOptions,
    });

    assert.equal(matches.length, 3);
    assert.equal(alerts.length, 1);
    assert.equal(notifier.sent.length, 1);
    assert.match(notifier.sent[0], /Alcaraz/);
    assert.match(notifier.sent[0], /Balle de match/);
  });
});

test('la même alerte n’est pas renvoyée au cycle suivant', async () => {
  await withTempState(async (stateFile) => {
    const notifier = fakeNotifier();
    const rules = [normalizeRule({ id: 'decisif', label: 'Set décisif', when: { inDecider: true } }, 0)];
    const shared = { provider: createMockProvider(), notifier, rules, config, sendOptions };

    const first = await runCycle({ ...shared, state: createState(stateFile) });
    const second = await runCycle({ ...shared, state: createState(stateFile) });

    assert.ok(first.alerts.length > 0);
    assert.equal(second.alerts.length, 0, 'l’état est bien relu depuis le disque');
  });
});

test('repeat + cooldown : renvoi seulement après le délai', async () => {
  await withTempState(async (stateFile) => {
    const notifier = fakeNotifier();
    const rules = [
      normalizeRule({ id: 'tb', label: 'Tie-break', repeat: true, cooldownMinutes: 30, when: { tiebreak: true } }, 0),
    ];
    const shared = { provider: createMockProvider(), notifier, rules, config, sendOptions, state: createState(stateFile) };
    const t0 = Date.parse('2026-08-25T15:00:00Z');

    const a = await runCycle({ ...shared, now: t0 });
    const b = await runCycle({ ...shared, now: t0 + 10 * 60000 });
    const c = await runCycle({ ...shared, now: t0 + 31 * 60000 });

    assert.equal(a.alerts.length, 1);
    assert.equal(b.alerts.length, 0, 'trop tôt');
    assert.equal(c.alerts.length, 1, 'après le cooldown');
  });
});

test('un envoi qui échoue n’est pas marqué comme envoyé', async () => {
  await withTempState(async (stateFile) => {
    let calls = 0;
    const notifier = {
      name: 'cassé',
      async send() {
        calls += 1;
        throw new Error('réseau coupé');
      },
    };
    const rules = [normalizeRule({ id: 'mp', label: 'Balle de match', when: { matchPoint: true } }, 0)];
    const shared = { provider: createMockProvider(), notifier, rules, config, sendOptions, state: createState(stateFile) };

    const first = await runCycle(shared);
    assert.equal(first.alerts.length, 0);
    assert.equal(calls, 3, 'trois tentatives');

    // Le notifier redevient fonctionnel : l'alerte doit finalement partir.
    const ok = fakeNotifier();
    const retry = await runCycle({ ...shared, notifier: ok });
    assert.equal(retry.alerts.length, 1);
  });
});
