import { help } from './commands.js';
import { shop } from './billing.js';
import { key } from './accounts.js';
import { api, kv } from 'sdk';
import { read, change, safeGroup, validConnection } from './state.js';

const button = (text, callback_data, style) => ({ text, callback_data, ...(style ? { style } : {}) });
const home = button('‹ Requiem', 'home');
const archive = button('‹ Архив', 'archive');
const modules = [
  {
    title: 'Архив',
    page: 'archive',
    summary: archiveSummary,
    status: (c) => (c.active ? 'Идёт запись' : c.group && c.connection ? 'Пауза' : 'Настроить'),
  },
];

async function metrics(c) {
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
  const values = await kv.getMany(keys.map((k) => c.ns + 'stat:' + k));
  const s = Object.fromEntries(keys.map((k, i) => [k, values[i] || 0]));
  const times = ((await read(c.ns + 'times')) || []).sort((a, b) => a - b);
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

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function archiveSummary(c, detail = false) {
  const labels = detail ? ['Текст', 'Медиа', 'В очереди'] : ['Записи', 'Правки', 'Удаления'];
  const values = await kv.getMany(
    (detail
      ? ['stat:texts', 'stat:media', 'stat:pending']
      : ['stat:sent', 'stat:edits', 'stat:deletions']
    ).map((k) => c.ns + k),
  );
  const plain = labels.map((l, i) => l + ' · ' + (values[i] || 0)).join('  ');
  const row = (items) =>
    '<tr>' + items.map((x) => '<td align="center">' + x + '</td>').join('') + '</tr>';
  const html =
    '<table compact>' + row(labels) + row(values.map((n) => '<b>' + (n || 0) + '</b>')) + '</table>';
  return { html, plain };
}

async function dashboard(c, user) {
  const name =
    [user?.first_name, user?.last_name]
      .filter(Boolean)
      .join(' ')
      .replace(/[\r\n]+/g, ' ')
      .slice(0, 48) || 'Профиль';
  const state = c.connection ? 'Подключён' : 'Нет подключения';
  const identity = '<a href="tg://user?id=' + c.owner + '">' + escape(name) + '</a>';
  const html = ['<p><b>' + identity + '</b>  ·  ' + state + '</p>', '<hr/>'];
  const plain = [name + ' · ' + state];
  for (const m of modules) {
    const status = m.status(c);
    html.push('<h4>' + m.title + '  ·  <mark>' + status + '</mark></h4>');
    plain.push(m.title + ' · ' + status);
    const summary = await m.summary(c).catch(() => null);
    if (summary) {
      html.push(summary.html);
      plain.push(summary.plain);
    }
  }
  const keyboard = [
    modules.map((m) => button(m.title + '  ›', m.page, 'primary')),
    [button(c.connection ? 'Профиль' : 'Подключить профиль', 'profile'), button('Обновить', 'home')],
  ];
  keyboard.push([button('Команды', 'commands'), button('Правила · ' + (c.rules?.length || 0), 'rules')]);
  const { app } = await shop();
  if (app) keyboard.unshift([{ text: 'Открыть Requiem', web_app: { url: app }, style: 'primary' }]);
  return ['Requiem', html.join(''), keyboard, plain.join('\n')];
}

async function screen(c, action, user) {
  if (action === 'commands' || action === 'rules') {
    const commands = action === 'commands';
    const text = commands
      ? 'В записываемом диалоге · команды видны собеседнику\n' + help
      : 'Включено правил · ' +
        (c.rules || []).filter((r) => r.on).length +
        '\nАвтоответов в чатах · ' +
        Object.keys(c.away || {}).length;
    const { app } = await shop();
    const rows = app ? [[{ text: 'Настроить', web_app: { url: app + '#rules' } }], [home]] : [[home]];
    return [
      commands ? 'Команды' : 'Правила',
      text
        .split('\n')
        .map((l) => '<p>' + escape(l) + '</p>')
        .join(''),
      rows,
      text,
    ];
  }
  const ready = c.connection && c.group;
  if (action === 'stats') {
    const rows = await metrics(c);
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
    const summary = await archiveSummary(c, true).catch(() => null);
    const hint = !c.active && ready ? 'Все выбранные чаты → ' + c.group : '';
    return [
      'Архив',
      '<p><mark>' +
        status +
        '</mark></p>' +
        (summary ? '<hr/>' + summary.html : '') +
        (hint ? '<footer>' + hint + '</footer>' : ''),
      keyboard,
      [status, summary?.plain, hint].filter(Boolean).join('\n'),
    ];
  }
  return dashboard(c, user);
}

export async function panel(c, action = 'home', messageId, user) {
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
    c = await read(key(c.owner));
    note = 'Не удалось выполнить действие. Повтори попытку.';
  }
  const [title, body, keyboard, plain] = await screen(c, action, user);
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
