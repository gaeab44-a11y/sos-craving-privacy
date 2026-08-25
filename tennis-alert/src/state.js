import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { log } from './log.js';

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// Mémoire persistante minimale : quand une alerte a été envoyée, et quand un
// match a été vu pour la première fois (secours pour calculer sa durée).
export function createState(file) {
  let data = { alerts: {}, matches: {} };

  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      data = {
        alerts: parsed.alerts ?? {},
        matches: parsed.matches ?? {},
      };
    } catch (error) {
      log.warn(`État illisible (${file}), on repart de zéro :`, error.message);
    }
  }

  const key = (ruleId, matchId) => `${ruleId}::${matchId}`;

  return {
    data,

    firstSeen(matchId, now = Date.now()) {
      if (!data.matches[matchId]) data.matches[matchId] = now;
      return data.matches[matchId];
    },

    lastFired(ruleId, matchId) {
      return data.alerts[key(ruleId, matchId)] ?? null;
    },

    // Faut-il envoyer cette alerte, ou l'a-t-on déjà signalée récemment ?
    shouldFire(rule, matchId, now = Date.now()) {
      const previous = this.lastFired(rule.id, matchId);
      if (previous === null) return true;
      if (!rule.repeat) return false;
      return now - previous >= rule.cooldownMinutes * 60 * 1000;
    },

    markFired(ruleId, matchId, now = Date.now()) {
      data.alerts[key(ruleId, matchId)] = now;
    },

    prune(now = Date.now()) {
      for (const [k, timestamp] of Object.entries(data.alerts)) {
        if (now - timestamp > RETENTION_MS) delete data.alerts[k];
      }
      for (const [k, timestamp] of Object.entries(data.matches)) {
        if (now - timestamp > RETENTION_MS) delete data.matches[k];
      }
    },

    save() {
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(data, null, 2));
      renameSync(tmp, file); // écriture atomique : pas d'état corrompu
    },
  };
}
