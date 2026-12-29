import { kv, tasks } from 'sdk';
export default async function ({ prefix }) {
  if (!['topic:', 'msg:', 'stat:'].includes(prefix) && !/^u:\d+:\d+:$/.test(prefix)) return;
  const { keys, cursor } = await kv.list({ prefix, limit: 40 });
  await Promise.all(keys.map((k) => kv.delete(k)));
  if (cursor != null || keys.length === 40) await tasks.enqueue('clean', { prefix }, { delay: 2 });
}
