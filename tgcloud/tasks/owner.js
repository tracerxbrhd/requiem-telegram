import { kv } from 'sdk';

// Invoked by the operator with tgcloud run. No Telegram update can claim ownership.
export default async function ({ id }) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid owner ID');
  if (!(await kv.add('config', { owner: id, rev: 1, active: false }))) {
    if ((await kv.get('config', { consistent: true }))?.owner !== id)
      throw new Error('Owner already configured');
  }
  return 'Owner configured';
}
