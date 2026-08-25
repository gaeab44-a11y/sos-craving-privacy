// Modèle de match normalisé + logique de score (points, balles de break,
// balles de set, balles de match). Indépendant du fournisseur de données.

const POINT_ORDER = ['0', '15', '30', '40', 'A'];
const CLASSIC_POINTS = new Set(POINT_ORDER);

export function toInt(value) {
  const n = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(n) ? n : null;
}

export function normalizePointToken(token) {
  if (token === null || token === undefined) return null;
  const t = String(token).trim().toUpperCase();
  if (t === '') return null;
  if (t === 'A' || t === 'AD' || t === 'ADV' || t === 'AV') return 'A';
  return t;
}

// « 40 - 30 » -> { a: '40', b: '30' } ; « 2 - 0 » -> { a: '2', b: '0' }
export function parsePair(raw) {
  if (raw === null || raw === undefined) return null;
  const parts = String(raw).split('-').map((s) => s.trim());
  if (parts.length !== 2) return null;
  const a = normalizePointToken(parts[0]);
  const b = normalizePointToken(parts[1]);
  if (a === null || b === null) return null;
  return { a, b };
}

// Un jeu décisif est en cours si le set est à 6-6, ou si les points affichés
// ne suivent pas le décompte classique (0/15/30/40) — cas du super tie-break.
export function isTiebreakNow(games, points) {
  if (Array.isArray(games) && games[0] === 6 && games[1] === 6) return true;
  if (!points) return false;
  const digits = /^\d+$/;
  if (!digits.test(points.a) || !digits.test(points.b)) return false;
  return !CLASSIC_POINTS.has(points.a) || !CLASSIC_POINTS.has(points.b);
}

// Le joueur `side` (0 ou 1) a-t-il une balle de jeu ?
export function hasGamePoint(match, side) {
  const points = match.points;
  if (!points) return false;
  const mine = side === 0 ? points.a : points.b;
  const theirs = side === 0 ? points.b : points.a;

  if (match.tiebreak) {
    const m = Number(mine);
    const t = Number(theirs);
    if (!Number.isFinite(m) || !Number.isFinite(t)) return false;
    const target = match.superTiebreak ? 10 : 7;
    return m >= target - 1 && m - t >= 1;
  }
  if (mine === 'A') return true;
  if (mine === '40' && theirs !== '40' && theirs !== 'A') return true;
  return false;
}

// Balle de break = balle de jeu pour celui qui relance.
export function hasBreakPoint(match, side) {
  if (match.tiebreak) return false;
  if (match.server === null || match.server === undefined) return false;
  if (match.server === side) return false;
  return hasGamePoint(match, side);
}

// Balle de set : gagner ce jeu (ou ce tie-break) donne le set.
export function hasSetPoint(match, side) {
  if (!hasGamePoint(match, side)) return false;
  if (match.tiebreak) return true;
  const games = match.games;
  if (!Array.isArray(games)) return false;
  const mine = games[side];
  const theirs = games[1 - side];
  if (!Number.isFinite(mine) || !Number.isFinite(theirs)) return false;
  return mine >= 5 && mine - theirs >= 1;
}

// Balle de match : balle de set alors qu'il ne manque plus que ce set.
export function hasMatchPoint(match, side) {
  if (!hasSetPoint(match, side)) return false;
  const setsToWin = Math.ceil(match.bestOf / 2);
  return match.setsWon[side] === setsToWin - 1;
}

export function isCompletedSet(set) {
  const hi = Math.max(set.a, set.b);
  const lo = Math.min(set.a, set.b);
  if (hi >= 10 && hi - lo >= 2) return true; // super tie-break
  if (hi >= 7) return true;
  return hi === 6 && hi - lo >= 2;
}

export function computeSetsWon(sets) {
  const won = [0, 0];
  for (const set of sets) {
    if (!isCompletedSet(set)) continue;
    if (set.a > set.b) won[0] += 1;
    else if (set.b > set.a) won[1] += 1;
  }
  return won;
}

export function gamesInCurrentSet(match) {
  if (!Array.isArray(match.games)) return 0;
  return match.games[0] + match.games[1];
}

// Construit un match normalisé en complétant les champs dérivés.
export function buildMatch(input) {
  const sets = Array.isArray(input.sets) ? input.sets : [];
  const setsWon = Array.isArray(input.setsWon) ? input.setsWon : computeSetsWon(sets);
  const games = Array.isArray(input.games) ? input.games : null;
  const points = input.points ?? null;
  const bestOf = input.bestOf === 5 ? 5 : 3;
  const superTiebreak = Boolean(input.superTiebreak);
  const match = {
    id: String(input.id ?? ''),
    tournament: input.tournament ?? '',
    round: input.round ?? '',
    category: input.category ?? 'AUTRE',
    doubles: Boolean(input.doubles),
    players: input.players ?? [{ name: 'Joueur 1' }, { name: 'Joueur 2' }],
    status: input.status ?? 'live',
    sets,
    setsWon,
    currentSet: input.currentSet ?? (sets.length || null),
    games,
    points,
    server: input.server === 0 || input.server === 1 ? input.server : null,
    bestOf,
    superTiebreak,
    startedAt: input.startedAt ?? null,
    durationMinutes: input.durationMinutes ?? null,
    // Statistiques cumulées (voir stats.js) : présentes seulement si le
    // fournisseur donne l'historique point par point.
    stats: input.stats ?? null,
    firstServe: Array.isArray(input.firstServe) ? input.firstServe : [null, null],
    raw: input.raw ?? null,
  };
  match.tiebreak = superTiebreak || isTiebreakNow(games, points);
  return match;
}

// Statistiques du set en cours (« set ») ou de tout le match (« match »).
export function statsFor(match, scope = 'set') {
  if (!match.stats) return null;
  if (scope === 'match') return match.stats.match;
  const current = match.currentSet;
  if (!current) return null;
  return match.stats.bySet[current] ?? null;
}
