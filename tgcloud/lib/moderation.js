import { matches } from './features.js';
import { api, kv } from 'sdk';
import { read, account, save } from './accounts.js';

export async function moderate(m) {
  const group = m.chat.id;
  const init = /^\/moderate(?:@(\w+))?(?:\s|$)/.exec(m.text || '');
  if (init) {
    if (init[1] && init[1].toLowerCase() !== (await api.getMe({})).username.toLowerCase()) return false;
    const creator = await api.getChatMember({ chat_id: group, user_id: m.from.id });
    if (creator.status !== 'creator') return true;
    const owner = m.from.id,
      c = await account(owner);
    if (!c || group === c.group) return true;
    const list = c.groups || [];
    if (!list.includes(group) && list.length < 12) {
      await save(c, { groups: [...list, group] });
    }
    if (list.includes(group) || list.length < 12) await kv.set('mod:' + group, { owner, ns: c.ns });
    await api.sendMessage({ chat_id: owner, text: 'Настройки группы → Requiem → Правила' });
    return true;
  }
  const source = (m.text || m.caption || '').toLowerCase();
  if (!source) return false;
  const ref = await read('mod:' + group);
  if (!ref) return false;
  const c = await account(ref.owner);
  const mod = c?.moderation?.[group];
  if (!mod?.on || c.ns !== ref.ns || c.group === group) return false;
  if (
    !(
      mod.links &&
      (/https?:\/\/|t\.me\//i.test(source) ||
        [...(m.entities || []), ...(m.caption_entities || [])].some((e) =>
          ['url', 'text_link'].includes(e.type),
        ))
    ) &&
    !mod.words.some((w) => matches(source, w, mod.search || 'part'))
  )
    return false;
  const status = async (user_id) => (await api.getChatMember({ chat_id: group, user_id })).status;
  if (
    (await status(c.owner)) !== 'creator' ||
    ['administrator', 'creator'].includes(await status(m.from.id))
  )
    return false;
  if (mod.remove) await api.deleteMessage({ chat_id: group, message_id: m.message_id });
  await kv.incr(c.ns + 'violations:' + group, 1);
  return true;
}
