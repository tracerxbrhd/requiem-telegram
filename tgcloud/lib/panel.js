import { api, kv } from 'sdk';
import { read, change, safeGroup, validConnection } from './state.js';

const button = (text, callback_data, style) => ({ text, callback_data, ...(style ? { style } : {}) });
const back = button('‹ Назад', 'home');

async function metrics() {
  const keys = [
    'received',
    'sent',
    'edits',
    'deletions',
    'failed',
    'duplicates',
    'limited',
    'skipped',
    'samples',
    'ms',
    'pending',
    'texts',
    'media',
    'unsupported',
  ];
  const values = await kv.getMany(keys.map((k) => 'stat:' + k));
  const s = Object.fromEntries(keys.map((k, i) => [k, values[i] || 0]));
  const times = ((await read('times')) || []).sort((a, b) => a - b);
  return [
    ['Получено событий', s.received],
    ['Записей', s.sent],
    ['Текст', s.texts],
    ['Медиа', s.media],
    ['Другие', s.unsupported],
    ['Правки', s.edits],
    ['Удаления', s.deletions],
    ['В очереди', s.pending],
    ['Ошибки', s.failed],
    ['Пропуски', s.skipped],
    ['Дубли', s.duplicates],
    ['Лимиты', s.limited],
    ['Среднее', Math.round(s.ms / (s.samples || 1)) + ' мс'],
    ['P95', (times[Math.ceil(times.length * 0.95) - 1] || 0) + ' мс'],
    ['Пик', (times.at(-1) || 0) + ' мс'],
  ];
}

async function screen(c, action) {
  const ready = c.connection && c.group;
  if (action === 'stats') {
    const rows = await metrics();
    return [
      'Статистика',
      '<table compact>' +
        rows
          .map(([k, v]) => '<tr><td>' + k + '</td><td align="right"><b>' + v + '</b></td></tr>')
          .join('') +
        '</table><footer>P95 и пик · последние 100 замеров</footer>',
      [[back, button('Обновить', 'stats')]],
      rows.map((r) => r.join(' · ')).join('\n'),
    ];
  }
  if (action === 'unlink' && c.group)
    return [
      'Отвязать форум?',
      '<p>Запись остановится. Копии останутся.</p>',
      [[back, button('Отвязать', 'detach:' + c.rev, 'danger')]],
    ];
  if (action === 'settings' || action === 'check') {
    const keyboard = [[button('Проверить доступ', 'check')]];
    if (c.group) keyboard.push([button('Отвязать форум', 'unlink')]);
    keyboard.push([back]);
    return [
      'Архив',
      '<p>Профиль · ' +
        (c.connection ? 'подключён' : 'отключён') +
        '</p><p>Форум · ' +
        (c.group || 'не выбран') +
        '</p>' +
        '<details><summary>Хранение</summary><p>Копии остаются в форуме. Буфер до 5 минут, связи до 30 дней.</p></details>',
      keyboard,
    ];
  }
  const keyboard = [];
  if (c.active) keyboard.push([button('Приостановить', 'pause')]);
  else if (ready) keyboard.push([button('Включить запись', 'enable:' + c.rev, 'success')]);
  keyboard.push([button('Архив', 'settings'), button('Статистика', 'stats')]);
  const status = c.active ? 'Идёт запись' : ready ? 'На паузе' : 'Настройка';
  const hint = !c.connection
    ? 'Подключи профиль в «Автоматизации чатов».'
    : !c.group
      ? 'В закрытом форуме на двоих дай боту управление темами и отправь /bind.'
      : !c.active
        ? 'Все выбранные чаты → форум ' + c.group
        : '';
  return [
    'Requiem',
    '<p><b>' + status + '</b></p>' + (hint ? '<footer>' + hint + '</footer>' : ''),
    keyboard,
  ];
}

export async function panel(c, action = 'home', messageId) {
  let note = '';
  try {
    if (action === 'pause') c = await change(c, {});
    if (action === 'detach:' + c.rev) c = await change(c, { group: 0 });
    if (action === 'check' || action === 'enable:' + c.rev) {
      const connected = await validConnection(c);
      if (connected && (await safeGroup(c.group, c.owner))) {
        if (action === 'check') note = 'Доступ подтверждён';
        else c = await change(c, { active: true });
      } else {
        if (c.active) c = await change(c, {});
        note = connected ? 'Проверь состав и права в форуме.' : 'Переподключи профиль.';
      }
    }
  } catch {
    c = await read('config');
    note = 'Не удалось выполнить действие. Повтори попытку.';
  }
  const [title, body, keyboard, plain] = await screen(c, action);
  const params = { chat_id: c.owner, reply_markup: { inline_keyboard: keyboard } };
  const rich_message = {
    html: '<h2>' + title + '</h2>' + body + (note ? '<footer>' + note + '</footer>' : ''),
  };
  const send = (payload) =>
    messageId
      ? api.editMessageText({ ...params, message_id: messageId, ...payload })
      : payload.rich_message
        ? api.sendRichMessage({ ...params, ...payload })
        : api.sendMessage({ ...params, ...payload });
  try {
    return await send({ rich_message });
  } catch (e) {
    if (e.code !== 400) throw e;
    if (e.description?.includes('not modified')) return;
    const text = [title, plain || body.replace(/<\/(p|summary)>/g, '\n').replace(/<[^>]+>/g, ''), note]
      .filter(Boolean)
      .join('\n');
    try {
      return await send({ text });
    } catch (err) {
      if (err.code !== 400 || !messageId) throw err;
      if (!err.description?.includes('not modified')) return api.sendMessage({ ...params, text });
    }
  }
}
