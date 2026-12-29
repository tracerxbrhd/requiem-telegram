import { moderate } from '../lib/moderation.js';
export default async function (m) {
  if (
    m.chat.type === 'supergroup' &&
    m.from &&
    !m.from.is_bot &&
    !m.sender_chat &&
    !m.text?.startsWith('/moderate')
  )
    await moderate(m);
}
