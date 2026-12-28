import { api, kv } from 'sdk';
import { read, guard, topicKey, count } from './state.js';
import { request, asMedia } from './format.js';

const retention = { ttl: 30 * 86400 };
const mapping = (job, thread, id) => ['msg', job.group, thread, job.peer, id].join(':');

export async function publish(c, job, items) {
  if (!(await guard(c))) {
    await count('skipped');
    return;
  }
  const key = topicKey(c, job.peer);
  let thread = await read(key);
  if (!thread) {
    if (job.deleted) {
      await count('skipped');
      return;
    }
    if (!(await kv.add('lock:' + key, 1, { ttl: 15 }))) return 2;
    try {
      thread = await read(key);
      if (!thread) {
        const created = await api.createForumTopic({ chat_id: c.group, name: items[0].title });
        thread = created.message_thread_id;
        await kv.set(key, thread);
      }
    } finally {
      await kv.delete('lock:' + key);
    }
  }
  const target = {
    chat_id: c.group,
    message_thread_id: thread,
    protect_content: true,
    disable_notification: true,
  };
  const lookup = (id) => read(mapping(job, thread, id));
  const first = items[0];
  const original = job.deleted ? job.deleted[0] : first.edit ? first.id : first.reply;
  const prev = original && (await lookup(original));
  if (prev) target.reply_parameters = { message_id: prev, allow_sending_without_reply: true };
  let method, params;
  if (job.deleted) {
    const ids = job.deleted;
    const listed = ids.slice(0, 80).join(', ') + (ids.length > 80 ? '…' : '');
    method = 'sendMessage';
    params = {
      text:
        '🗑 Удалено сообщений · ' +
        ids.length +
        '\nID · ' +
        listed +
        (prev ? '\nОтвет на первую связанную запись.' : '\nПервая копия не найдена.'),
    };
  } else if (items.length > 1) {
    method = 'sendMediaGroup';
    params = { media: items.map(asMedia) };
  } else {
    [method, params] = request(first);
  }
  if ((await read('config'))?.rev !== c.rev) {
    await count('skipped');
    return;
  }
  let result;
  try {
    result = await api[method]({ ...target, ...params });
  } catch (e) {
    if (e.code === 400 && /thread not found|topic_deleted/i.test(e.description || '')) {
      await kv.compareAndSwap(key, thread, 0);
      if (!job.deleted) return 1;
    }
    throw e;
  }
  const sent = Array.isArray(result) ? result : [result];
  if (!job.deleted) {
    for (let i = 0; i < items.length; i++) {
      const id = sent[i]?.message_id;
      if (id) await kv.set(mapping(job, thread, items[i].id), id, retention);
    }
  }
  await count('sent', sent.length);
}
