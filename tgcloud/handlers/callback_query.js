import { api } from 'sdk';
import { panel } from '../lib/panel.js';
import { read } from '../lib/state.js';

export default async function (q) {
  const c = await read('config');
  const m = q.message;
  if (!c || q.from.id !== c.owner || m?.chat.type !== 'private' || m.chat.id !== c.owner) return;
  await api.answerCallbackQuery({ callback_query_id: q.id }).catch(() => {});
  return panel(c, q.data, m.message_id, q.from);
}
