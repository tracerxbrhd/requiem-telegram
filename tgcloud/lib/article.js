import { stamp } from './format.js';

const paragraph = (text) => ({ type: 'paragraph', text });
const link = (text, url) => ({ type: 'url', text, url });
const bold = (text) => ({ type: 'bold', text });
const date = (unix_time) => ({
  type: 'date_time',
  unix_time,
  date_time_format: 'dt',
  text: stamp(unix_time),
});

// Telegram entity offsets are UTF-16 indices, as are JS string slices.
// Build nested RichText without ever interpreting user strings as article markup.
function body({ text, entities }) {
  const spans = entities.slice().sort((a, b) => a.offset - b.offset || b.length - a.length);
  const boundaries = [
    ...new Set([0, text.length, ...spans.flatMap((e) => [e.offset, e.offset + e.length])]),
  ].sort((a, b) => a - b);
  return boundaries.slice(1).map((end, i) => {
    const start = boundaries[i];
    const raw = text.slice(start, end);
    let value = raw;
    for (const e of spans.filter((e) => e.offset <= start && e.offset + e.length >= end).reverse()) {
      if (['italic', 'underline', 'bold', 'spoiler', 'strikethrough', 'code', 'pre'].includes(e.type))
        value = { type: e.type === 'pre' ? 'code' : e.type, text: value };
      if (e.type === 'text_mention' && e.user) value = link(value, 'tg://user?id=' + e.user.id);
      if (e.type === 'custom_emoji')
        value = { type: 'custom_emoji', custom_emoji_id: e.custom_emoji_id, alternative_text: raw };
      const url =
        e.type === 'text_link'
          ? e.url
          : e.type === 'url'
            ? text.slice(e.offset, e.offset + e.length)
            : '';
      if (/^https?:\/\//i.test(url)) value = link(value, url);
    }
    return value;
  });
}

export function article(item) {
  const blocks = [];
  if (item.kind && item.file) {
    const type = item.kind === 'voice' ? 'voice_note' : item.kind;
    const media = { type, media: item.file };
    if (item.spoiler) media.has_spoiler = true;
    blocks.push({ type, [type]: media });
  } else if (!item.text) blocks.push(paragraph('Тип сообщения не поддерживается.'));
  if (item.text) blocks.push(paragraph(body(item)));
  const signature = [link(item.author, item.profile), ' · ', date(item.timestamp)];
  for (const tag of item.tags) signature.push(' · ', tag);
  blocks.push({ type: 'footer', text: signature });
  return { blocks };
}

export function deletion(job, previous, thread, outgoing) {
  const ids = job.deleted;
  const title = ids.length === 1 ? 'Сообщение удалено' : 'Удалено сообщений · ' + ids.length;
  const line = [bold(title)];
  if (previous && String(job.group).startsWith('-100')) {
    const url = 'https://t.me/c/' + String(job.group).slice(4) + '/' + thread + '/' + previous;
    line.push(' · ', link(ids.length === 1 ? 'Копия' : 'Первая копия', url));
  }
  const footer = ['Замечено · ', date(job.observed || Math.floor(Date.now() / 1000))];
  if (ids.length === 1 && outgoing !== undefined)
    footer.push(' · ', outgoing ? 'Моё' : link('Входящее', 'tg://user?id=' + job.peer));
  const blocks = [paragraph(line), { type: 'footer', text: footer }];
  if (ids.length > 1)
    blocks.push({
      type: 'details',
      summary: 'ID сообщений',
      blocks: [paragraph(ids.slice(0, 80).join(', ') + (ids.length > 80 ? '…' : ''))],
    });
  return { blocks };
}
