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

    assert.equal(matches.length, 4);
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

// ---------------------------------------------------------------------------
// Enrichissement : le détail d'un match coûte un appel API, on ne le fait que
// pour les matchs encore candidats.
// ---------------------------------------------------------------------------

// Fournisseur qui cache l'historique point par point derrière fetchDetail,
// comme le fait api-tennis pour certains comptes.
function providerAvecDetail() {
  const base = createMockProvider();
  const appels = [];
  return {
    appels,
    name: 'mock-detail',
    async fetchRows() {
      const rows = await base.fetchRows();
      return rows.map(({ pointbypoint, statistics, ...reste }) => reste);
    },
    async fetchDetail(matchKey) {
      appels.push(String(matchKey));
      const rows = await base.fetchRows();
      const row = rows.find((r) => String(r.event_key) === String(matchKey));
      return row ? { pointbypoint: row.pointbypoint, statistics: row.statistics } : null;
    },
    normalize: (row, options) => base.normalize(row, options),
  };
}

const REGLE_TENDUE = {
  id: '3e-set-sous-tension',
  label: '3e set sous tension',
  when: {
    status: 'live',
    currentSet: 3,
    minGamesInSet: 5,
    deuceGames: { min: 4 },
    breakPoints: { min: 6, inAtLeastGames: 3 },
    firstServePercent: { below: 55 },
  },
};

test('le détail n’est demandé que pour les matchs encore candidats', async () => {
  await withTempState(async (stateFile) => {
    const provider = providerAvecDetail();
    const notifier = fakeNotifier();
    const { matches, alerts } = await runCycle({
      provider,
      notifier,
      rules: [normalizeRule(REGLE_TENDUE, 0)],
      state: createState(stateFile),
      config,
      sendOptions,
      detailCache: new Map(),
    });

    assert.equal(matches.length, 4);
    // Seuls les matchs au 3e set avec au moins 5 jeux joués sont interrogés :
    // celui du 2e set (9003) doit être épargné.
    assert.ok(!provider.appels.includes('9003'), 'le match du 2e set ne déclenche aucun appel');
    assert.ok(provider.appels.includes('9004'), 'le match tendu est bien enrichi');

    assert.equal(alerts.length, 1);
    assert.match(notifier.sent[0], /Moutet/);
    assert.match(notifier.sent[0], /40A/);
    assert.match(notifier.sent[0], /balle\(s\) de break/);
    assert.match(notifier.sent[0], /51%/);
  });
});

test('le cache évite de redemander le même détail à chaque cycle', async () => {
  await withTempState(async (stateFile) => {
    const provider = providerAvecDetail();
    const shared = {
      provider,
      notifier: fakeNotifier(),
      rules: [normalizeRule({ ...REGLE_TENDUE, repeat: true, cooldownMinutes: 1 }, 0)],
      config: { ...config, detailTtlSeconds: 60 },
      sendOptions,
      state: createState(stateFile),
      detailCache: new Map(),
    };
    const t0 = Date.parse('2026-08-25T15:00:00Z');

    await runCycle({ ...shared, now: t0 });
    const apresPremierCycle = provider.appels.length;
    await runCycle({ ...shared, now: t0 + 30 * 1000 });
    assert.equal(provider.appels.length, apresPremierCycle, 'rien de neuf dans les 60 s');

    await runCycle({ ...shared, now: t0 + 120 * 1000 });
    assert.ok(provider.appels.length > apresPremierCycle, 'le cache a expiré');
  });
});

test('un détail indisponible ne fait pas planter le cycle', async () => {
  await withTempState(async (stateFile) => {
    const provider = providerAvecDetail();
    provider.fetchDetail = async () => {
      throw new Error('quota dépassé');
    };
    const { alerts } = await runCycle({
      provider,
      notifier: fakeNotifier(),
      rules: [normalizeRule(REGLE_TENDUE, 0)],
      state: createState(stateFile),
      config,
      sendOptions,
      detailCache: new Map(),
    });
    assert.equal(alerts.length, 0, 'aucune alerte inventée sans les statistiques');
  });
});
