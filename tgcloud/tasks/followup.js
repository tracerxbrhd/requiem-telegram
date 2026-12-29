import { api } from 'sdk';
import { account, read } from '../lib/accounts.js';
import { validConnection } from '../lib/state.js';
export default async function ({ owner, ns, rev, peer, id }) {
  const c = await account(owner);
  if (
    !c?.active ||
    c.ns !== ns ||
    c.rev !== rev ||
    (await read(ns + 'wait:' + peer)) !== id ||
    !(await validConnection(c))
  )
    return;
  const info = await read(ns + 'peer:' + peer);
  if (info)
    await api.sendMessage({ chat_id: owner, text: 'Ждёт ответа · ' + info.name, protect_content: true });
}
