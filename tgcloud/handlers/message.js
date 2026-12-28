import { api } from 'sdk';
import { panel } from '../lib/panel.js';
import { read, change, safeGroup } from '../lib/state.js';

export default async function (m) {
  if (!m.from || m.from.is_bot || m.sender_chat || !m.text?.startsWith('/')) return;
  const [cmd, target] = m.text.split(/\s/)[0].split('@');
  if (target && target.toLowerCase() !== (await api.getMe({})).username.toLowerCase()) return;
  const privateChat = m.chat.type === 'private' && m.chat.id === m.from.id;
  const c = await read('config');
  if (privateChat && (cmd === '/id' || (!c && cmd === '/start')))
    return api.sendMessage({ chat_id: m.chat.id, text: 'Твой Telegram ID · ' + m.from.id });
  if (!c || m.from.id !== c.owner) return;
  if (cmd === '/bind' && m.chat.type === 'supergroup') {
    if (!(await safeGroup(m.chat.id, c.owner)))
      return api.sendMessage({
        chat_id: c.owner,
        text: 'Нужен закрытый форум. Только ты (создатель) и бот с правом управления темами.',
      });
    return panel(await change(c, { group: m.chat.id }), 'archive');
  }
  if (!privateChat) return;
  const pages = {
    '/start': 'home',
    '/help': 'home',
    '/archive': 'archive',
    '/profile': 'profile',
    '/stats': 'stats',
    '/pause': 'pause',
    '/check': 'check',
  };
  if (pages[cmd]) return panel(c, pages[cmd], undefined, m.from);
}
