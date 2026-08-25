import { buildMatch, computeSetsWon, isCompletedSet, parsePair, toInt } from '../match.js';
import { analysePointByPoint, extractFirstServePercent } from '../stats.js';

const BASE_URL = 'https://api.api-tennis.com/tennis/';
const GRAND_SLAMS = /(australian open|roland garros|french open|wimbledon|us open)/i;

export function createApiTennisProvider({ apiKey, timezone = 'UTC', fetchImpl = fetch }) {
  return {
    name: 'api-tennis',
    async fetchRows() {
      const url = new URL(BASE_URL);
      url.searchParams.set('method', 'get_livescore');
      url.searchParams.set('APIkey', apiKey);
      url.searchParams.set('timezone', timezone);

      const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
      if (!response.ok) {
        throw new Error(`api-tennis a répondu HTTP ${response.status} ${response.statusText}`);
      }
      const body = await response.json();
      if (body && Number(body.success) === 0) {
        throw new Error(`api-tennis : ${body.error ?? body.result ?? 'requête refusée'}`);
      }
      return Array.isArray(body?.result) ? body.result : [];
    },
    // Détail d'un match : historique point par point et statistiques de
    // service, absents de la réponse « livescore » chez certains comptes.
    async fetchDetail(matchKey) {
      const url = new URL(BASE_URL);
      url.searchParams.set('method', 'get_fixtures');
      url.searchParams.set('APIkey', apiKey);
      url.searchParams.set('timezone', timezone);
      url.searchParams.set('match_key', String(matchKey));

      const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`api-tennis a répondu HTTP ${response.status} ${response.statusText}`);
      const body = await response.json();
      if (body && Number(body.success) === 0) {
        throw new Error(`api-tennis : ${body.error ?? 'requête refusée'}`);
      }
      const rows = Array.isArray(body?.result) ? body.result : [];
      return rows[0] ?? null;
    },
    normalize: (row, options) => normalizeApiTennisRow(row, options),
  };
}

function detectCategory(typeLabel, tournament) {
  const text = `${typeLabel ?? ''} ${tournament ?? ''}`;
  if (/wta/i.test(text)) return 'WTA';
  if (/challenger/i.test(text)) return 'CHALLENGER';
  if (/itf/i.test(text)) return 'ITF';
  if (/atp/i.test(text)) return 'ATP';
  return 'AUTRE';
}

function detectServer(raw) {
  const value = String(raw ?? '').toLowerCase();
  if (value.includes('first')) return 0;
  if (value.includes('second')) return 1;
  return null;
}

// Les Grand Chelem masculins en simple se jouent au meilleur des 5 sets.
function detectBestOf(category, tournament, doubles) {
  if (doubles) return 3;
  if (category !== 'ATP') return 3;
  return GRAND_SLAMS.test(String(tournament ?? '')) ? 5 : 3;
}

function parseStartedAt(row, timezone) {
  const date = String(row.event_date ?? '').trim();
  const time = String(row.event_time ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}/.test(time)) return null;
  const suffix = /^utc$/i.test(timezone) ? 'Z' : '';
  const parsed = Date.parse(`${date}T${time.padStart(5, '0')}:00${suffix}`);
  return Number.isFinite(parsed) ? parsed : null;
}

export function normalizeApiTennisRow(row, { now = Date.now(), timezone = 'UTC', firstSeenAt = null } = {}) {
  const tournament = row.tournament_name ?? row.league_name ?? '';
  const typeLabel = row.event_type_type ?? row.tournament_season ?? '';
  const doubles = /double/i.test(`${typeLabel} ${tournament}`);
  const category = detectCategory(typeLabel, tournament);

  const sets = (Array.isArray(row.scores) ? row.scores : [])
    .map((s) => ({ set: toInt(s.score_set), a: toInt(s.score_first), b: toInt(s.score_second) }))
    .filter((s) => s.a !== null && s.b !== null)
    .sort((x, y) => (x.set ?? 0) - (y.set ?? 0));

  const finalResult = parsePair(row.event_final_result);
  const setsWon =
    finalResult && /^\d+$/.test(finalResult.a) && /^\d+$/.test(finalResult.b)
      ? [Number(finalResult.a), Number(finalResult.b)]
      : computeSetsWon(sets);

  const status = /finish|ended|final/i.test(String(row.event_status ?? '')) || row.event_winner
    ? 'finished'
    : String(row.event_live ?? '') === '1' || sets.length > 0
      ? 'live'
      : 'scheduled';

  const lastSet = sets.at(-1) ?? null;
  const lastSetOpen = Boolean(lastSet) && !isCompletedSet(lastSet);
  const games = status === 'live' && lastSetOpen ? [lastSet.a, lastSet.b] : null;
  const currentSet =
    status === 'live' ? (games ? (lastSet.set ?? sets.length) : sets.length + 1) : sets.length || null;

  const points = status === 'live' ? parsePair(row.event_game_result) : null;
  const bestOf = detectBestOf(category, tournament, doubles);

  // Durée : on privilégie l'heure officielle, mais on retombe sur la première
  // observation si elle est incohérente (fuseau inattendu, match reporté…).
  const apiStart = parseStartedAt(row, timezone);
  const apiDuration = apiStart === null ? null : Math.round((now - apiStart) / 60000);
  const plausible = apiDuration !== null && apiDuration >= 0 && apiDuration <= 8 * 60;
  const startedAt = plausible ? apiStart : firstSeenAt;
  const durationMinutes = startedAt === null ? null : Math.max(0, Math.round((now - startedAt) / 60000));

  const pointByPoint = row.pointbypoint ?? row.point_by_point ?? null;
  const stats = pointByPoint ? analysePointByPoint(pointByPoint) : null;

  return buildMatch({
    id: String(row.event_key ?? `${tournament}-${row.event_first_player}-${row.event_second_player}`),
    tournament,
    round: row.tournament_round ?? '',
    category,
    doubles,
    players: [
      { name: row.event_first_player ?? 'Joueur 1', key: row.first_player_key ?? null },
      { name: row.event_second_player ?? 'Joueur 2', key: row.second_player_key ?? null },
    ],
    status,
    sets: sets.map(({ a, b }) => ({ a, b })),
    setsWon,
    currentSet,
    games,
    points,
    server: detectServer(row.event_serve),
    bestOf,
    superTiebreak: doubles && currentSet === bestOf,
    startedAt,
    durationMinutes,
    stats: stats && stats.available ? stats : null,
    firstServe: extractFirstServePercent(row.statistics ?? row.match_statistics ?? []),
    raw: row,
  });
}
