#!/usr/bin/env node
// Affiche les chat_id qui ont écrit au bot, pour remplir TELEGRAM_CHAT_ID.
import { loadEnvFile, loadConfig } from '../src/config.js';

loadEnvFile('.env');
const config = loadConfig();

if (!config.telegramToken) {
  console.error('TELEGRAM_BOT_TOKEN est vide. Renseigne-le dans .env puis relance.');
  process.exit(1);
}

const response = await fetch(`https://api.telegram.org/bot${config.telegramToken}/getUpdates`);
const body = await response.json();

if (!body.ok) {
  console.error(`Telegram : ${body.description ?? 'requête refusée'}`);
  process.exit(1);
}

const chats = new Map();
for (const update of body.result ?? []) {
  const chat = update.message?.chat ?? update.channel_post?.chat;
  if (chat) chats.set(chat.id, chat);
}

if (chats.size === 0) {
  console.log('Aucun message reçu. Ouvre Telegram, écris « salut » à ton bot, puis relance cette commande.');
  process.exit(0);
}

console.log('Conversations trouvées :\n');
for (const chat of chats.values()) {
  const name = chat.title ?? [chat.first_name, chat.last_name].filter(Boolean).join(' ');
  console.log(`  TELEGRAM_CHAT_ID=${chat.id}   (${chat.type} — ${name || 'sans nom'})`);
}
