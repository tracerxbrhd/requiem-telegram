import { api, kv, tasks, EndpointError } from 'sdk';
import { account, clock, purge, read, save } from '../lib/accounts.js';
import { flags } from '../lib/features.js';
import { invoice, shop, until } from '../lib/billing.js';
import { safeGroup, validConnection, topicKey } from '../lib/state.js';

function check(value, message = 'Проверь поля формы') {
  if (!value) throw new EndpointError(message);
}
function field(s, n, min = 0) {
  check(typeof s === 'string' && s.trim().length >= min && s.length <= n);
  return s.trim();
}
const integer = Number.isSafeInteger;
async function peers(c, cursor = null) {
  const page = await kv.entries({ prefix: c.ns + 'peer:', limit: 80, cursor });
  const list = page.entries.filter(([key, v]) => key === c.ns + 'peer:' + v?.id).map(([, p]) => p);
  const topics = c.group && list.length ? await kv.getMany(list.map((p) => topicKey(c, p.id))) : [];
  return { peers: list.map((p, i) => ({ ...p, thread: topics[i] || 0 })), cursor: page.cursor };
}
async function reminders(c) {
  const { entries } = await kv.entries({ prefix: c.ns + 'reminder:', limit: 40 });
  return entries
    .map(([, v]) => v)
    .filter((v) => !v.sent)
    .sort((a, b) => a.at - b.at);
}
async function snapshot(c, end) {
  const groups = c.groups || [];
  const days = Array.from(
    { length: end > clock() ? 30 : 7 },
    (_, i, a) => Math.floor(clock() / 86400) + i,
  );
  const keys = days.flatMap((day) =>
    ['in', 'out'].map((k) => c.ns + 'day:' + (day - days.length + 1) + ':' + k),
  );
  const stats = ['sent', 'failed', 'edits', 'deletions', 'ruleErrors'];
  const [page, notes, store, values] = await Promise.all([
    peers(c),
    reminders(c),
    shop(),
    kv.getMany([
      ...keys,
      ...stats.map((s) => c.ns + 'stat:' + s),
      ...groups.map((g) => c.ns + 'violations:' + g),
    ]),
  ]);
  return {
    ...page,
    rev: c.rev,
    active: !!c.active,
    connected: !!c.connection,
    group: c.group || 0,
    reply: !!c.reply,
    away: c.away || {},
    defaults: c.defaults || {},
    overrides: c.overrides || {},
    rules: c.rules || [],
    reminders: notes,
    groups: groups.map((id, i) => ({
      id,
      ...c.moderation?.[id],
      hits: values[keys.length + stats.length + i] || 0,
    })),
    stats: Object.fromEntries(stats.map((k, i) => [k, values[keys.length + i] || 0])),
    days: days.map((_, i) => [values[i * 2] || 0, values[i * 2 + 1] || 0]),
    end,
    plus: end > clock(),
    price: store.price,
    support: store.support,
  };
}
async function schedule(c, x, plus) {
  const delay = x.delay;
  check(integer(delay) && delay >= 60 && delay <= 86400);
  const text = field(x.text, 240, 1);
  const id = await kv.incr(c.ns + 'seq', 1);
  const limit = plus ? 30 : 3;
  for (let slot = 1; slot <= limit; slot++) {
    const key = c.ns + 'reminder:' + slot;
    if (!(await kv.add(key, { id, slot, text, at: clock() + delay }, { ttl: delay + 86400 }))) continue;
    try {
      await tasks.enqueue('remind', { owner: c.owner, ns: c.ns, id, slot }, { delay });
    } catch (e) {
      await kv.delete(key);
      throw e;
    }
    return;
  }
  throw new EndpointError('Достигнут лимит напоминаний');
}
async function control(x, ctx) {
  const id = ctx?.initData?.user?.id;
  check(integer(id) && id > 0, 'Открой Requiem в Telegram');
  const c = await account(id, true);
  const end = await until(id),
    plus = end > clock();
  if (x.action === 'load') return snapshot(c, end);
  check(x.rev === c.rev, 'Настройки изменились. Обнови экран');
  if (x.action === 'page') {
    check(typeof x.cursor === 'string' && x.cursor.length <= 1024);
    return peers(c, x.cursor);
  }
  if (x.action === 'buy') return { url: await invoice(id, x.price, x.accepted) };
  const peer = x.peer ?? 0;
  if (peer !== 0)
    check(integer(peer) && peer > 0 && (c.overrides?.[peer] || (await read(c.ns + 'peer:' + peer))));
  let next = c;
  switch (x.action) {
    case 'record':
      check(typeof x.on === 'boolean');
      if (x.on)
        check(
          (await validConnection(c)) && (await safeGroup(c.group, id)),
          'Проверь профиль и права в форуме',
        );
      next = await save(c, { active: x.on });
      break;
    case 'unlink':
      next = await save(c, { group: 0, active: false });
      if (c.group && (await read('forum:' + c.group)) === id) await kv.delete('forum:' + c.group);
      break;
    case 'filter': {
      const overrides = { ...c.overrides };
      if (x.reset === true && peer) delete overrides[peer];
      else {
        check(flags.includes(x.flag) && typeof x.on === 'boolean');
        if (!peer) {
          next = await save(c, { defaults: { ...c.defaults, [x.flag]: x.on } });
          break;
        }
        overrides[peer] = { ...overrides[peer], [x.flag]: x.on };
      }
      next = await save(c, { overrides });
      break;
    }
    case 'away': {
      check(c.reply && peer > 0, 'Нужно разрешение на ответы');
      next = await save(c, { away: { ...c.away, [peer]: field(x.text, 300, 1) } });
      break;
    }
    case 'back': {
      const away = { ...c.away };
      check(integer(x.id) && away[x.id]);
      delete away[x.id];
      next = await save(c, { away });
      break;
    }
    case 'rule': {
      const rules = c.rules || [];
      check(rules.length < (plus ? 20 : 2), 'Достигнут лимит правил');
      check(
        ['notify', 'wait', 'reply'].includes(x.mode) &&
          ['', 'text', 'photo', 'video', 'voice', 'files', 'other'].includes(x.kind),
      );
      const reply = x.mode === 'reply';
      check(!reply || (c.reply && x.confirm === true), 'Разреши ответы в Telegram и подтверди отправку');
      check(['part', 'word', 'start', 'phrase'].includes(x.search));
      if (x.match && ['word', 'start'].includes(x.search))
        check(/^[\p{L}\p{N}_]+$/u.test(x.match), 'Введи одно слово');
      const rule = {
        search: x.search,
        quote: x.quote === true,
        id: c.rev,
        on: true,
        name: field(x.name, 40, 1),
        peer,
        kind: x.kind,
        match: field(x.match, 80, reply ? 1 : 0),
        action: x.mode,
        answer: reply ? field(x.answer, 300, 1) : '',
      };
      next = await save(c, { rules: [...rules, rule] });
      break;
    }
    case 'toggle':
    case 'remove': {
      const rules = c.rules || [];
      check(rules.some((r) => r.id === x.id));
      next = await save(c, {
        rules:
          x.action === 'remove'
            ? rules.filter((r) => r.id !== x.id)
            : rules.map((r) => (r.id === x.id ? { ...r, on: !r.on } : r)),
      });
      break;
    }
    case 'moderate': {
      const g = x.group;
      check(
        c.groups?.includes(g) &&
          (await read('mod:' + g))?.ns === c.ns &&
          (await api.getChatMember({ chat_id: g, user_id: id })).status === 'creator',
      );
      const words = field(x.words, 400)
        .toLowerCase()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      check(
        ['part', 'word', 'start', 'phrase'].includes(x.search) &&
          words.length <= 30 &&
          [x.on, x.links, x.remove].every((v) => typeof v === 'boolean'),
      );
      if (x.remove && x.on)
        check(
          (await api.getChatMember({ chat_id: g, user_id: (await api.getMe({})).id }))
            .can_delete_messages,
          'Боту нужно право удаления сообщений',
        );
      next = await save(c, {
        moderation: {
          ...c.moderation,
          [g]: { search: x.search, on: x.on, links: x.links, remove: x.remove, words },
        },
      });
      break;
    }
    case 'remind':
      await schedule(c, x, plus);
      break;
    case 'cancel': {
      check(integer(x.slot) && x.slot >= 1 && x.slot <= 30);
      const k = c.ns + 'reminder:' + x.slot;
      const note = await read(k);
      check(
        note &&
          !note.sent &&
          note.id === x.id &&
          (await kv.compareAndSwap(k, note, { sent: true }, { ttl: 1 })).ok,
        'Уже обработано',
      );
      await kv.delete(k);
      break;
    }
    case 'purge':
      check(x.confirm === true);
      next = await purge(c);
      break;
    default:
      check(false);
  }
  return snapshot(next, end);
}
export default async function (input, ctx) {
  try {
    return await control(input, ctx);
  } catch (e) {
    if (e instanceof EndpointError) throw e;
    throw new EndpointError(
      { LIMIT: 'Настройки заполнены', STALE: 'Обнови экран', ORDER: 'Счёт недоступен. Обнови тариф' }[
        e.message
      ] || 'Не удалось выполнить запрос. Обнови экран',
    );
  }
}
