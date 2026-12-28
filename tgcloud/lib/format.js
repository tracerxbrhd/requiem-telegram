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
const colors = ['🔵', '🟢', '🟠', '🟡', '🔴', '⚪'];
const label = (u) =>
  [u.first_name, u.last_name]
    .filter(Boolean)
    .join(' ')
    .replace(/[\r\n]/g, ' ')
    .slice(0, 64) || String(u.id);

export function normalize(m, owner, edit) {
  const color = colors[m.chat.id % colors.length];
  const outgoing = m.from?.id === owner || !!m.sender_business_bot;
  const title = color + ' ' + label(m.chat);
  const time = new Date((m.edit_date || m.date) * 1000).toISOString().slice(11, 19);
  const author = outgoing ? '🟣 Я' : title;
  const prefix =
    (edit ? '✏️ Правка · ' : '') +
    author +
    ' · ' +
    time +
    ' UTC' +
    (m.forward_origin ? ' · переслано' : '') +
    (m.quote ? ' · цитата' : '');
  const kind = Object.keys(types).find((k) => m[k]);
  const media = kind === 'photo' ? m.photo.at(-1) : m[kind];
  return {
    id: m.message_id,
    title,
    prefix,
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
  const heading = item.prefix + '\n';
  const entities = item.entities.map((e) => ({ ...e, offset: e.offset + heading.length }));
  return {
    text: heading + item.text,
    entities: [{ type: 'bold', offset: 0, length: heading.length - 1 }, ...entities],
  };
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
    const body = formatted(item);
    const params = !item.text
      ? { text: item.prefix + '\nТип сообщения не поддерживается.' }
      : body.text.length > 4096
        ? { text: item.text, entities: item.entities }
        : body;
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
