import { key as accountKey } from './accounts.js';
import { api, kv } from 'sdk';
import { read, guard, topicKey, count } from './state.js';
import { article, deletion } from './article.js';
import { request, asMedia } from './format.js';

const retention = { ttl: 30 * 86400 };
const mapping = (job, thread, id) => job.ns + ['msg', job.group, thread, job.peer, id].join(':');

export async function publish(c, job, items) {
  if (!(await guard(c))) {
    await count(c, 'skipped');
    return;
  }
  const key = topicKey(c, job.peer);
  let thread = await read(key);
  if (!thread && c.legacy && thread === null) {
    thread = await read(key.slice(c.ns.length));
    if (thread) await kv.set(key, thread);
  }
  if (!thread) {
    if (job.deleted) {
      await count(c, 'skipped');
      return;
    }
    if (!(await kv.add(key + ':lock', 1, { ttl: 15 }))) return 2;
    try {
      thread = await read(key);
      if (!thread) {
        const created = await api.createForumTopic({ chat_id: c.group, name: items[0].title });
        thread = created.message_thread_id;
        await kv.set(key, thread);
      }
    } finally {
      await kv.delete(key + ':lock');
    }
  }
  if (c.reply) await kv.set(c.ns + 'thread:' + job.group + ':' + thread, job.peer, retention);
  const target = {
    chat_id: c.group,
    message_thread_id: thread,
    protect_content: true,
    disable_notification: true,
  };
  const lookup = async (id) => {
    const ref = mapping(job, thread, id);
    return (await read(ref)) || (c.legacy ? await read(ref.slice(c.ns.length)) : null);
  };
  const first = items[0];
  const original = job.deleted ? job.deleted[0] : first.edit ? first.id : first.reply;
  const record = original && (await lookup(original));
  const prev = record?.id || record;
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
  // Keep native albums, round videos and stickers. Old retry payloads lack article metadata.
  const rich = first?.authorId && items.length === 1 && !['sticker', 'video_note'].includes(first.kind);
  const variants = [];
  if (job.deleted) variants.push(deletion(job, prev, thread, record?.outgoing, c.owner));
  if (rich) variants.push(article(first));
  let result;
  try {
    for (const variant of [...variants, null]) {
      if ((await read(accountKey(c.owner)))?.rev !== c.rev) {
        await count(c, 'skipped');
        return;
      }
      try {
        result = variant
          ? await api.sendRichMessage({ ...target, rich_message: variant })
          : await api[method]({ ...target, ...params });
        break;
      } catch (error) {
        if (
          !variant ||
          error.code !== 400 ||
          /thread not found|topic_deleted/i.test(error.description || '')
        )
          throw error;
      }
    }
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
      if (id)
        await kv.set(
          mapping(job, thread, items[i].id),
          items[i].authorId ? { id, outgoing: items[i].authorId === c.owner } : id,
          retention,
        );
    }
  }
  await count(c, 'sent', sent.length);
}
