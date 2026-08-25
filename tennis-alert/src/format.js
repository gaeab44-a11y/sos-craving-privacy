import { statsFor } from './match.js';

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatDuration(minutes) {
  if (!Number.isFinite(minutes)) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

export function formatSets(match) {
  if (!match.sets.length) return '—';
  return match.sets.map((s) => `${s.a}-${s.b}`).join(' ');
}

// Résumé d'une ligne, utilisé aussi dans les logs.
export function summarize(match) {
  const names = match.players.map((p) => p.name).join(' vs ');
  const parts = [`sets ${match.setsWon.join('-')}`];
  if (match.games) parts.push(`set ${match.currentSet} : ${match.games.join('-')}`);
  if (match.points) parts.push(`jeu ${match.points.a}-${match.points.b}`);
  return `${names} [${parts.join(' · ')}]`;
}

export function buildTelegramMessage(rule, match) {
  const lines = [];
  lines.push(`🎾 <b>${escapeHtml(rule.label)}</b>`);

  const [p1, p2] = match.players;
  const serve = match.server === null ? '' : ` (service : ${escapeHtml(match.players[match.server].name)})`;
  lines.push(`<b>${escapeHtml(p1.name)}</b> vs <b>${escapeHtml(p2.name)}</b>`);

  const context = [match.tournament, match.round, match.category].filter(Boolean).join(' · ');
  if (context) lines.push(`<i>${escapeHtml(context)}</i>`);

  lines.push('');
  lines.push(`Sets : <b>${match.setsWon.join(' - ')}</b>  (${escapeHtml(formatSets(match))})`);

  if (match.games) {
    const label = match.tiebreak ? 'Jeu décisif' : `Set ${match.currentSet}`;
    lines.push(`${label} : <b>${match.games.join(' - ')}</b>`);
  }
  if (match.points) {
    lines.push(`Points : <b>${escapeHtml(`${match.points.a} - ${match.points.b}`)}</b>${serve}`);
  }

  const stats = statsFor(match, 'set');
  if (stats) {
    lines.push('');
    lines.push(`Depuis le début du set ${match.currentSet} :`);
    lines.push(`· ${stats.deuceGames} jeu(x) passé(s) par 40A sur ${stats.gamesPlayed}`);
    lines.push(`· ${stats.breakPoints} balle(s) de break sur ${stats.breakPointGames} jeu(x)`);
  }

  const firstServe = match.firstServe ?? [null, null];
  if (firstServe.some((value) => value !== null)) {
    const detail = match.players
      .map((player, side) => `${escapeHtml(player.name)} ${firstServe[side] === null ? '?' : `${firstServe[side]}%`}`)
      .join(' · ');
    lines.push(`· 1re balle : ${detail}`);
  }

  const duration = formatDuration(match.durationMinutes);
  if (duration) lines.push(`Durée : ${duration}`);

  return lines.join('\n');
}
