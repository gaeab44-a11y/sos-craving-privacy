import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

// Petit parseur .env maison : le projet reste sans aucune dépendance.
export function loadEnvFile(file = '.env') {
  if (!existsSync(file)) return;
  const content = readFileSync(file, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|oui|on)$/i.test(String(value).trim());
}

function int(value, fallback) {
  const n = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(n) ? n : fallback;
}

export function loadConfig(env = process.env, { cwd = process.cwd() } = {}) {
  const config = {
    provider: (env.PROVIDER || 'api-tennis').trim().toLowerCase(),
    apiTennisKey: (env.API_TENNIS_KEY || '').trim(),
    apiTennisTimezone: (env.API_TENNIS_TIMEZONE || 'UTC').trim(),
    telegramToken: (env.TELEGRAM_BOT_TOKEN || '').trim(),
    telegramChatId: (env.TELEGRAM_CHAT_ID || '').trim(),
    pollIntervalSeconds: Math.max(10, int(env.POLL_INTERVAL_SECONDS, 15)),
    detailTtlSeconds: Math.max(0, int(env.DETAIL_TTL_SECONDS, 60)),
    rulesFile: path.resolve(cwd, env.RULES_FILE || 'rules.json'),
    stateFile: path.resolve(cwd, env.STATE_FILE || '.state.json'),
    logLevel: (env.LOG_LEVEL || 'info').trim().toLowerCase(),
    dryRun: bool(env.DRY_RUN, false),
  };
  return config;
}

// Renvoie la liste des problèmes bloquants (vide = tout va bien).
export function validateConfig(config, { dryRun = config.dryRun } = {}) {
  const problems = [];
  if (!['api-tennis', 'mock'].includes(config.provider)) {
    problems.push(`PROVIDER inconnu : « ${config.provider} » (attendu : api-tennis ou mock)`);
  }
  if (config.provider === 'api-tennis' && !config.apiTennisKey) {
    problems.push('API_TENNIS_KEY est vide : impossible d’interroger les scores en direct.');
  }
  if (!dryRun) {
    if (!config.telegramToken) problems.push('TELEGRAM_BOT_TOKEN est vide (ou lance avec --dry-run).');
    if (!config.telegramChatId) problems.push('TELEGRAM_CHAT_ID est vide (lance « npm run telegram:whoami »).');
  }
  if (!existsSync(config.rulesFile)) {
    problems.push(`Fichier de règles introuvable : ${config.rulesFile}`);
  }
  return problems;
}
