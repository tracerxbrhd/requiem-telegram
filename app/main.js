'use strict';
const tg = window.Telegram?.WebApp;
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const paths = {
  home: 'M3 11 12 3l9 8v9h-6v-6H9v6H3Z',
  dialogs: 'M4 4h16v13H9l-5 4ZM8 9h8m-8 4h4',
  rules: 'M14 2 4 14h7l-1 8 10-13h-7Z',
  profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  notes: 'M5 16v-6a7 7 0 0 1 14 0v6l2 2H3ZM10 21h4',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8 12l3 3 5-6',
  plus: 'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z',
  next: 'm9 6 6 6-6 6',
  back: 'm15 6-6 6 6 6',
  refresh: 'M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3M4 13a8 8 0 0 0 15 3',
  stats: 'M5 20V10m7 10V4m7 16v-7',
  commands: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 4l-4 16',
};
const icon = (k) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[k]}"/></svg>`;
const art = `<svg class="art" viewBox="0 0 180 160" aria-hidden="true"><circle cx="90" cy="80" r="52" opacity=".27"/><circle cx="90" cy="80" r="65" opacity=".18"/>${Array.from({ length: 22 }, (_, i) => `<ellipse cx="90" cy="80" rx="${21 + i * 0.75}" ry="71" transform="rotate(${i * 6 - 65} 90 80)" opacity="${0.17 + i * 0.022}"/>`).join('')}<path fill="white" d="M90 45 Q92 78 114 80 Q92 82 90 115 Q88 82 66 80 Q88 78 90 45Z"/><circle fill="white" cx="142" cy="80" r="2"/><circle fill="white" cx="44" cy="34" r="2"/></svg>`;
const tabs = { home: 'Обзор', dialogs: 'Диалоги', rules: 'Правила', profile: 'Профиль' };
const flags = {
  enabled: 'Обрабатывать чат',
  incoming: 'Входящие',
  outgoing: 'Исходящие',
  text: 'Текст',
  photo: 'Фото',
  video: 'Видео и GIF',
  voice: 'Голосовые и аудио',
  files: 'Документы',
  other: 'Другие вложения',
  edit: 'Правки',
  delete: 'Удаления',
  cap: 'До трёх правок на сообщение',
  alerts: 'Предупреждения',
  bots: 'Включая ботов',
  commands: 'Команды в переписке',
};
const modes = {
  notify: 'Уведомить меня',
  wait: 'Напомнить через час без ответа',
  reply: 'Ответить за меня',
};
let state,
  route = location.hash === '#rules' ? 'rules' : 'home',
  busy = false,
  timer,
  trail = [];
function toast(text) {
  const el = $('output');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 3400);
}
const btn = (a, t, cls = 'primary') =>
  `<button type="button" class="${cls}" data-a="${a}">${t}</button>`;
const section = (...rows) => `<section>${rows.join('')}</section>`;
const row = (a, k, title, hint = '', end = icon('next')) =>
  btn(
    a,
    `${k ? '<span class="icon">' + icon(k) + '</span>' : ''}<span>${esc(title)}${hint ? '<small>' + esc(hint) + '</small>' : ''}</span>${end}`,
    'row',
  );
const toggle = (on) =>
  `<i class="switch ${on ? 'yes' : ''}" aria-label="${on ? 'Включено' : 'Выключено'}"></i>`;
const check = (k, t, on = false, req = false) =>
  `<label><input type="checkbox" name="${k}" ${on ? 'checked' : ''} ${req ? 'required' : ''}>${t}</label>`;
const input = (k, t, n, required = false) =>
  `<label for="${k}">${t}</label><input name="${k}" id="${k}" maxlength="${n}" ${required ? 'required' : ''}>`;
const select = (k, t, items, selected) =>
  `<label for="${k}">${t}</label><select name="${k}" id="${k}">${Object.entries(items)
    .map(([v, s]) => `<option value="${esc(v)}" ${selected === v ? 'selected' : ''}>${esc(s)}</option>`)
    .join('')}</select>`;
const form = (a, html, t = 'Сохранить') =>
  `<form data-action="${a}">${html}<button class="primary">${t}</button></form>`;
const date = (t) =>
  new Date(t * 1000).toLocaleString('ru', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const heading = (t) =>
  `<header>${trail.length ? btn('back', icon('back'), 'back') : ''}<h1>${esc(t)}</h1>${btn('load', icon('refresh'), 'back')}</header>`;
const peers = () => {
  const all = new Map(state.peers.map((p) => [p.id, p]));
  for (const id of Object.keys(state.overrides))
    if (!all.has(+id)) all.set(+id, { name: 'ID ' + id, id: +id, at: 0 });
  return [...all.values()].sort((a, b) => b.at - a.at);
};
const settings = (id) => ({ ...state.defaults, ...state.overrides[id] });
const enabled = (id, k) => settings(id)[k] ?? !['cap', 'alerts', 'bots', 'commands'].includes(k);
const switches = (id, keys) =>
  section(...keys.map((k) => row('flag:' + id + ':' + k, '', flags[k], '', toggle(enabled(id, k)))));
function chart() {
  const days = state.days,
    sum = (i) => days.reduce((a, d) => a + d[i], 0),
    max = Math.max(1, ...days.map(([a, b]) => a + b));
  return `<div class="chart"><div class="head"><div><small>Сообщения · ${days.length} дней</small><div class="number">${sum(0) + sum(1)}</div></div>${btn('stats', 'Подробнее ' + icon('next'), 'pill')}</div><div class="bars">${days.map(([a, b]) => `<div class="bar"><i style="height:${(100 * a) / max}%"></i><i style="height:${(100 * b) / max}%"></i></div>`).join('')}</div><div class="legend"><span>Входящие · ${sum(0)}</span><span>Исходящие · ${sum(1)}</span></div></div>`;
}
function page() {
  const s = state,
    [key, num] = route.split(':'),
    id = Number(num) || 0;
  const ready = s.connected && s.group;
  const status = s.active ? 'Идёт запись' : ready ? 'На паузе' : 'Не настроен';
  const cap = s.plus ? 20 : 2;
  const more = s.cursor ? btn('more', 'Показать ещё', 'secondary') : '';
  switch (key) {
    case 'home':
      return (
        `<header><h1>Requiem</h1>${btn('plus', icon('plus') + ' Plus', 'pill')}</header><div class="hero">${art}<div class="live ${s.active ? 'on' : ''}">Архив</div><strong>${status}</strong>${btn('archive', ready ? 'Управление' : 'Подключить', 'pill')}</div>` +
        section(
          row(
            'notes',
            'notes',
            'Напоминания',
            s.reminders.length ? date(s.reminders[0].at) : 'Создать напоминание',
          ),
          row(
            'rules',
            'rules',
            'Автоматизация',
            s.rules.filter((r, i) => r.on && i < cap).length + ' активных правил',
          ),
          row(
            'shield',
            'shield',
            'Защита',
            s.defaults.alerts ? 'Оповещения включены' : 'Оповещения и группы',
          ),
        ) +
        chart()
      );
    case 'stats':
      return (
        heading('Активность') +
        '<h2>За всё время</h2>' +
        section(
          ...['Записей', 'Ошибок доставки', 'Правок', 'Удалений', 'Ошибок правил'].map(
            (t, i) =>
              `<div class="row"><span>${t}</span><b>${s.stats[['sent', 'failed', 'edits', 'deletions', 'ruleErrors'][i]]}</b></div>`,
          ),
        ) +
        '<h2>Входящие / исходящие · UTC</h2>' +
        section(
          ...s.days
            .slice()
            .reverse()
            .map(
              ([a, b], i) =>
                `<div class="row"><span>${new Date(Date.now() - 86400000 * i).toLocaleDateString('ru', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>${a} / ${b}</div>`,
            ),
        )
      );
    case 'archive':
      return (
        heading('Архив') +
        section(
          row('profile', 'profile', 'Профиль', s.connected ? 'Подключён' : 'Подключить'),
          row('forum', 'archive', 'Форум', s.group || 'Привязать группу'),
        ) +
        (ready
          ? btn('record', s.active ? 'Приостановить' : 'Включить запись')
          : btn('load', 'Проверить подключение', 'secondary')) +
        '<p>Записывай с согласия участников. Пауза останавливает и правила личных чатов.</p>' +
        section(
          row('filters:0', 'dialogs', 'Общие фильтры'),
          row('dialogs', 'dialogs', 'Настроить по чатам'),
          row('stats', 'stats', 'Статистика'),
        )
      );
    case 'forum':
      return (
        heading('Форум') +
        '<p>Создай закрытую группу с темами. Оставь только себя и бота, выдай ему управление темами и отправь /bind от своего имени. В теме отправь /reply текст, чтобы ответить собеседнику. Обычные записи остаются в форуме.</p>' +
        (s.group ? btn('unlink', 'Отвязать ' + s.group, 'danger') : btn('load', 'Обновить'))
      );
    case 'dialogs':
      return (
        heading('Диалоги') +
        section(row('filters:0', 'archive', 'Общие фильтры')) +
        (peers().length
          ? '<input id="find" placeholder="Поиск по имени или ID">' +
            section(
              ...peers().map((p) =>
                row(
                  'filters:' + p.id,
                  'profile',
                  p.name,
                  (enabled(p.id, 'enabled')
                    ? s.overrides[p.id]
                      ? 'Свои фильтры'
                      : 'Общие фильтры'
                    : 'Выключен') +
                    ' · ' +
                    p.id,
                ),
              ),
            ) +
            more
          : '<p>Здесь появятся чаты после первой записи.</p>' +
            btn('archive', 'Настроить архив', 'secondary'))
      );
    case 'filters': {
      const p = peers().find((p) => p.id === id);
      return (
        heading(id ? p?.name || id : 'Общие фильтры') +
        (p?.thread ? btn('topic:' + id, 'Открыть тему', 'secondary') : '') +
        (id && s.reply
          ? s.away[id]
            ? btn('stop:' + id, 'Выключить автоответ', 'secondary')
            : form('away', input('text', 'Автоответ для этого чата', 300, true), 'Включить автоответ')
          : '') +
        switches(id, Object.keys(flags).slice(0, 3)) +
        switches(id, Object.keys(flags).slice(3, 9)) +
        switches(id, ['edit', 'delete', 'cap']) +
        '<p>Фильтры действуют и на правила. Уведомления об удалениях зависят только от настроек чата и удалений.</p>' +
        (id && s.overrides[id] ? btn('reset:' + id, 'Вернуть общие фильтры', 'secondary') : '')
      );
    }
    case 'rules':
      return (
        heading('Правила') +
        (!s.active
          ? section(row('archive', 'archive', 'Архив выключен', 'Правила личных чатов на паузе'))
          : '') +
        section(
          row('commands', 'commands', 'Команды в чате'),
          row('shield', 'shield', 'Защита и группы'),
        ) +
        `<h2>Мои правила · ${s.rules.length} / ${cap}</h2>` +
        (s.rules.length
          ? section(
              ...s.rules.map((r, i) =>
                row(
                  'detail:' + r.id,
                  'rules',
                  r.name,
                  (i >= cap ? 'Нужен Plus' : r.on ? 'Вкл' : 'Выкл') + ' · ' + modes[r.action],
                ),
              ),
            )
          : '') +
        btn(
          s.rules.length < cap ? 'new' : 'plus',
          s.rules.length < cap ? 'Добавить правило' : 'Расширить лимит',
        ) +
        Object.entries(s.away)
          .map(([peer, t]) => section(row('stop:' + peer, 'dialogs', 'Выключить AFK · ' + peer, t)))
          .join('')
      );
    case 'detail': {
      const r = s.rules.find((r) => r.id === id);
      if (!r) return heading('Правило удалено');
      return (
        heading(r.name) +
        section(row('toggle:' + id, 'rules', modes[r.action], r.peer || 'Все чаты', toggle(r.on))) +
        '<p>' +
        esc(r.match || 'Любой текст') +
        ' · ' +
        esc(flags[r.kind] || 'Все типы') +
        '</p><p>' +
        esc(r.answer) +
        '</p>' +
        btn('remove:' + id, 'Удалить правило', 'danger')
      );
    }
    case 'new':
      return (
        heading('Новое правило') +
        form(
          'rule',
          input('name', 'Название', 40, true) +
            select('peer', 'Диалог', {
              0: 'Все чаты',
              ...Object.fromEntries(peers().map((p) => [p.id, p.name])),
            }) +
            select('kind', 'Тип сообщения', {
              '': 'Любой',
              ...Object.fromEntries(Object.entries(flags).slice(3, 9)),
            }) +
            input('match', 'Искать в тексте или подписи', 80) +
            select('search', 'Совпадение', {
              word: 'Слово целиком',
              start: 'Начало слова',
              part: 'Часть слова',
              phrase: 'Фраза',
            }) +
            select('mode', 'Действие', s.reply ? modes : { notify: modes.notify, wait: modes.wait }) +
            '<div id="reply" hidden>' +
            input('answer', 'Текст ответа', 300) +
            check('quote', 'Ответить на сообщение', true) +
            check('confirm', 'Разрешаю отправку от моего имени') +
            '</div>',
        ) +
        '<p>По входящим, раз в 5 минут на чат и правило. Для автоответа нужны права Telegram и ключевое слово.</p>'
      );
    case 'notes':
      return (
        heading('Напоминания') +
        form(
          'remind',
          input('text', 'О чём напомнить', 240, true) +
            select('delay', 'Через', {
              60: '1 минуту',
              900: '15 минут',
              3600: 'Час',
              10800: '3 часа',
              43200: '12 часов',
              86400: 'Сутки',
            }),
          'Напомнить',
        ) +
        `<h2>Запланировано · ${s.reminders.length} / ${s.plus ? 30 : 3}</h2>` +
        s.reminders
          .map((n) =>
            section(
              row(
                'cancel:' + n.slot + ':' + n.id,
                'notes',
                n.text,
                n.failed ? 'Ошибка отправки' : date(n.at),
                '<small>Убрать</small>',
              ),
            ),
          )
          .join('')
      );
    case 'commands':
      return (
        heading('Команды') +
        switches(0, ['commands']) +
        '<p>Отправляй в записываемом чате. Собеседник увидит команду. Для отправки ответов разреши их в Telegram. Нажми на строку, чтобы скопировать.</p>' +
        section(
          ...[
            '.afk Буду позже|Включить автоответ в чате',
            '.back|Выключить автоответ',
            '.sw ghbdtn|Сменить раскладку',
            '.time +4|Время по UTC со сдвигом',
            '.flip|Бросить монету',
            '.id|ID чата в личку',
            '.help|Справка в личку',
          ].map((v) => row('copy', 'commands', ...v.split('|'))),
        )
      );
    case 'shield':
      return (
        heading('Защита') +
        switches(0, ['alerts', 'bots']) +
        '<p>Предупреждать о скрытых ссылках, кнопках и расширениях исполняемых файлов. Содержимое файлов не проверяется.</p><h2>Модерация групп</h2>' +
        s.groups
          .map((g) =>
            section(
              row(
                'group:' + g.id,
                'shield',
                g.id,
                (g.on ? (g.remove ? 'Удаление' : 'Наблюдение') : 'Выкл') + ' · ' + g.hits,
              ),
            ),
          )
          .join('') +
        '<p>Добавь бота администратором своей супергруппы и отправь /moderate от имени создателя.</p>'
      );
    case 'group': {
      const g = s.groups.find((g) => g.id === id);
      if (!g) return heading('Группа отключена');
      return (
        heading('Модерация') +
        '<p>' +
        id +
        '</p>' +
        form(
          'moderate',
          check('on', 'Включена', g.on) +
            check('links', 'Искать ссылки', g.links) +
            '<label for="words">Фрагменты через запятую</label><textarea id="words" name="words" maxlength="400">' +
            esc(g.words?.join(', ')) +
            '</textarea>' +
            select(
              'search',
              'Совпадение',
              { part: 'Часть слова', word: 'Слово целиком', start: 'Начало слова', phrase: 'Фраза' },
              g.search,
            ) +
            check('remove', 'Удалять совпадения', g.remove),
        ) +
        '<p>Без удаления бот только считает совпадения.</p>'
      );
    }
    case 'profile':
      return (
        heading('Профиль') +
        section(
          row('connect', 'profile', 'Автоматизация чатов', s.connected ? 'Подключена' : 'Подключить'),
          row('archive', 'archive', 'Архив', status),
          row('plus', 'plus', 'Requiem Plus', s.plus ? 'До ' + date(s.end) : 'Бесплатный тариф'),
          row('privacy', 'shield', 'Данные и доступ'),
        ) +
        (s.support ? btn('support', 'Поддержка · ' + esc(s.support), 'secondary') : '')
      );
    case 'connect':
      return (
        heading('Подключение') +
        '<p>Telegram → Настройки → Автоматизация чатов. Выбери этого бота и нужные диалоги. Для автоответов разреши отправку сообщений.</p>' +
        btn('load', 'Обновить') +
        btn('archive', 'Настроить архив', 'secondary')
      );
    case 'privacy':
      return (
        heading('Данные и доступ') +
        '<p>Копии хранятся в твоём форуме Telegram. Буфер доставки — до 5 минут. Имена чатов и связи сообщений — до 30 дней. Правила, автоответы, счётчики, номера тем и настройки — до сброса. Напоминания — до отправки или суток после срока. Платёжные записи сохраняются для возвратов.</p><p>Сброс отключит запись, удалит настройки, статистику и напоминания. Копии в форуме и платежи останутся. Отключи бота отдельно в настройках Telegram.</p>' +
        btn('purge', 'Сбросить данные', 'danger')
      );
    case 'plus':
      return (
        heading('Requiem Plus') +
        `<div class="hero">${art}<div class="live">${s.plus ? 'Активен' : 'Без продления'}</div><strong>${s.plus ? 'До ' + date(s.end) : '30 дней'}</strong></div>` +
        section(
          ...['Правила|2 → 20', 'Напоминания|3 → 30', 'Аналитика|7 → 30 дней'].map(
            (t) => `<div class="row"><span>${t.split('|')[0]}</span>${t.split('|')[1]}</div>`,
          ),
        ) +
        (s.plus
          ? ''
          : s.price
            ? '<p>Разовая покупка. Через 30 дней действуют первые два правила и бесплатные лимиты. Для возврата при неполучении доступа отправь чек в поддержку ' +
              esc(s.support) +
              '. Полные условия в /terms.</p>' +
              form(
                'buy',
                check('accepted', 'Принимаю условия', false, true),
                'Купить за ' + s.price + ' ⭐',
              )
            : '<p>Продажи пока закрыты</p>')
      );
  }
}

function draw() {
  $('main').innerHTML = page();
  $('nav').innerHTML = Object.entries(tabs)
    .map(([k, t]) => btn(k, icon(k) + t, (trail[0] || route) === k ? 'current' : ''))
    .join('');
  if (tg.BackButton) tg.BackButton[trail.length ? 'show' : 'hide']();
  document
    .querySelectorAll('.back')
    .forEach((b) => b.setAttribute('aria-label', b.dataset.a === 'load' ? 'Обновить' : 'Назад'));
}
function go(next) {
  if (next === 'back') route = trail.pop() || 'home';
  else {
    if (next in tabs) trail = [];
    else trail.push(route);
    route = next;
  }
  draw();
  window.scrollTo(0, 0);
}
function rpc(action, body = {}) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Обнови экран и проверь результат')), 20000);
    tg.Serverless.call('control', { action, rev: state?.rev || 0, ...body }, (err, data) => {
      clearTimeout(timeout);
      if (err)
        reject(new Error(err.type === 'ENDPOINT_ERROR' ? err.message : 'Не удалось загрузить данные'));
      else resolve(data);
    });
  });
}
async function run(action, body = {}, to) {
  if (busy) return;
  busy = true;
  document.body.setAttribute('aria-busy', 'true');
  try {
    const result = await rpc(action, body);
    if (action === 'buy') {
      tg.openInvoice(result.url, (status) => {
        if (['pending', 'paid'].includes(status)) {
          toast('Проверяем оплату');
          let tries = 0;
          const poll = async () => {
            await run('load');
            if (state.plus) toast('Plus активирован');
            else if (++tries < 5) setTimeout(poll, 2000);
            else toast('Проверь /plus или обратись в /paysupport');
          };
          setTimeout(poll, 600);
        } else toast('Оплата не завершена');
      });
      return;
    }
    if (action === 'page') {
      state.peers.push(...result.peers);
      state.cursor = result.cursor;
    } else state = result;
    if (to) go(to);
    else draw();
    if (!['load', 'page'].includes(action)) {
      tg.HapticFeedback?.notificationOccurred('success');
      toast('Готово');
    }
  } catch (e) {
    if (!state) $('main').innerHTML = '<h1>Requiem</h1>' + btn('load', 'Попробовать снова');
    toast(e.message);
  } finally {
    busy = false;
    document.body.removeAttribute('aria-busy');
  }
}
const confirmAction = (msg, fn) =>
  tg.showConfirm
    ? tg.showConfirm(msg, (ok) => {
        if (ok) fn();
      })
    : window.confirm(msg) && fn();
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]');
  if (!b || busy) return;
  const a = b.dataset.a,
    [key, n, k] = a.split(':'),
    id = Number(n);
  switch (key) {
    case 'copy':
      try {
        await navigator.clipboard.writeText(b.querySelector('span:not(.icon)').firstChild.data);
        toast('Скопировано');
      } catch {
        toast('Копирование недоступно');
      }
      break;
    case 'load':
      return run('load');
    case 'more':
      return run('page', { cursor: state.cursor });
    case 'flag':
      return run('filter', { peer: id, flag: k, on: !enabled(id, k) });
    case 'reset':
      return run('filter', { peer: id, reset: true });
    case 'record':
      return run('record', { on: !state.active });
    case 'unlink':
      return confirmAction('Остановить запись и отвязать форум?', () => run('unlink', {}, 'back'));
    case 'toggle':
      return run('toggle', { id });
    case 'remove':
      return confirmAction('Удалить правило?', () => run('remove', { id }, 'back'));
    case 'stop':
      return run('back', { id });
    case 'cancel':
      return run('cancel', { slot: id, id: +k });
    case 'topic':
      return tg.openTelegramLink(
        'https://t.me/c/' + String(state.group).slice(4) + '/' + peers().find((p) => p.id === id).thread,
      );
    case 'support':
      return tg.openTelegramLink('https://t.me/' + state.support.slice(1));
    case 'purge':
      return confirmAction('Удалить настройки, напоминания и статистику без восстановления?', () =>
        run('purge', { confirm: true }, 'home'),
      );
    default:
      go(a);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'find')
    document
      .querySelectorAll('[data-a^="filters:"]:not([data-a="filters:0"])')
      .forEach((b) => (b.hidden = !b.textContent.toLowerCase().includes(e.target.value.toLowerCase())));
  if (e.target.id === 'mode') {
    const reply = e.target.value === 'reply';
    $('#reply').hidden = !reply;
    $('#answer').required = reply;
    $('#match').required = reply;
    $('[name=confirm]').required = reply;
  }
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target,
    data = Object.fromEntries(new FormData(f));
  for (const el of f.querySelectorAll('[type=checkbox]')) data[el.name] = el.checked;
  for (const k of ['peer', 'delay']) if (k in data) data[k] = Number(data[k]);
  const a = f.dataset.action;
  if (a === 'away') data.peer = Number(route.split(':')[1]);
  if (a === 'moderate') data.group = Number(route.split(':')[1]);
  if (a === 'buy') data.price = state.price;
  run(a, data, ['rule', 'moderate'].includes(a) ? 'back' : null);
});
if (tg?.Serverless?.call) {
  tg.ready();
  tg.expand();
  tg.setHeaderColor?.('#100f16');
  tg.setBackgroundColor?.('#100f16');
  tg.BackButton?.onClick(() => {
    if (!busy && trail.length) go('back');
  });
  run('load');
} else $('main').innerHTML = '<h1>Requiem</h1><p>Открой приложение в обновлённом Telegram.</p>';
