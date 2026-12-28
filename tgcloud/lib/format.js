const types = {
  photo: 'Photo',
  video: 'Video',
  animation: 'Animation',
  voice: 'Voice',
  video_note: 'VideoNote',
  audio: 'Audio',
  document: 'Document',
  sticker: 'Sticker',
};
const label = (u) =>
  [u.first_name, u.last_name]
    .filter(Boolean)
    .join(' ')
    .replace(/[\r\n]/g, ' ')
    .slice(0, 64) || String(u.id);

export function normalize(m, owner, edit) {
  const outgoing = m.from?.id === owner || !!m.sender_business_bot;
  const title = label(m.chat);
  const timestamp = m.edit_date || m.date;
  // The business chat identifies the other party even on outgoing messages.
  const authorId = outgoing ? owner : m.from?.id || m.chat.id;
  const sender = m.from?.id === authorId ? m.from : null;
  const peer = m.chat.id === authorId ? m.chat : null;
  const person = sender?.first_name ? sender : peer;
  const author = person?.first_name
    ? label(person)
    : sender?.username || (outgoing ? 'Мой профиль' : 'Собеседник');
  const username = sender?.username || peer?.username;
  const profile =
    username && /^[a-z0-9_]+$/i.test(username)
      ? 'https://t.me/' + username + '?profile'
      : 'tg://user?id=' + authorId;
  const tags = [edit && 'Изменено', m.forward_origin && 'Переслано', m.quote && 'Цитата'].filter(
    Boolean,
  );
  const prefix = [author, ...tags].join(' · ');
  const kind = Object.keys(types).find((k) => m[k]);
  const media = kind === 'photo' ? m.photo.at(-1) : m[kind];
  return {
    id: m.message_id,
    title,
    prefix,
    outgoing,
    author,
    authorId,
    profile,
    timestamp,
    tags,
    edit,
    reply: m.reply_to_message?.message_id || 0,
    text: m.text || m.caption || '',
    entities: m.entities || m.caption_entities || [],
    kind: kind || '',
    file: media?.file_id || '',
    spoiler: !!m.has_media_spoiler,
  };
}

function formatted(item) {
  if (!item.profile) return { text: item.prefix + '\n' + item.text, entities: [] };
  const heading = item.author;
  const entities = [{ type: 'text_link', url: item.profile, offset: 0, length: heading.length }];
  const lines = [heading];
  if (item.text) {
    const shift = heading.length + 2;
    entities.push(...item.entities.map((e) => ({ ...e, offset: e.offset + shift })));
    lines.push(item.text);
  }
  const footer = [stamp(item.timestamp), ...item.tags].join(' · ');
  const content = lines.join('\n\n') + '\n\n';
  entities.push({ type: 'italic', offset: content.length, length: footer.length });
  return { text: content + footer, entities };
}

export function asMedia(item) {
  const { text, entities } = formatted(item);
  const media = { type: item.kind, media: item.file };
  if (text.length <= 1024) Object.assign(media, { caption: text, caption_entities: entities });
  else if (item.text.length <= 1024)
    Object.assign(media, { caption: item.text, caption_entities: item.entities });
  else return null;
  if (item.spoiler) media.has_spoiler = true;
  return media;
}

export function request(item) {
  if (!item.file || !item.kind) {
    const body = formatted(item.text ? item : { ...item, text: 'Тип сообщения не поддерживается.' });
    const params = body.text.length > 4096 ? { text: item.text, entities: item.entities } : body;
    return ['sendMessage', { ...params, link_preview_options: { is_disabled: true } }];
  }
  const params = { [item.kind]: item.file };
  if (!['sticker', 'video_note'].includes(item.kind)) {
    const media = asMedia(item);
    if (media) {
      params.caption = media.caption;
      params.caption_entities = media.caption_entities;
      if (media.has_spoiler) params.has_spoiler = true;
    }
  }
  return ['send' + types[item.kind], params];
}

// Izhevsk fallback for clients that do not render Telegram's localized date entity.
export function stamp(seconds) {
  const iso = new Date((seconds + 4 * 3600) * 1000).toISOString();
  return (
    iso.slice(8, 10) +
    '.' +
    iso.slice(5, 7) +
    '.' +
    iso.slice(0, 4) +
    ' · ' +
    iso.slice(11, 16) +
    ' UTC+4'
  );
}
