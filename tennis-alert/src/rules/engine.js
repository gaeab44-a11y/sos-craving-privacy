import {
  hasBreakPoint,
  hasMatchPoint,
  hasSetPoint,
  gamesInCurrentSet,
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
};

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
