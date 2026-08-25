const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

let current = LEVELS.info;

export function setLevel(name) {
  if (name && name in LEVELS) current = LEVELS[name];
}

function emit(level, args) {
  if (LEVELS[level] > current) return;
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const stream = level === 'error' || level === 'warn' ? console.error : console.log;
  stream(`${stamp} ${level.toUpperCase().padEnd(5)}`, ...args);
}

export const log = {
  error: (...a) => emit('error', a),
  warn: (...a) => emit('warn', a),
  info: (...a) => emit('info', a),
  debug: (...a) => emit('debug', a),
};
