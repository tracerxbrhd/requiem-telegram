import { api, kv } from 'sdk';
import { read, change, safeGroup, validConnection } from './state.js';

const button = (text, callback_data, style) => ({ text, callback_data, ...(style ? { style } : {}) });
const home = button('‹ Requiem', 'home');
const archive = button('‹ Архив', 'archive');
const modules = [
  {
    title: 'Архив',
    page: 'archive',
    status: (c) => (c.active ? 'Запись' : c.group && c.connection ? 'Пауза' : 'Настроить'),
  },
];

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
      'Архив · Статистика',
      '<table compact>' +
        rows
          .map(([k, v]) => '<tr><td>' + k + '</td><td align="right"><b>' + v + '</b></td></tr>')
          .join('') +
        '</table><footer>P95 и пик · последние 100 замеров</footer>',
      [[archive, button('Обновить', 'stats')]],
      rows.map((r) => r.join(' · ')).join('\n'),
    ];
  }
  if (action === 'unlink' && c.group)
    return [
      'Отвязать форум?',
      '<p>Запись остановится. Копии останутся.</p>',
      [[button('Отмена', 'settings'), button('Отвязать', 'detach:' + c.rev, 'danger')]],
    ];
  if (action === 'profile' || action === 'verify') {
    return [
      'Профиль',
      c.connection
        ? '<p>Подключён</p><footer>Ответы от твоего имени ' +
          (c.reply ? 'разрешены' : 'отключены') +
          '</footer>'
        : '<p>Telegram → Настройки → Автоматизация чатов</p>',
      [c.connection ? [home, button('Проверить', 'verify')] : [home]],
    ];
  }
  if (action === 'settings' || action === 'check') {
    const keyboard = [];
    if (c.group)
      keyboard.push([button('Проверить доступ', 'check')], [button('Отвязать форум', 'unlink')]);
    keyboard.push([archive]);
    return [
      'Архив · Форум',
      (c.group
        ? '<p>Форум <code>' + c.group + '</code></p>'
        : '<p>Создай закрытый форум на двоих. Дай боту управление темами и отправь /bind.</p>') +
        '<footer>Копии остаются в форуме. Буфер до 5 минут, связи до 30 дней.</footer>',
      keyboard,
    ];
  }
  if (
    action === 'archive' ||
    action === 'pause' ||
    action.startsWith('enable:') ||
    action.startsWith('detach:')
  ) {
    const keyboard = [];
    if (c.active) keyboard.push([button('Приостановить', 'pause')]);
    else if (ready) keyboard.push([button('Включить запись', 'enable:' + c.rev, 'success')]);
    else if (!c.connection) keyboard.push([button('Подключить профиль', 'profile')]);
    keyboard.push(
      [button(c.group ? 'Форум' : 'Настроить форум', 'settings'), button('Статистика', 'stats')],
      [home],
    );
    const status = c.active
      ? 'Идёт запись'
      : !c.connection
        ? 'Нужен профиль'
        : !c.group
          ? 'Выбери форум'
          : 'На паузе';
    return [
      'Архив',
      '<p>' +
        status +
        '</p>' +
        (!c.active && ready ? '<footer>Все выбранные чаты → ' + c.group + '</footer>' : ''),
      keyboard,
    ];
  }
  return [
    'Requiem',
    '<footer>' + (c.connection ? 'Профиль подключён' : 'Профиль не подключён') + '</footer>',
    [
      ...modules.map((m) => [button(m.title + '  ·  ' + m.status(c), m.page)]),
      [button(c.connection ? 'Профиль' : 'Подключить профиль', 'profile')],
    ],
  ];
}

export async function panel(c, action = 'home', messageId) {
  let note = '';
  try {
    if (action === 'verify')
      note = (await validConnection(c)) ? 'Связь подтверждена' : 'Переподключи профиль.';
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
