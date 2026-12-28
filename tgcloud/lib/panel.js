import { api, kv } from 'sdk';
import { read, change, safeGroup, validConnection } from './state.js';

const button = (text, callback_data) => ({ text, callback_data });

async function diagnostics() {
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
  const stats = Object.fromEntries(keys.map((k, i) => [k, values[i] || 0]));
  const times = ((await read('times')) || []).sort((a, b) => a - b);
  return [
    'Получено событий · ' + stats.received + '   Копий · ' + stats.sent,
    'Тексты · ' + stats.texts + '   Вложения · ' + stats.media + '   Прочие · ' + stats.unsupported,
    'Правки · ' + stats.edits + '   Удалённые ID · ' + stats.deletions,
    'Ошибки · ' + stats.failed + '   Дубли · ' + stats.duplicates,
    'Лимиты · ' + stats.limited + '   Пропуски · ' + stats.skipped,
    'В очереди ≈ ' + stats.pending,
    'Обработчик, мс · среднее ' +
      Math.round(stats.ms / (stats.samples || 1)) +
      ' · p95 ' +
      (times[Math.ceil(times.length * 0.95) - 1] || 0) +
      ' · максимум ' +
      (times.at(-1) || 0),
    'p95 и максимум по последним 100 замерам, без ожидания в очереди.',
  ];
}

export async function panel(c, action = 'home', messageId) {
  let note = '';
  try {
    if (action === 'pause') c = await change(c, {});
    if (action === 'unlink') c = await change(c, { group: 0 });
    if (action === 'check' || action === 'enable:' + c.rev) {
      const connected = await validConnection(c);
      const safe = await safeGroup(c.group, c.owner);
      if (connected && safe) {
        note = 'Проверка пройдена.';
        if (action !== 'check') c = await change(c, { active: true });
      } else {
        if (c.active) c = await change(c, {});
        note = connected ? 'Проверь состав и права в форуме.' : 'Переподключи Chat Automation.';
      }
    }
  } catch {
    c = await read('config');
    note = 'Проверка или изменение не удались. Обнови панель.';
  }
  const lines = [
    c.active ? '🟢 Архивирование включено' : '⏸ Архивирование на паузе',
    c.connection
      ? 'Профиль подключён · ответы ' + (c.reply ? 'разрешены' : 'выключены')
      : 'Подключи бота в Настройки → Автоматизация чатов.',
    c.group
      ? 'Форум · ' + c.group
      : 'Создай закрытый форум на двоих с ботом. Дай право управлять темами и отправь там /bind.',
    'Копии всех доступных диалогов останутся в форуме. Для повторов и альбомов данные хранятся до 5 минут, связи сообщений — до 30 дней. Пауза не удаляет копии.',
  ];
  if (note) lines.push(note);
  if (action === 'stats') lines.push(...(await diagnostics()));
  const keyboard = [[button('Проверить', 'check'), button('Диагностика', 'stats')]];
  if (c.active) keyboard.unshift([button('⏸ Приостановить', 'pause')]);
  else if (c.group && c.connection)
    keyboard.unshift([button('Включить архивирование', 'enable:' + c.rev)]);
  if (c.group) keyboard.push([button('Отвязать форум', 'unlink')]);
  const params = { chat_id: c.owner, reply_markup: { inline_keyboard: keyboard } };
  const rich_message = { html: '<h2>REQUIEM</h2>' + lines.map((l) => '<p>' + l + '</p>').join('') };
  try {
    if (messageId) return await api.editMessageText({ ...params, message_id: messageId, rich_message });
    return await api.sendRichMessage({ ...params, rich_message });
  } catch (e) {
    if (e.code !== 400) throw e;
    if (e.description?.includes('not modified')) return;
    return api.sendMessage({ ...params, text: ['REQUIEM', ...lines].join('\n\n') });
  }
}
