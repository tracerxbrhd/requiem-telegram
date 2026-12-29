import { inspect } from './commands.js';
import { api, kv, tasks } from 'sdk';
import { clock, read, key } from './accounts.js';
import { premium } from './billing.js';

export const flags = [
  'enabled',
  'incoming',
  'outgoing',
  'text',
  'photo',
  'video',
  'voice',
  'files',
  'other',
  'edit',
  'delete',
  'cap',
  'alerts',
  'bots',
  'commands',
];
export const options = (c, id) => ({ ...c.defaults, ...c.overrides?.[id] });
export const category = (m) =>
  m.photo
    ? 'photo'
    : m.video || m.animation || m.video_note
      ? 'video'
      : m.voice || m.audio
        ? 'voice'
        : m.document
          ? 'files'
          : m.text
            ? 'text'
            : 'other';
export function allows(c, m, kind) {
  const opt = options(c, m.chat.id);
  if (opt.enabled === false || opt[kind] === false) return false;
  if (kind === 'delete') return true;
  const out = m.from?.id === c.owner || m.sender_business_bot;
  return opt[out ? 'outgoing' : 'incoming'] !== false && opt[category(m)] !== false;
}

export function matches(text, pattern, mode) {
  const norm = (s) => s.toLowerCase().trim().replace(/\s+/gu, ' ');
  const a = norm(text),
    b = norm(pattern);
  if (!b) return true;
  if (mode === 'part') return a.includes(b);
  const words = (s) => s.split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
  if (mode === 'phrase')
    return (
      (' ' + words(a).join(' ') + ' ').includes(' ' + words(b).join(' ') + ' ') && words(b).length > 0
    );
  return words(a).some((w) => (mode === 'start' ? w.startsWith(b) : w === b));
}
export async function track(c, m, kind) {
  const peer = m.chat.id;
  const who = c.ns + 'peer:' + peer;
  const name =
    [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ').slice(0, 90) || String(peer);
  await kv.set(who, { id: peer, name, at: clock() }, { ttl: 2592000 });
  await inspect(c, m);
  if (kind !== 'new') return;
  const out = m.from?.id === c.owner || !!m.sender_business_bot;
  const day = Math.floor(clock() / 86400);
  await kv.incr(c.ns + 'day:' + day + ':' + (out ? 'out' : 'in'), 1, { ttl: 2592000 });
  if (out) await kv.delete(c.ns + 'wait:' + peer);
  if (out || m.from?.is_bot || m.is_from_offline) return;
  if (c.away?.[peer] && c.reply) {
    if (
      (await kv.add(c.ns + 'reply:' + peer, 1, { ttl: 300 })) &&
      (await read(key(c.owner)))?.rev === c.rev
    )
      await api.sendMessage({
        business_connection_id: c.connection,
        chat_id: peer,
        text: c.away[peer],
        link_preview_options: { is_disabled: true },
      });
    return;
  }
  if (!c.rules?.length) return;
  const rules = c.rules.slice(0, (await premium(c.owner)) ? 20 : 2);
  const text = (m.text || m.caption || '').toLowerCase();
  for (const r of rules) {
    if (
      !r.on ||
      (r.peer && r.peer !== peer) ||
      (r.kind && category(m) !== r.kind) ||
      !matches(text, r.match, r.search)
    )
      continue;
    if (!(await kv.add(c.ns + 'cool:' + r.id + ':' + peer, 1, { ttl: 300 }))) continue;
    if ((await read(key(c.owner)))?.rev !== c.rev) return;
    if (r.action === 'notify')
      await api.sendMessage({
        chat_id: c.owner,
        text: 'Правило «' + r.name + '» · ' + name,
        protect_content: true,
        link_preview_options: { is_disabled: true },
      });
    if (r.action === 'reply' && c.reply && (await kv.add(c.ns + 'reply:' + peer, 1, { ttl: 300 })))
      await api.sendMessage({
        business_connection_id: c.connection,
        chat_id: peer,
        text: r.answer,
        ...(r.quote ? { reply_parameters: { message_id: m.message_id } } : {}),
        link_preview_options: { is_disabled: true },
      });
    if (r.action === 'wait') {
      await kv.set(c.ns + 'wait:' + peer, m.message_id, { ttl: 86400 });
      await tasks.enqueue(
        'followup',
        { owner: c.owner, ns: c.ns, rev: c.rev, peer, id: m.message_id },
        { delay: 3600 },
      );
    }
    break;
  }
}
