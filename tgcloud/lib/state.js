import { api, kv } from 'sdk';

import { read, save, key, account } from './accounts.js';
export { read };
export const count = (c, name, n = 1) => kv.incr(c.ns + 'stat:' + name, n);
export const topicKey = (c, peer) => c.ns + 'topic:' + c.group + ':' + peer;
export const change = (c, patch) => save(c, { ...patch, active: patch.active === true });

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
  if (!c.active || (await read(key(c.owner)))?.rev !== c.rev) return false;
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
  return (await read(key(c.owner)))?.rev === c.rev;
}

export async function timing(c, start) {
  const ms = Date.now() - start;
  await count(c, 'ms', ms);
  await count(c, 'samples');
  const current = (await read(c.ns + 'times')) || [];
  await kv.set(c.ns + 'times', [...current.slice(-99), ms]);
}

export async function membership(event) {
  const id = await read('forum:' + event.chat.id);
  const c = await account(id);
  if (c?.active && c.group === event.chat.id) await change(c, {});
}
