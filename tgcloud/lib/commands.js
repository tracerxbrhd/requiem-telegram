import { api, kv } from 'sdk';
import { save, read, key } from './accounts.js';
export const help = [
  'Включение · Приложение → Правила → Команды',
  '.afk Текст — автоответ в этом чате',
  '.back — убрать автоответ',
  '.sw — сменить раскладку в ответе',
  '.flip — бросить монету',
  '.time +4 — время по UTC со сдвигом',
  '.id — ID диалога в личку',
  '.help — эта памятка',
].join('\n');
export function swap(text) {
  const en = "qwertyuiop[]asdfghjkl;'zxcvbnm,.",
    ru = 'йцукенгшщзхъфывапролджэячсмитьбю';
  const [from, to] = /[а-яё]/i.test(text) ? [ru, en] : [en, ru];
  return [...text]
    .map((s) => {
      const i = from.indexOf(s.toLowerCase());
      return i < 0 ? s : s !== s.toLowerCase() ? to[i].toUpperCase() : to[i];
    })
    .join('');
}
export async function command(c, m) {
  if (m.from?.id !== c.owner || m.sender_business_bot || m.is_from_offline || !m.text?.startsWith('.'))
    return false;
  const [cmd, ...args] = m.text.trim().split(/\s+/);
  const peer = m.chat.id;
  const tell = (text) => api.sendMessage({ chat_id: c.owner, protect_content: true, text });
  const send = (text) =>
    c.reply
      ? api.sendMessage({
          chat_id: peer,
          business_connection_id: c.connection,
          text,
          link_preview_options: { is_disabled: true },
        })
      : tell('Нет права отвечать в чате');
  const text = args.join(' ');
  if (!['.help', '.afk', '.back', '.sw', '.flip', '.id', '.time'].includes(cmd)) return false;
  if ((await read(key(c.owner)))?.rev !== c.rev) return true;
  if (cmd === '.help') await tell(help);
  if (cmd === '.id') await tell('ID диалога · ' + peer);
  if (cmd === '.afk' || cmd === '.back') {
    if (cmd === '.afk' && (!c.reply || text.length > 300))
      await tell('Нужно право ответа и до 300 символов');
    else {
      const away = { ...c.away };
      if (cmd === '.back') delete away[peer];
      else away[peer] = text || 'Сейчас занят. Отвечу позже.';
      await save(c, { away });
      await tell('Автоответ · ' + peer + ' · ' + (away[peer] ? 'включён' : 'выключен'));
    }
  }
  if (cmd === '.flip') await send(Math.random() < 0.5 ? 'Орёл' : 'Решка');
  if (cmd === '.sw') {
    const r = m.reply_to_message;
    const source = text || (r?.from?.id === c.owner && !r.has_protected_content && r.text);
    if (source) await send(swap(source));
    else await tell('Ответь на свой текст или введи .sw ghbdtn');
  }
  if (cmd === '.time') {
    if (!/^[+-]?\d{1,2}$/.test(text || '0') || +text > 14 || +text < -12)
      await tell('Укажи сдвиг UTC от −12 до +14');
    else
      await send(
        new Date(Date.now() + Number(text) * 3600000).toISOString().slice(11, 16) +
          ' UTC' +
          (+text >= 0 ? '+' : '') +
          Number(text),
      );
  }
  return true;
}
export async function inspect(c, m) {
  if (m.from?.id === c.owner || m.sender_business_bot || m.is_from_offline) return;
  const peer = m.chat.id;
  const warn = c.defaults?.alerts;
  if (!warn || (m.from?.is_bot && !c.defaults?.bots)) return;
  const flags = [];
  if (/\.(exe|com|bat|scr|cmd|msi|vbs|js|ps1|apk|jar|lnk)$/i.test(m.document?.file_name || ''))
    flags.push('исполняемый файл');
  if ([...(m.entities || []), ...(m.caption_entities || [])].some((e) => e.type === 'text_link'))
    flags.push('скрытая ссылка');
  if (m.reply_markup?.inline_keyboard) flags.push('кнопки');
  if (
    flags.length &&
    (await kv.add(c.ns + 'warn:' + peer, 1, { ttl: 300 })) &&
    (await read(key(c.owner)))?.rev === c.rev
  )
    await api.sendMessage({
      chat_id: c.owner,
      text: 'Проверь сообщение · ' + peer + '\n' + flags.join(' · '),
      protect_content: true,
    });
}
