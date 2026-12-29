import { kv, tasks } from 'sdk';

export const read = (key) => kv.get(key, { consistent: true });
export const clock = () => Math.floor(Date.now() / 1000);
export const key = (id) => 'account:' + id;

export async function account(id, create = false) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  let c = await read(key(id));
  if (!c) {
    const legacy = await read('config');
    if (legacy?.owner !== id && !create) return null;
    const seed =
      legacy?.owner === id ? { ...legacy, legacy: true } : { owner: id, active: false, rev: 1 };
    await kv.add(key(id), { ...seed, ns: 'u:' + id + ':1:' });
    c = await read(key(id));
    if (c.group) await kv.set('forum:' + c.group, id);
  }
  return c;
}

export async function save(c, patch) {
  const next = { ...c, ...patch, rev: c.rev + 1 };
  if (JSON.stringify(next).length > 14500) throw new Error('LIMIT');
  if (!(await kv.compareAndSwap(key(c.owner), c, next)).ok) throw new Error('STALE');
  return next;
}
export async function bind(c, group) {
  const next = await save(c, { group, active: false });
  if (c.group && c.group !== group && (await read('forum:' + c.group)) === c.owner)
    await kv.delete('forum:' + c.group);
  await kv.set('forum:' + group, c.owner);
  return next;
}
export async function purge(c) {
  const next = {
    owner: c.owner,
    ns: 'u:' + c.owner + ':' + (c.rev + 1) + ':',
    rev: c.rev + 1,
    active: false,
  };
  if (!(await kv.compareAndSwap(key(c.owner), c, next)).ok) throw new Error('STALE');
  if (c.group && (await read('forum:' + c.group)) === c.owner) await kv.delete('forum:' + c.group);
  for (const group of c.groups || []) {
    const k = 'mod:' + group;
    const ref = await read(k);
    if (ref?.ns === c.ns) await kv.compareAndSwap(k, ref, null, { ttl: 1 });
  }
  if (c.legacy) {
    await kv.delete('times');
    await kv.delete('config');
    for (const prefix of ['topic:', 'msg:', 'stat:']) await tasks.enqueue('clean', { prefix });
  }
  await tasks.enqueue('clean', { prefix: c.ns });
  return next;
}
