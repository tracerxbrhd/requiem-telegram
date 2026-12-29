import { api, kv } from 'sdk';
import { account, read } from '../lib/accounts.js';
export default async function ({ owner, ns, id, slot }) {
  const key = ns + 'reminder:' + slot;
  const c = await account(owner);
  if (c?.ns !== ns) return;
  const value = await read(key);
  if (!value || value.id !== id || value.sent) return;
  if (!(await kv.compareAndSwap(key, value, { ...value, sent: true }, { ttl: 86400 })).ok) return;
  try {
    await api.sendMessage({
      chat_id: owner,
      text: 'Напоминание\n' + value.text,
      protect_content: true,
      link_preview_options: { is_disabled: true },
    });
    await kv.delete(key);
  } catch {
    await kv.set(key, { ...value, failed: true }, { ttl: 86400 });
  }
}
