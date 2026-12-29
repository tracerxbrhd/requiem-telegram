import { account } from './accounts.js';
import { command } from './commands.js';
import { allows, track, options } from './features.js';
import { api, kv, tasks } from 'sdk';
import { read, count, timing, change } from './state.js';
import { normalize, asMedia } from './format.js';
import { publish } from './archive.js';

const now = () => Math.floor(Date.now() / 1000);
const duration = 300;
const ttl = (job) => ({ ttl: Math.max(1, job.until - now()) });
const itemKey = (job, id) => job.ns + 'payload:' + id;

async function enqueue(job, delay) {
  if (job.attempt >= 4 || now() + delay >= job.until) {
    await count(job, 'failed');
    return false;
  }
  await tasks.enqueue('deliver', { ...job, attempt: job.attempt + 1 }, { delay });
  await count(job, 'pending').catch(() => {});
  return true;
}

async function clear(job) {
  for (const id of job.ids) await kv.delete(itemKey(job, id));
}

// Each album item gets its own capped value. Only update IDs travel in tasks.
async function collect(job, item, album) {
  const key = job.ns + ['album', job.rev, job.peer, album].join(':');
  await kv.set(itemKey(job, job.ids[0]), item, ttl(job));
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
  const c = await account(job.owner);
  let delay;
  if (
    !c?.active ||
    c.ns !== job.ns ||
    c.rev !== job.rev ||
    c.group !== job.group ||
    now() >= job.until
  ) {
    await count(job, 'skipped');
  } else {
    try {
      delay = await publish(c, job, items);
    } catch (e) {
      if (e.code === 403) await change(c, {});
      if (e.code !== 429) throw e;
      await count(job, 'limited');
      delay = Math.max(1, Math.ceil(e.parameters?.retry_after || 5));
    }
  }
  if (delay) {
    if (!stored && items.length) await kv.set(itemKey(job, job.ids[0]), items[0], ttl(job));
    if (await enqueue(job, delay)) return;
  }
  if (stored || delay) await clear(job);
}

export async function deliver(job) {
  if (!job.owner || !job.ns) return;
  await count(job, 'pending', -1).catch(() => {});
  try {
    if (job.album) {
      job.ids = await seal(job.album);
      delete job.album;
      if (!job.ids.length) return count(job, 'skipped');
    }
    const items = [];
    for (const id of job.ids) {
      const item = await read(itemKey(job, id));
      if (!item) {
        await clear(job);
        return count(job, 'failed');
      }
      items.push(item);
    }
    items.sort((a, b) => a.id - b.id);
    await dispatch(job, items, true);
  } catch {
    await count(job, 'failed');
    await clear(job);
  }
}

export async function receive(m, ctx, kind) {
  if (!m.business_connection_id || m.chat?.type !== 'private') return;
  const link = await api.getBusinessConnection({ business_connection_id: m.business_connection_id });
  if (!link.is_enabled || link.id !== m.business_connection_id) return;
  const c = await account(link.user.id);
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
  await count(c, 'received');
  if (!(await kv.add(c.ns + 'seen:' + update, 1, { ttl: 172800 }))) return count(c, 'duplicates');
  try {
    const job = {
      ns: c.ns,
      owner: c.owner,
      rev: c.rev,
      group: c.group,
      peer: m.chat.id,
      ids: [],
      attempt: 0,
      until: now() + duration,
    };
    if (kind === 'new' && m.from?.id === c.owner && c.rules?.some((r) => r.action === 'wait'))
      await kv.delete(c.ns + 'wait:' + m.chat.id);
    if (!allows(c, m, kind)) return await count(c, 'skipped');
    if (kind === 'delete') {
      if (!m.message_ids?.length) return count(c, 'skipped');
      job.deleted = m.message_ids;
      job.observed = now();
      await count(c, 'deletions', job.deleted.length);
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
      return await count(c, 'skipped');
    if (kind === 'new' && c.defaults?.commands && (await command(c, m))) return;
    if (
      kind === 'edit' &&
      options(c, job.peer).cap &&
      (await kv.incr(c.ns + 'edits:' + job.peer + ':' + m.message_id, 1, { ttl: 2592000 })) > 3
    )
      return await count(c, 'skipped');
    await track(c, m, kind).catch(() => count(c, 'ruleErrors').catch(() => {}));
    if (kind === 'edit') await count(c, 'edits');
    const item = normalize(m, c.owner, kind === 'edit');
    await count(c, item.kind ? 'media' : item.text ? 'texts' : 'unsupported');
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
    await count(c, 'failed');
  } finally {
    await timing(c, start).catch(() => {});
  }
}
