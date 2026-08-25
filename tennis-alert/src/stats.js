// Statistiques cumulées d'un set, reconstituées depuis l'historique point par
// point : jeux passés par 40A, balles de break, et pourcentage de première
// balle (lui, il vient des statistiques du match).

import { parsePair } from './match.js';

const CLASSIC = new Set(['0', '15', '30', '40', 'A']);

export function parseSetNumber(value) {
  const match = String(value ?? '').match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

export function parseSide(value) {
  const text = String(value ?? '').toLowerCase();
  if (text.includes('first')) return 0;
  if (text.includes('second')) return 1;
  return null;
}

function isFlagged(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return text !== '' && text !== '0' && text !== 'false' && text !== 'null';
}

// Un jeu décisif se reconnaît à ses points numériques (7, 8, 9…) : ni 40A ni
// balle de break n'y ont de sens.
function looksLikeTiebreak(states) {
  return states.some(({ a, b }) => /^\d+$/.test(a) && /^\d+$/.test(b) && (!CLASSIC.has(a) || !CLASSIC.has(b)));
}

// Le relanceur est-il à un point de gagner le jeu ?
function isBreakPointState({ a, b }, returner) {
  const mine = returner === 0 ? a : b;
  const theirs = returner === 0 ? b : a;
  if (mine === 'A') return true;
  return mine === '40' && theirs !== '40' && theirs !== 'A';
}

// Analyse un jeu : chaque état de score atteint pendant le jeu est examiné.
// Un état « balle de break » = une balle de break jouée (les avantages
// successifs comptent donc chacun pour une, comme dans les stats officielles).
export function analyseGame(game) {
  const points = Array.isArray(game.points) ? game.points : [];
  const states = points.map((p) => parsePair(p.score)).filter(Boolean);
  const server = parseSide(game.player_served);
  const tiebreak = looksLikeTiebreak(states);

  let deuce = false;
  let breakPoints = 0;
  let derived = false;

  if (!tiebreak) {
    deuce = states.some(({ a, b }) => a === '40' && b === '40');

    if (server !== null && states.length > 0) {
      derived = true;
      const returner = 1 - server;
      for (const state of states) {
        if (isBreakPointState(state, returner)) breakPoints += 1;
      }
    } else {
      // Serveur inconnu : on se rabat sur le drapeau fourni par l'API.
      breakPoints = points.filter((p) => isFlagged(p.break_point)).length;
    }
  }

  return {
    number: parseSetNumber(game.number_game) ?? null,
    set: parseSetNumber(game.set_number),
    server,
    tiebreak,
    deuce,
    breakPoints,
    derived,
    pointCount: states.length,
  };
}

// Regroupe les jeux par set et cumule les compteurs.
export function analysePointByPoint(pointByPoint) {
  const games = (Array.isArray(pointByPoint) ? pointByPoint : []).map(analyseGame);
  const sets = new Map();

  for (const game of games) {
    if (game.set === null) continue;
    if (!sets.has(game.set)) {
      sets.set(game.set, {
        set: game.set,
        gamesPlayed: 0,
        deuceGames: 0,
        breakPoints: 0,
        breakPointGames: 0,
        serverUnknownGames: 0,
        games: [],
      });
    }
    const stats = sets.get(game.set);
    stats.games.push(game);
    stats.gamesPlayed += 1;
    if (game.deuce) stats.deuceGames += 1;
    if (game.breakPoints > 0) {
      stats.breakPoints += game.breakPoints;
      stats.breakPointGames += 1;
    }
    if (!game.derived && !game.tiebreak) stats.serverUnknownGames += 1;
  }

  const total = {
    set: null,
    gamesPlayed: 0,
    deuceGames: 0,
    breakPoints: 0,
    breakPointGames: 0,
    serverUnknownGames: 0,
    games: [],
  };
  for (const stats of sets.values()) {
    total.gamesPlayed += stats.gamesPlayed;
    total.deuceGames += stats.deuceGames;
    total.breakPoints += stats.breakPoints;
    total.breakPointGames += stats.breakPointGames;
    total.serverUnknownGames += stats.serverUnknownGames;
    total.games.push(...stats.games);
  }

  return { bySet: Object.fromEntries(sets), match: total, available: games.length > 0 };
}

// ---------------------------------------------------------------------------
// Pourcentage de première balle
// ---------------------------------------------------------------------------
// Le format exact des statistiques varie selon les fournisseurs (et selon les
// versions d'une même API), donc la lecture est volontairement tolérante :
// on cherche la ligne « 1st serve » puis deux valeurs, quel que soit le nom
// des champs. « npm run dump » montre ce qui a été trouvé.

const FIRST_SERVE_NAME = /(1st|first|premi[eè]re)/i;
const SERVE_NAME = /(serve|service|balle)/i;
const EXCLUDED_NAME = /(won|gagn|point|ace|double)/i;

const HOME_KEYS = ['home', 'home_stat', 'player1', 'first', 'first_player', 'stat_home', 'value_home', 'home_value'];
const AWAY_KEYS = ['away', 'away_stat', 'player2', 'second', 'second_player', 'stat_away', 'value_away', 'away_value'];

// « 62% », « 35/56 (62%) », « 62 », « 35/56 » -> 62
export function parsePercent(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === '') return null;

  const percent = text.match(/(\d{1,3}(?:[.,]\d+)?)\s*%/);
  if (percent) return clampPercent(Number(percent[1].replace(',', '.')));

  const ratio = text.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (ratio) {
    const total = Number(ratio[2]);
    return total > 0 ? clampPercent((Number(ratio[1]) / total) * 100) : null;
  }

  const plain = text.match(/^(\d{1,3}(?:[.,]\d+)?)$/);
  if (plain) return clampPercent(Number(plain[1].replace(',', '.')));

  return null;
}

function clampPercent(value) {
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return Math.round(value * 10) / 10;
}

function pick(entry, keys) {
  for (const key of keys) {
    if (entry[key] !== undefined && entry[key] !== null && String(entry[key]).trim() !== '') return entry[key];
  }
  return null;
}

function statName(entry) {
  return String(entry.stat_name ?? entry.type ?? entry.name ?? entry.stat ?? '');
}

function isMatchPeriod(entry) {
  const period = String(entry.period ?? entry.type_period ?? '').trim().toLowerCase();
  return period === '' || period === 'match' || period === 'all' || period === 'total';
}

// Renvoie [pourcentageJoueur1, pourcentageJoueur2] ; null quand l'info manque.
export function extractFirstServePercent(statistics) {
  const rows = Array.isArray(statistics) ? statistics : [];
  const candidates = rows.filter((entry) => {
    const name = statName(entry);
    return FIRST_SERVE_NAME.test(name) && SERVE_NAME.test(name) && !EXCLUDED_NAME.test(name);
  });

  for (const entry of [...candidates.filter(isMatchPeriod), ...candidates]) {
    const home = parsePercent(pick(entry, HOME_KEYS));
    const away = parsePercent(pick(entry, AWAY_KEYS));
    if (home !== null || away !== null) return [home, away];
  }
  return [null, null];
}
