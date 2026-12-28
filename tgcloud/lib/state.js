import { api, kv } from 'sdk';

export const read = (key) => kv.get(key, { consistent: true });
export const count = (name, n = 1) => kv.incr('stat:' + name, n);
export const topicKey = (c, peer) => 'topic:' + c.group + ':' + peer;

export async function change(c, patch) {
  const result = await kv.compareAndSwap('config', c, {
    ...c,
    ...patch,
    rev: c.rev + 1,
    active: patch.active === true,
  });
  if (!result.ok) throw new Error('State changed');
  return result.value;
}

export async function safeGroup(group, owner) {
  if (!Number.isSafeInteger(group) || group >= 0) return false;
  const chat = { chat_id: group };
  const [info, member, size, me] = await Promise.all([
    api.getChat(chat),
    api.getChatMember({ ...chat, user_id: owner }),
    api.getChatMemberCount(chat),
    api.getMe({}),
  ]);
  if (
    info.id !== group ||
    info.type !== 'supergroup' ||
    !info.is_forum ||
    info.username ||
    info.active_usernames?.length ||
    info.linked_chat_id ||
    size !== 2 ||
    member.status !== 'creator'
  )
    return false;
  const bot = await api.getChatMember({ ...chat, user_id: me.id });
  return bot.status === 'administrator' && bot.can_manage_topics === true;
}

export async function validConnection(c) {
  if (!c?.connection) return false;
  const link = await api.getBusinessConnection({ business_connection_id: c.connection });
  return link.is_enabled && link.id === c.connection && link.user.id === c.owner;
}

export async function guard(c) {
  if (!c.active || (await read('config'))?.rev !== c.rev) return false;
  let valid;
  try {
    valid = (await validConnection(c)) && (await safeGroup(c.group, c.owner));
  } catch (error) {
    if (error.code === 400) await change(c, {});
    throw error;
  }
  if (!valid) {
    await change(c, {});
    return false;
  }
  return (await read('config'))?.rev === c.rev;
}

export async function timing(start) {
  const ms = Date.now() - start;
  await count('ms', ms);
  await count('samples');
  const current = (await read('times')) || [];
  await kv.set('times', [...current.slice(-99), ms]);
}

export async function membership(event) {
  const c = await read('config');
  if (c?.active && c.group === event.chat.id) await change(c, {});
}
