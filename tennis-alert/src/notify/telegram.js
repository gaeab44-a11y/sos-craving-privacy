import { log } from '../log.js';

const API = 'https://api.telegram.org';

export function createTelegramNotifier({ token, chatId, dryRun = false, fetchImpl = fetch }) {
  return {
    name: 'telegram',
    async send(text) {
      if (dryRun) {
        log.info(`[dry-run] message non envoyé :\n${text}\n`);
        return { ok: true, dryRun: true };
      }

      const response = await fetchImpl(`${API}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });

      const body = await response.json().catch(() => ({}));
      if (!response.ok || body.ok === false) {
        throw new Error(`Telegram a refusé le message : ${body.description ?? response.status}`);
      }
      return body;
    },
  };
}

// Envoi avec quelques tentatives : une coupure réseau ne doit pas tuer la boucle.
export async function sendWithRetry(notifier, text, { attempts = 3, waitMs = 2000, sleep = defaultSleep } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await notifier.send(text);
    } catch (error) {
      lastError = error;
      log.warn(`Envoi Telegram échoué (tentative ${attempt}/${attempts}) : ${error.message}`);
      if (attempt < attempts) await sleep(waitMs * attempt);
    }
  }
  throw lastError;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
