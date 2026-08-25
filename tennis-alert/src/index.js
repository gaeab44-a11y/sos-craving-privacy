#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadConfig, loadEnvFile, validateConfig } from './config.js';
import { log, setLevel } from './log.js';
import { createProvider } from './providers/index.js';
import { createTelegramNotifier, sendWithRetry } from './notify/telegram.js';
import { createState } from './state.js';
import { buildTelegramMessage, summarize } from './format.js';
import { matchingRules, normalizeRule, validateRules } from './rules/engine.js';

function parseArgs(argv) {
  const args = { envFile: '.env' };
  for (const arg of argv) {
    if (arg === '--once') args.once = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--check') args.check = true;
    else if (arg === '--dump') args.dump = true;
    else if (arg === '--test-telegram') args.testTelegram = true;
    else if (arg === '--verbose') args.verbose = true;
    else if (arg.startsWith('--env=')) args.envFile = arg.slice('--env='.length);
    else if (arg === '--help' || arg === '-h') args.help = true;
    else log.warn(`Option inconnue ignorée : ${arg}`);
  }
  return args;
}

const HELP = `
tennis-alert — alertes Telegram sur les matchs de tennis en direct

  npm start                 surveille en continu
  npm run once              une seule vérification (pour un cron)
  npm run check             vérifie la configuration et les règles, puis quitte
  npm run demo              rejoue des matchs de test sans rien envoyer
  npm run dump              affiche les matchs en direct tels que l'API les renvoie
  npm run telegram:whoami   trouve ton TELEGRAM_CHAT_ID
  npm run telegram:test     envoie un message de test

Options : --once  --dry-run  --check  --dump  --test-telegram  --verbose  --env=chemin
`;

export function loadRules(file) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  const raw = Array.isArray(parsed) ? parsed : parsed.rules;
  if (!Array.isArray(raw)) throw new Error(`${file} doit contenir un tableau « rules ».`);
  const rules = raw.map(normalizeRule);
  const problems = validateRules(rules);
  if (problems.length > 0) {
    throw new Error(`Règles invalides :\n  - ${problems.join('\n  - ')}`);
  }
  return rules;
}

// Une passe complète : récupérer, normaliser, évaluer, alerter.
export async function runCycle({ provider, notifier, rules, state, config, now = Date.now(), sendOptions }) {
  const rows = await provider.fetchRows();
  const matches = [];

  for (const row of rows) {
    let match;
    try {
      match = provider.normalize(row, { now, timezone: config.apiTennisTimezone });
    } catch (error) {
      log.warn('Match illisible, ignoré :', error.message);
      continue;
    }
    if (!match.id) continue;

    // Secours pour la durée quand l'heure officielle est absente ou aberrante.
    const seenAt = state.firstSeen(match.id, now);
    if (!Number.isFinite(match.durationMinutes)) {
      match.startedAt = seenAt;
      match.durationMinutes = Math.max(0, Math.round((now - seenAt) / 60000));
    }
    matches.push(match);
  }

  const alerts = [];
  for (const match of matches) {
    for (const rule of matchingRules(match, rules)) {
      if (!state.shouldFire(rule, match.id, now)) {
        log.debug(`Déjà signalé : « ${rule.label} » — ${summarize(match)}`);
        continue;
      }
      const text = buildTelegramMessage(rule, match);
      try {
        await sendWithRetry(notifier, text, sendOptions);
        state.markFired(rule.id, match.id, now);
        alerts.push({ rule, match });
        log.info(`🔔 « ${rule.label} » — ${summarize(match)}`);
      } catch (error) {
        log.error(`Alerte non envoyée (« ${rule.label} ») : ${error.message}`);
      }
    }
  }

  state.prune(now);
  state.save();
  return { matches, alerts };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return 0;
  }

  loadEnvFile(args.envFile);
  const config = loadConfig();
  if (args.dryRun) config.dryRun = true;
  setLevel(args.verbose ? 'debug' : config.logLevel);

  const problems = validateConfig(config, { dryRun: config.dryRun || args.dump });
  if (problems.length > 0) {
    log.error(`Configuration incomplète :\n  - ${problems.join('\n  - ')}`);
    log.error('Copie .env.example vers .env et remplis-le.');
    return 1;
  }

  const rules = loadRules(config.rulesFile);
  const active = rules.filter((r) => r.enabled);
  log.info(`Source : ${config.provider} · ${active.length}/${rules.length} règle(s) active(s)${config.dryRun ? ' · DRY-RUN' : ''}`);

  if (args.check) {
    for (const rule of rules) log.info(`  ${rule.enabled ? '✓' : '·'} ${rule.id} — ${rule.label}`);
    log.info('Configuration et règles valides.');
    return 0;
  }

  const provider = createProvider(config);
  const notifier = createTelegramNotifier({
    token: config.telegramToken,
    chatId: config.telegramChatId,
    dryRun: config.dryRun,
  });

  if (args.testTelegram) {
    await sendWithRetry(notifier, '🎾 <b>tennis-alert</b>\nTest réussi : les alertes arriveront bien ici.');
    log.info('Message de test envoyé.');
    return 0;
  }

  if (args.dump) {
    const rows = await provider.fetchRows();
    const now = Date.now();
    console.log(JSON.stringify(
      rows.map((row) => ({ brut: row, normalise: provider.normalize(row, { now, timezone: config.apiTennisTimezone }) })),
      null,
      2,
    ));
    return 0;
  }

  const state = createState(config.stateFile);

  if (args.once) {
    const { matches, alerts } = await runCycle({ provider, notifier, rules, state, config });
    log.info(`${matches.length} match(s) en direct · ${alerts.length} alerte(s) envoyée(s).`);
    return 0;
  }

  let stopping = false;
  const stop = () => {
    if (stopping) process.exit(0);
    stopping = true;
    log.info('Arrêt demandé, fin du cycle en cours…');
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  log.info(`Surveillance démarrée (vérification toutes les ${config.pollIntervalSeconds} s). Ctrl+C pour arrêter.`);
  let consecutiveFailures = 0;

  while (!stopping) {
    try {
      const { matches, alerts } = await runCycle({ provider, notifier, rules, state, config });
      consecutiveFailures = 0;
      log.debug(`${matches.length} match(s) en direct · ${alerts.length} alerte(s).`);
    } catch (error) {
      consecutiveFailures += 1;
      log.error(`Cycle en échec (${consecutiveFailures}) : ${error.message}`);
      if (consecutiveFailures >= 10) {
        log.error('Trop d’échecs consécutifs, arrêt.');
        return 1;
      }
    }
    // Après un échec, on espace les tentatives (jusqu'à 5 minutes).
    const wait = config.pollIntervalSeconds * 1000 * Math.min(2 ** consecutiveFailures, 5);
    for (let waited = 0; waited < wait && !stopping; waited += 250) await sleep(250);
  }

  log.info('Arrêté.');
  return 0;
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  main()
    .then((code) => process.exit(code ?? 0))
    .catch((error) => {
      log.error(error.stack ?? error.message);
      process.exit(1);
    });
}
