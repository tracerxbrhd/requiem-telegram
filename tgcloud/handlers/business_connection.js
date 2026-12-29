import { account } from '../lib/accounts.js';
import { change } from '../lib/state.js';

export default async function (link, ctx) {
  for (let i = 0; i < 4; i++) {
    const c = await account(link.user.id, true);
    if (!c || link.user.id !== c.owner) return;
    if (!link.is_enabled && c.connection !== link.id) return;
    const update = ctx.update.update_id;
    if (update === c.connectionUpdate) return;
    try {
      await change(c, {
        connection: link.is_enabled ? link.id : '',
        connectionUpdate: update,
        reply: !!link.rights?.can_reply,
      });
      return;
    } catch (error) {
      if (i === 3) throw error;
    }
  }
}
