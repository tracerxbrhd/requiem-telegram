import { api } from 'sdk';
import { panel } from '../lib/panel.js';
import { kv } from 'sdk';
import { options } from '../lib/features.js';
import { guard, read, topicKey, safeGroup } from '../lib/state.js';
import { account, bind } from '../lib/accounts.js';
import { receipt, shop, until } from '../lib/billing.js';
import { moderate } from '../lib/moderation.js';

export default async function (m, ctx) {
  if (!m.from || m.from.is_bot || m.sender_chat) return;
  const id = m.from.id;
  const privateChat = m.chat.type === 'private' && m.chat.id === id;
  const say = (text) => api.sendMessage({ chat_id: id, text, protect_content: true });
  if (privateChat && (m.successful_payment || m.refunded_payment)) {
    if (await receipt(id, m.successful_payment || m.refunded_payment, !!m.refunded_payment, m.date))
      await say(
        m.refunded_payment
          ? 'Возврат проведён. Доступ пересчитан.'
          : 'Plus активирован на 30 дней. /plus',
      );
    return;
  }
  if (!privateChat && m.chat.type === 'supergroup' && (await moderate(m))) return;
  if (!m.text?.startsWith('/')) return;
  const [cmd, target] = m.text.split(/\s/)[0].split('@');
  if (target && target.toLowerCase() !== (await api.getMe({})).username.toLowerCase()) return;
  if (privateChat && cmd === '/id') return say('Твой Telegram ID · ' + id);
  const c = await account(id, privateChat);
  if (!c) return;
  if (cmd === '/reply' && m.chat.id === c.group && m.message_thread_id) {
    if (!c.active || !c.reply || !Number.isSafeInteger(ctx?.update?.update_id))
      return say('Проверь запись и разрешение на ответы.');
    const peer = await read(c.ns + 'thread:' + c.group + ':' + m.message_thread_id);
    const text = m.text.replace(/^\S+\s*/, '').trim();
    if (
      !text ||
      !peer ||
      options(c, peer).enabled === false ||
      (await read(topicKey(c, peer))) !== m.message_thread_id ||
      !(await guard(c))
    )
      return say('Тема недоступна или текст пуст.');
    if (!(await kv.add(c.ns + 'relay:' + ctx.update.update_id, 1, { ttl: 172800 }))) return;
    try {
      await api.sendMessage({
        business_connection_id: c.connection,
        chat_id: peer,
        text,
        link_preview_options: { is_disabled: true },
      });
    } catch {
      return say('Не удалось подтвердить отправку. Проверь диалог.');
    }
    await kv.delete(c.ns + 'wait:' + peer);
    return;
  }
  if (cmd === '/bind' && m.chat.type === 'supergroup') {
    if (!(await safeGroup(m.chat.id, id)))
      return say('Нужен закрытый форум на двоих. Ты создатель, бот управляет темами.');
    return panel(await bind(c, m.chat.id), 'archive');
  }
  if (!privateChat) return;
  if (['/terms', '/support', '/paysupport', '/plus', '/privacy'].includes(cmd)) {
    const { price, support } = await shop();
    const help = support
      ? 'Поддержка · ' + support
      : 'Продажи закрыты. Контакт поддержки пока не настроен.';
    if (cmd === '/privacy')
      return say(
        'Запись только после включения. Копии остаются в твоём форуме. Буфер до 5 минут, названия чатов и связи до 30 дней. Настройки, автоответы, правила, темы и счётчики — до сброса. Напоминания — до отправки или суток после срока. Счета — до 30 дней. Платежи храним отдельно для возвратов. Пауза архива /pause. Для отзыва доступа отключи бота в Telegram. Сброс в приложении → Профиль.',
      );
    if (cmd === '/terms')
      return say(
        'Архивируй только с разрешения участников. Доставка без гарантии полноты. Plus на 30 дней без автопродления: 20 правил, 30 напоминаний, аналитика за 30 дней. После окончания действуют бесплатные лимиты. Если доступ не предоставлен, обратись за возвратом с чеком. ' +
          help,
      );
    if (cmd === '/plus') {
      const end = await until(id);
      return say(
        end > Date.now() / 1000
          ? 'Plus до ' + new Date(end * 1000).toISOString().slice(0, 10)
          : price
            ? 'Plus · ' + price + ' ⭐ за 30 дней. Открой приложение → Профиль.'
            : 'Бесплатный тариф. Продажи Plus закрыты.',
      );
    }
    return say(help + ' По вопросам оплаты приложи чек Telegram. Не отправляй переписки.');
  }
  const pages = {
    '/start': 'home',
    '/help': 'home',
    '/archive': 'archive',
    '/profile': 'profile',
    '/stats': 'stats',
    '/pause': 'pause',
    '/check': 'check',
  };
  if (pages[cmd]) return panel(c, pages[cmd], undefined, m.from);
}
