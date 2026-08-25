import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalizeApiTennisRow } from './apiTennis.js';

const FIXTURES = fileURLToPath(new URL('./fixtures.live.json', import.meta.url));

// Recale l'heure de début du match par rapport à maintenant, pour que la démo
// affiche des durées réalistes (et déclenche la règle « marathon »).
function reschedule(row, now) {
  const minutesAgo = Number(row.started_minutes_ago);
  if (!Number.isFinite(minutesAgo)) return row;
  const start = new Date(now - minutesAgo * 60000);
  return {
    ...row,
    event_date: start.toISOString().slice(0, 10),
    event_time: start.toISOString().slice(11, 16),
  };
}

// Fournisseur de test : rejoue des matchs figés, sans clé ni réseau.
// Les données ont le même format que api-tennis, donc le même normaliseur.
export function createMockProvider({ file = FIXTURES } = {}) {
  return {
    name: 'mock',
    async fetchRows() {
      return JSON.parse(readFileSync(file, 'utf8'));
    },
    normalize: (row, options = {}) => {
      const now = options.now ?? Date.now();
      return normalizeApiTennisRow(reschedule(row, now), { ...options, now, timezone: 'UTC' });
    },
  };
}
