import { kv, tasks } from 'sdk';
import { read, count, timing, change } from './state.js';
import { normalize, asMedia } from './format.js';
import { publish } from './archive.js';

const now = () => Math.floor(Date.now() / 1000);
const duration = 300;
const ttl = (job) => ({ ttl: Math.max(1, job.until - now()) });
const itemKey = (id) => 'payload:' + id;

async function enqueue(job, delay) {
  if (job.attempt >= 4 || now() + delay >= job.until) {
    await count('failed');
    return false;
  }
  await tasks.enqueue('deliver', { ...job, attempt: job.attempt + 1 }, { delay });
  await count('pending').catch(() => {});
  return true;
}

async function clear(job) {
  for (const id of job.ids) await kv.delete(itemKey(id));
}

// Each album item gets its own capped value. Only update IDs travel in tasks.
async function collect(job, item, album) {
  const key = ['album', job.rev, job.peer, album].join(':');
  await kv.set(itemKey(job.ids[0]), item, ttl(job));
  for (let i = 0; i < 12; i++) {
    const group = await read(key);
    if (group?.sealed || group?.ids.length >= 10) break;
    const ids = [...(group?.ids || []), ...job.ids];
    if (!(await kv.compareAndSwap(key, group, { ids }, ttl(job))).ok) continue;
    if (!group) await enqueue({ ...job, album: key }, 2);
    return;
  }
  return dispatch(job, [item], true);
}

async function seal(key) {
  for (let i = 0; i < 12; i++) {
    const group = await read(key);
    if (!group || group.sealed) return [];
    if ((await kv.compareAndSwap(key, group, { sealed: true }, { ttl: duration })).ok) return group.ids;
  }
  throw new Error('Album busy');
}

async function dispatch(job, items, stored) {
  const c = await read('config');
  let delay;
  if (!c?.active || c.rev !== job.rev || c.group !== job.group || now() >= job.until) {
    await count('skipped');
  } else {
    try {
      delay = await publish(c, job, items);
    } catch (e) {
      if (e.code === 403) await change(c, {});
      if (e.code !== 429) throw e;
      await count('limited');
      delay = Math.max(1, Math.ceil(e.parameters?.retry_after || 5));
    }
  }
  if (delay) {
    if (!stored && items.length) await kv.set(itemKey(job.ids[0]), items[0], ttl(job));
    if (await enqueue(job, delay)) return;
  }
  if (stored || delay) await clear(job);
}

export async function deliver(job) {
  await count('pending', -1).catch(() => {});
  try {
    if (job.album) {
      job.ids = await seal(job.album);
      delete job.album;
      if (!job.ids.length) return count('skipped');
    }
    const items = [];
    for (const id of job.ids) {
      const item = await read(itemKey(id));
      if (!item) {
        await clear(job);
        return count('failed');
      }
      items.push(item);
    }
    items.sort((a, b) => a.id - b.id);
    await dispatch(job, items, true);
  } catch {
    await count('failed');
    await clear(job);
  }
}

export async function receive(m, ctx, kind) {
  const c = await read('config');
  if (
    !c?.active ||
    !c.connection ||
    m.business_connection_id !== c.connection ||
    m.chat?.type !== 'private' ||
    !Number.isSafeInteger(m.chat.id)
  )
    return;
  const start = Date.now();
  const update = ctx.update.update_id;
  if (!Number.isSafeInteger(update)) return;
  await count('received');
  if (!(await kv.add('seen:' + update, 1, { ttl: 172800 }))) return count('duplicates');
  try {
    const job = {
      rev: c.rev,
      group: c.group,
      peer: m.chat.id,
      ids: [],
      attempt: 0,
      until: now() + duration,
    };
    if (kind === 'delete') {
      if (!m.message_ids?.length) return count('skipped');
      job.deleted = m.message_ids;
      job.observed = now();
      await count('deletions', job.deleted.length);
      return await dispatch(job, [], false);
    }
    if (
      m.has_protected_content ||
      m.chat.has_protected_content ||
      m.ephemeral_message_id ||
      m.paid_media ||
      m.is_paid_post ||
      !m.message_id
    )
      return await count('skipped');
    if (kind === 'edit') await count('edits');
    const item = normalize(m, c.owner, kind === 'edit');
    await count(item.kind ? 'media' : item.text ? 'texts' : 'unsupported');
    job.ids.push(update);
    if (
      !item.edit &&
      m.media_group_id &&
      /^[0-9]{1,30}$/.test(m.media_group_id) &&
      ['photo', 'video', 'audio', 'document'].includes(item.kind) &&
      item.file &&
      asMedia(item)
    )
      return await collect(job, item, m.media_group_id);
    await dispatch(job, [item], false);
  } catch {
    await count('failed');
  } finally {
    await timing(start).catch(() => {});
  }
}
