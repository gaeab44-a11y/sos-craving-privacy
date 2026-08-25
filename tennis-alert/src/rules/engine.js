import {
  hasBreakPoint,
  hasMatchPoint,
  hasSetPoint,
  gamesInCurrentSet,
  statsFor,
} from '../match.js';

// Comparaison souple : insensible à la casse et aux accents, sous-chaîne.
export function loosely(haystack, needle) {
  const clean = (s) =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  const h = clean(haystack);
  const n = clean(needle);
  return n !== '' && h.includes(n);
}

function asList(value) {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function eitherSide(match, predicate) {
  return predicate(match, 0) || predicate(match, 1);
}

// Chaque entrée reçoit (match, valeurAttendue) et renvoie un booléen.
export const CONDITIONS = {
  player: (match, value) =>
    asList(value).some((needle) => match.players.some((p) => loosely(p.name, needle))),

  tournament: (match, value) => asList(value).some((needle) => loosely(match.tournament, needle)),

  round: (match, value) => asList(value).some((needle) => loosely(match.round, needle)),

  category: (match, value) =>
    asList(value).some((needle) => String(match.category).toUpperCase() === String(needle).toUpperCase()),

  doubles: (match, value) => match.doubles === Boolean(value),

  status: (match, value) => asList(value).some((s) => String(s).toLowerCase() === match.status),

  // Un joueur mène d'au moins N sets.
  setsLead: (match, value) => Math.abs(match.setsWon[0] - match.setsWon[1]) >= Number(value),

  // Score en sets exact, dans un sens ou dans l'autre : « 2-0 », « 2-1 »…
  setScore: (match, value) =>
    asList(value).some((spec) => {
      const parts = String(spec).split('-').map((s) => Number.parseInt(s.trim(), 10));
      if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) return false;
      const [x, y] = parts;
      const [a, b] = match.setsWon;
      return (a === x && b === y) || (a === y && b === x);
    }),

  // Set décisif en cours (3e set en BO3, 5e en BO5).
  inDecider: (match, value) => (match.currentSet === match.bestOf) === Boolean(value),

  tiebreak: (match, value) => Boolean(match.tiebreak) === Boolean(value),

  breakPoint: (match, value) => eitherSide(match, hasBreakPoint) === Boolean(value),

  setPoint: (match, value) => eitherSide(match, hasSetPoint) === Boolean(value),

  matchPoint: (match, value) => eitherSide(match, hasMatchPoint) === Boolean(value),

  // Écart de jeux dans le set en cours.
  gamesLead: (match, value) =>
    Array.isArray(match.games) && Math.abs(match.games[0] - match.games[1]) >= Number(value),

  // Set qui s'éternise : nombre total de jeux joués dans le set en cours.
  minGamesInSet: (match, value) => gamesInCurrentSet(match) >= Number(value),

  minDurationMinutes: (match, value) =>
    Number.isFinite(match.durationMinutes) && match.durationMinutes >= Number(value),

  bestOf: (match, value) => match.bestOf === Number(value),

  // Numéro du set en cours (3 = troisième set, décisif ou non).
  currentSet: (match, value) => asList(value).some((n) => match.currentSet === Number(n)),

  // -------------------------------------------------------------------------
  // Conditions cumulées : elles ont besoin de l'historique point par point.
  // -------------------------------------------------------------------------

  // Nombre de jeux passés par 40A (égalité) : { "min": 4 } ou simplement 4.
  deuceGames: (match, value) => {
    const spec = countSpec(value);
    const stats = statsFor(match, spec.scope);
    if (!stats) return false;
    return withinCount(stats.deuceGames, spec);
  },

  // Balles de break jouées : { "min": 6, "inAtLeastGames": 3 }.
  // Chaque état de score « balle de break » compte pour une : deux avantages
  // successifs sur le même jeu font donc deux balles de break.
  breakPoints: (match, value) => {
    const spec = countSpec(value);
    const stats = statsFor(match, spec.scope);
    if (!stats) return false;
    if (!withinCount(stats.breakPoints, spec)) return false;
    if (spec.inAtLeastGames !== null && stats.breakPointGames < spec.inAtLeastGames) return false;
    if (spec.inAtMostGames !== null && stats.breakPointGames > spec.inAtMostGames) return false;
    return true;
  },

  // Pourcentage de première balle : { "below": 55, "who": "any" }.
  // who : any (défaut) | all | server | returner | 0 | 1
  firstServePercent: (match, value) => {
    const spec = percentSpec(value);
    const sides = sidesFor(match, spec.who);
    if (sides.length === 0) return false;

    const values = sides.map((side) => match.firstServe?.[side] ?? null);
    const known = values.filter((v) => v !== null);
    if (known.length === 0) return false; // information absente : on ne devine pas

    const test = (v) =>
      (spec.below === null || v < spec.below) && (spec.above === null || v > spec.above);

    return spec.who === 'all' ? values.every((v) => v !== null && test(v)) : known.some(test);
  },
};

// Conditions qui exigent des données détaillées (point par point,
// statistiques). Elles déclenchent l'enrichissement d'un match avant
// évaluation définitive.
export const DEEP_CONDITIONS = new Set(['deuceGames', 'breakPoints', 'firstServePercent']);

function countSpec(value) {
  const spec = typeof value === 'object' && value !== null ? value : { min: value };
  const num = (v) => (v === undefined || v === null ? null : Number(v));
  return {
    min: num(spec.min),
    max: num(spec.max),
    inAtLeastGames: num(spec.inAtLeastGames ?? spec.surJeux ?? spec.spreadOverGames),
    inAtMostGames: num(spec.inAtMostGames),
    scope: spec.scope === 'match' ? 'match' : 'set',
  };
}

function withinCount(actual, spec) {
  if (!Number.isFinite(actual)) return false;
  if (spec.min !== null && actual < spec.min) return false;
  if (spec.max !== null && actual > spec.max) return false;
  return true;
}

function percentSpec(value) {
  const spec = typeof value === 'object' && value !== null ? value : { below: value };
  const num = (v) => (v === undefined || v === null ? null : Number(v));
  return { below: num(spec.below), above: num(spec.above), who: spec.who ?? 'any' };
}

function sidesFor(match, who) {
  if (who === 0 || who === 1) return [who];
  if (who === 'server') return match.server === null ? [] : [match.server];
  if (who === 'returner') return match.server === null ? [] : [1 - match.server];
  return [0, 1];
}

export const CONDITION_NAMES = Object.keys(CONDITIONS);

const COMBINATORS = new Set(['all', 'any', 'not']);

// Vérifie qu'une expression n'utilise que des conditions connues.
export function validateExpression(expression, pathLabel = 'when') {
  const problems = [];
  if (expression === null || typeof expression !== 'object' || Array.isArray(expression)) {
    problems.push(`${pathLabel} : un objet est attendu.`);
    return problems;
  }
  for (const [key, value] of Object.entries(expression)) {
    if (key === 'all' || key === 'any') {
      if (!Array.isArray(value)) {
        problems.push(`${pathLabel}.${key} : une liste est attendue.`);
        continue;
      }
      value.forEach((child, i) => problems.push(...validateExpression(child, `${pathLabel}.${key}[${i}]`)));
    } else if (key === 'not') {
      problems.push(...validateExpression(value, `${pathLabel}.not`));
    } else if (!(key in CONDITIONS)) {
      problems.push(`${pathLabel}.${key} : condition inconnue. Disponibles : ${CONDITION_NAMES.join(', ')}`);
    }
  }
  return problems;
}

// Les clés d'un même objet sont combinées en ET.
export function evaluate(match, expression) {
  if (expression === null || typeof expression !== 'object') return false;
  const entries = Object.entries(expression);
  if (entries.length === 0) return true;

  return entries.every(([key, value]) => {
    if (key === 'all') return asList(value).every((child) => evaluate(match, child));
    if (key === 'any') return asList(value).some((child) => evaluate(match, child));
    if (key === 'not') return !evaluate(match, value);
    const condition = CONDITIONS[key];
    if (!condition) return false;
    return condition(match, value);
  });
}

export function normalizeRule(rule, index) {
  return {
    id: String(rule.id ?? `regle-${index + 1}`),
    label: String(rule.label ?? rule.id ?? `Règle ${index + 1}`),
    enabled: rule.enabled !== false,
    cooldownMinutes: Number.isFinite(Number(rule.cooldownMinutes)) ? Number(rule.cooldownMinutes) : 120,
    repeat: rule.repeat === true,
    when: rule.when ?? {},
  };
}

export function validateRules(rules) {
  const problems = [];
  if (!Array.isArray(rules)) return ['Le fichier de règles doit contenir un tableau « rules ».'];
  const seen = new Set();
  rules.forEach((rule, i) => {
    if (seen.has(rule.id)) problems.push(`Règle « ${rule.id} » : identifiant en double.`);
    seen.add(rule.id);
    if (!rule.when || Object.keys(rule.when).length === 0) {
      problems.push(`Règle « ${rule.id} » : aucune condition « when ».`);
      return;
    }
    problems.push(...validateExpression(rule.when, `Règle « ${rule.id} » -> when`));
  });
  return problems;
}

// Renvoie les règles actives satisfaites par ce match.
export function matchingRules(match, rules) {
  return rules.filter((rule) => rule.enabled && evaluate(match, rule.when));
}

// ---------------------------------------------------------------------------
// Évaluation en deux temps
// ---------------------------------------------------------------------------
// Récupérer le détail d'un match coûte un appel API supplémentaire. On ne le
// fait donc que pour les matchs qui peuvent encore satisfaire une règle une
// fois les conditions cumulées considérées comme « indéterminées ».
// Logique à trois valeurs : true / false / null (indéterminé).

function kleeneAll(values) {
  if (values.includes(false)) return false;
  return values.includes(null) ? null : true;
}

function kleeneAny(values) {
  if (values.includes(true)) return true;
  return values.includes(null) ? null : false;
}

export function evaluateWithUnknown(match, expression, unknown = DEEP_CONDITIONS) {
  if (expression === null || typeof expression !== 'object') return false;
  const entries = Object.entries(expression);
  if (entries.length === 0) return true;

  return kleeneAll(
    entries.map(([key, value]) => {
      if (key === 'all') return kleeneAll(asList(value).map((c) => evaluateWithUnknown(match, c, unknown)));
      if (key === 'any') return kleeneAny(asList(value).map((c) => evaluateWithUnknown(match, c, unknown)));
      if (key === 'not') {
        const inner = evaluateWithUnknown(match, value, unknown);
        return inner === null ? null : !inner;
      }
      if (unknown.has(key)) return null;
      const condition = CONDITIONS[key];
      return condition ? condition(match, value) : false;
    }),
  );
}

// Le match mérite-t-il un appel API supplémentaire ?
export function couldMatch(match, expression) {
  return evaluateWithUnknown(match, expression) !== false;
}

export function usesDeepConditions(expression) {
  if (expression === null || typeof expression !== 'object') return false;
  return Object.entries(expression).some(([key, value]) => {
    if (key === 'all' || key === 'any') return asList(value).some(usesDeepConditions);
    if (key === 'not') return usesDeepConditions(value);
    return DEEP_CONDITIONS.has(key);
  });
}

// ---------------------------------------------------------------------------
// Explication détaillée (mode --explain) : quelle condition passe, laquelle
// bloque, et avec quelle valeur observée.
// ---------------------------------------------------------------------------

export function observed(match, key) {
  const stats = statsFor(match, 'set');
  switch (key) {
    case 'currentSet': return match.currentSet;
    case 'minGamesInSet': return gamesInCurrentSet(match);
    case 'minDurationMinutes': return match.durationMinutes;
    case 'setScore':
    case 'setsLead': return match.setsWon.join('-');
    case 'deuceGames': return stats ? stats.deuceGames : 'inconnu';
    case 'breakPoints': return stats ? `${stats.breakPoints} sur ${stats.breakPointGames} jeu(x)` : 'inconnu';
    case 'firstServePercent': return match.firstServe.map((v) => (v === null ? '?' : `${v}%`)).join(' / ');
    case 'player': return match.players.map((p) => p.name).join(' / ');
    case 'tournament': return match.tournament;
    case 'category': return match.category;
    default: return undefined;
  }
}

export function explain(match, expression, depth = 0, lines = []) {
  if (expression === null || typeof expression !== 'object') return lines;

  for (const [key, value] of Object.entries(expression)) {
    if (key === 'all' || key === 'any') {
      const children = asList(value);
      lines.push({ depth, label: key === 'all' ? 'toutes ces conditions' : 'au moins une de ces conditions', ok: evaluate(match, { [key]: children }) });
      children.forEach((child) => explain(match, child, depth + 1, lines));
    } else if (key === 'not') {
      lines.push({ depth, label: 'aucune de ces conditions', ok: evaluate(match, { not: value }) });
      explain(match, value, depth + 1, lines);
    } else {
      const seen = observed(match, key);
      lines.push({
        depth,
        label: `${key} = ${JSON.stringify(value)}`,
        detail: seen === undefined ? null : `observé : ${seen}`,
        ok: evaluate(match, { [key]: value }),
      });
    }
  }
  return lines;
}
