import { test, beforeEach } from 'node:test';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import { values, calls, queue, env, reset, expiry } from './sdk.js';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'sdk')
      return { shortCircuit: true, url: new URL('./sdk.js', import.meta.url).href };
    return next(specifier, context);
  },
});
const modules = await Promise.all(
  [
    'tasks/owner',
    'handlers/message',
    'handlers/callback_query',
    'handlers/business_connection',
    'handlers/business_message',
    'handlers/edited_business_message',
    'handlers/deleted_business_messages',
    'tasks/deliver',
    'handlers/chat_member',
    'handlers/my_chat_member',
  ].map(async (name) => (await import('../tgcloud/' + name + '.js')).default),
);
const [owner, message, callback, link, receive, edit, remove, deliver, member, self] = modules;
const profile = { id: 'link', user: { id: 1 }, is_enabled: true };
const me = { id: 1, type: 'private', first_name: 'Alex', last_name: 'Example' },
  forum = { id: -5, type: 'supergroup' };
const base = {
  message_id: 50,
  chat: { id: 3, type: 'private', first_name: 'Test' },
  date: 123456,
  from: { id: 3 },
  business_connection_id: 'link',
  text: 'synthetic',
};
const ctx = (id) => ({ update: { update_id: id } });
const click = (data) => callback({ from: me, message: { chat: me, message_id: 7 }, id: 'x', data });
const config = () => values.get('config');
const posts = () => calls.filter((c) => c.chat_id < 0 && c.name.startsWith('send'));
const payloads = () => [...values.keys()].filter((k) => k.startsWith('payload:'));
const bind = () => message({ from: me, chat: forum, text: '/bind@requiem_test' });
const start = async () => {
  await owner({ id: 1 });
  await link(profile, ctx(1));
  await bind();
  await click('enable:' + config().rev);
  assert.equal(config().active, true);
};
beforeEach(reset);

test('ownership comes exclusively from CLI and cannot be replaced', async () => {
  await message({ chat: me, from: me, text: '/start' });
  assert.equal(config(), undefined);
  await owner({ id: 1 });
  await assert.rejects(owner({ id: 4 }));
  await link({ ...profile, user: { id: 4 } }, ctx(1));
  assert.equal(config().connection, undefined);
  await message({ from: { id: 4 }, chat: forum, text: '/bind' });
  assert.equal(config().group, undefined);
});
test('public or shared forums are refused', async () => {
  await owner({ id: 1 });
  env.public = true;
  await bind();
  env.public = false;
  env.size = 3;
  await bind();
  assert.equal(config().group, undefined);
});
test('stale button cannot reactivate a paused session', async () => {
  await start();
  const old = config().rev;
  await click('pause');
  await click('enable:' + old);
  assert.equal(config().active, false);
});
test('wrong connections and protected media never reach storage', async () => {
  await start();
  await receive({ ...base, business_connection_id: 'other' }, ctx(2));
  await receive({ ...base, has_protected_content: true }, ctx(3));
  assert.equal(posts().length, 0);
  assert.equal(queue.length, 0);
  assert.ok(!JSON.stringify([...values]).includes(base.text));
});
test('one topic, attributed messages, edits, replies and deletion links', async () => {
  await start();
  await receive({ ...base, entities: [{ type: 'italic', offset: 0, length: 9 }] }, ctx(2));
  const id = env.serial;
  await receive({ ...base, message_id: 51, from: me, reply_to_message: base }, ctx(3));
  await edit({ ...base, text: 'updated' }, ctx(4));
  const updated = env.serial;
  await remove({ ...base, message_ids: [50, 51] }, ctx(5));
  const [a, b, c, d] = posts();
  assert.deepEqual(a.rich_message.blocks[2].text, [{ type: 'italic', text: 'synthetic' }]);
  assert.match(JSON.stringify(b.rich_message), /Alex Example/);
  assert.match(JSON.stringify(c.rich_message), /Изменено/);
  assert.equal(b.reply_parameters.message_id, id);
  assert.equal(c.reply_parameters.message_id, id);
  assert.equal(d.reply_parameters.message_id, updated);
  assert.match(JSON.stringify(d.rich_message), /50, 51/);
  assert.equal(new Set(posts().map((p) => p.message_thread_id)).size, 1);
  assert.ok(posts().every((p) => p.protect_content && !p.business_connection_id));
  assert.ok(!JSON.stringify([...values]).includes('synthetic'));
});
test('concurrent duplicate update is written once', async () => {
  await start();
  await Promise.all([receive(base, ctx(2)), receive(base, ctx(2))]);
  assert.equal(posts().length, 1);
  assert.equal(values.get('stat:duplicates'), 1);
});
test('album collects items, sorts and removes short-lived payloads', async () => {
  await start();
  for (const id of [51, 50])
    await receive(
      { ...base, text: '', message_id: id, media_group_id: '11', photo: [{ file_id: 'file' + id }] },
      ctx(id),
    );
  assert.equal(queue.length, 1);
  assert.ok(expiry.get('payload:50') > 0 && expiry.get('payload:50') <= 300);
  assert.ok(!JSON.stringify(queue).includes('file50'));
  await deliver(queue.shift().job);
  assert.deepEqual(
    posts()[0].media.map((m) => m.media),
    ['file50', 'file51'],
  );
  assert.equal(payloads().length, 0);
});
test('retry after rate limit carries IDs only and rechecks access', async () => {
  await start();
  env.error = { code: 429, parameters: { retry_after: 8 } };
  await receive(base, ctx(2));
  assert.equal(queue[0].delay, 8);
  assert.ok(!JSON.stringify(queue).includes(base.text));
  env.error = null;
  await deliver(queue.shift().job);
  assert.equal(payloads().length, 0);
  assert.equal(values.get('stat:sent'), 1);
});
test('disconnection cancels delivery even after reconnect and enable', async () => {
  await start();
  env.error = { code: 429 };
  await receive(base, ctx(2));
  await link({ ...profile, is_enabled: false }, ctx(3));
  await link(profile, ctx(4));
  await click('enable:' + config().rev);
  env.error = null;
  await deliver(queue.shift().job);
  assert.equal(posts().length, 1);
  assert.equal(payloads().length, 0);
});
test('changes to group membership or live rights stop forwarding', async () => {
  await start();
  env.size = 3;
  await receive(base, ctx(2));
  assert.equal(config().active, false);
  env.size = 2;
  for (const handler of [member, self]) {
    await click('enable:' + config().rev);
    await handler({ chat: forum });
    assert.equal(config().active, false);
  }
  await click('enable:' + config().rev);
  env.valid = false;
  await receive(base, ctx(3));
  assert.equal(posts().length, 0);
  assert.equal(queue.length, 0);
});
test('media is resent using file IDs, unknown content marked', async () => {
  await start();
  const kinds = ['photo', 'animation', 'voice', 'audio', 'video', 'document', 'sticker', 'video_note'];
  for (const [i, k] of kinds.entries()) {
    const file = { file_id: 'id' + i };
    await receive(
      { ...base, message_id: i + 1, text: '', [k]: k === 'photo' ? [file] : file },
      ctx(i + 2),
    );
    const post = posts().at(-1);
    const type = k === 'voice' ? 'voice_note' : k;
    if (['sticker', 'video_note'].includes(k)) assert.equal(post[k], file.file_id);
    else assert.equal(post.rich_message.blocks[2][type].media, file.file_id);
  }
  await receive({ ...base, text: '' }, ctx(99));
  assert.match(JSON.stringify(posts().at(-1).rich_message), /не поддерживается/);
});
test('unknown outcome does not trigger a blind resend', async () => {
  await start();
  env.error = { code: 500 };
  await receive(base, ctx(2));
  assert.equal(queue.length, 0);
  assert.equal(values.get('stat:failed'), 1);
});
test('private panel can fall back to plain text', async () => {
  await owner({ id: 1 });
  env.rich = false;
  await message({ from: me, chat: me, text: '/stats' });
  assert.match(calls.at(-1).text, /Получено событий/);
});

test('two chats with the same message ID have independent topics and links', async () => {
  await start();
  await receive(base, ctx(2));
  const first = env.serial;
  await receive({ ...base, chat: { ...base.chat, id: 7 } }, ctx(3));
  await remove({ ...base, message_ids: [50] }, ctx(4));
  const [a, b, d] = posts();
  assert.notEqual(a.message_thread_id, b.message_thread_id);
  assert.equal(d.reply_parameters.message_id, first);
});

test('missing topic is recreated and the failed message retried once available', async () => {
  await start();
  env.error = { code: 400, description: 'message thread not found' };
  await receive(base, ctx(2));
  assert.equal(queue.length, 1);
  env.error = null;
  await deliver(queue.shift().job);
  assert.notEqual(posts()[0].message_thread_id, posts()[1].message_thread_id);
  assert.equal(values.get('stat:sent'), 1);
});

test('retry budget stays bounded and terminal throttling clears the buffer', async () => {
  await start();
  env.error = { code: 429 };
  await receive(base, ctx(2));
  for (let i = 0; i < 4; i++) await deliver(queue.shift().job);
  assert.equal(queue.length, 0);
  assert.equal(values.get('stat:failed'), 1);
  assert.equal(payloads().length, 0);
});

test('concurrent first messages create only one topic', async () => {
  await start();
  await Promise.all([receive(base, ctx(2)), receive({ ...base, message_id: 51 }, ctx(3))]);
  if (queue.length) await deliver(queue.shift().job);
  assert.equal(calls.filter((c) => c.name === 'createForumTopic').length, 1);
  assert.equal(posts().length, 2);
});

test('unmapped deletions do not schedule phantom retries', async () => {
  await start();
  await remove({ ...base, message_ids: [1] }, ctx(2));
  assert.equal(queue.length, 0);
  assert.equal(posts().length, 0);
});

test('consecutive messages use linked headings, two dividers and localized footers', async () => {
  await start();
  await receive(
    { ...base, chat: { ...base.chat, username: 'example' }, text: '<tg-button> & 🐈' },
    ctx(2),
  );
  await receive({ ...base, message_id: 51, from: me, text: 'Понял' }, ctx(3));
  await edit({ ...base, edit_date: base.date + 60 }, ctx(4));
  const [a, b, c] = posts().map((p) => p.rich_message.blocks);
  for (const blocks of [a, b, c])
    assert.deepEqual(
      blocks.map((b) => b.type),
      ['heading', 'divider', 'paragraph', 'divider', 'footer'],
    );
  assert.equal(a[2].text[0], '<tg-button> & 🐈');
  assert.equal(a[0].text.url, 'https://t.me/example?profile');
  assert.equal(a[0].text.text, 'Test');
  assert.equal(a[4].text[0].unix_time, base.date);
  assert.equal(b[0].align, undefined);
  assert.deepEqual(b[0].text, { type: 'url', text: 'Alex Example', url: 'tg://user?id=1' });
  assert.equal(c[4].text[0].unix_time, base.date + 60);
  assert.equal(c[4].text[2].text, 'Изменено');
  assert.ok(!calls.some((c) => c.name === 'getUserProfilePhotos'));
});

test('home and profile do not control the archive', async () => {
  await start();
  const buttons = () =>
    calls
      .at(-1)
      .reply_markup.inline_keyboard.flat()
      .map((b) => b.callback_data);
  await message({ from: me, chat: me, text: '/start' });
  assert.deepEqual(buttons(), ['archive', 'profile', 'home']);
  assert.match(calls.at(-1).rich_message.html, /Архив.*Идёт запись/);
  await click('profile');
  assert.deepEqual(buttons(), ['home', 'verify']);
  await click('verify');
  assert.equal(config().active, true);
  await click('archive');
  assert.deepEqual(buttons(), ['pause', 'settings', 'stats', 'home']);
  await click('pause');
  assert.ok(buttons().includes('enable:' + config().rev));
  await click('home');
  assert.deepEqual(buttons(), ['archive', 'profile', 'home']);
  assert.equal(config().active, false);
});
test('unsupported rich messages fall back with linked signature and original entity offsets', async () => {
  await start();
  env.rich = false;
  await receive({ ...base, entities: [{ type: 'bold', offset: 0, length: 9 }] }, ctx(2));
  const p = posts().at(-1);
  const [profile, original] = p.entities;
  assert.equal(profile.url, 'tg://user?id=3');
  assert.equal(p.text.slice(profile.offset, profile.offset + profile.length), 'Test');
  assert.equal(p.text.slice(original.offset, original.offset + original.length), 'synthetic');
  assert.ok(profile.offset < original.offset);
  assert.deepEqual(p.text.split('\n\n').slice(0, 2), ['Test', 'synthetic']);
  assert.equal(p.entities.at(-1).type, 'italic');
  assert.match(p.text.split('\n').at(-1), /UTC/);
});
test('panel separates settings, confirms detachment and edits in place', async () => {
  await start();
  assert.ok(!calls.at(-1).rich_message.html.includes('Форум'));
  await click('stats');
  assert.match(calls.at(-1).rich_message.html, /table compact/);
  await click('settings');
  assert.equal(calls.at(-1).message_id, 7);
  await click('unlink');
  assert.equal(config().group, -5);
  await click('detach:' + config().rev);
  assert.equal(config().group, 0);
});
test('deletion points at the previous copy using legacy mapping', async () => {
  await start();
  values.set('topic:-5:3', 88);
  values.set('msg:-5:88:3:50', 97);
  await remove({ ...base, message_ids: [50] }, ctx(4));
  assert.equal(posts()[0].reply_parameters.message_id, 97);
  assert.ok(posts()[0].rich_message.blocks.at(-1).text[1].unix_time > base.date);
});

test('home shows escaped owner and current module totals without adding write controls', async () => {
  await start();
  await receive(base, ctx(2));
  await message({ chat: me, from: { ...me, first_name: 'A & <B>' }, text: '/start' });
  const view = calls.at(-1);
  assert.match(view.rich_message.html, /A &amp; &lt;B&gt;/);
  assert.match(view.rich_message.html, /<hr\/>.*<table compact>.*<b>1<\/b>/);
  assert.doesNotMatch(JSON.stringify(view.reply_markup), /pause|enable:|detach:/);
});
test('single deletion keeps identity above the notice time', async () => {
  await start();
  await receive(base, ctx(2));
  await remove({ ...base, message_ids: [50] }, ctx(3));
  const blocks = posts().at(-1).rich_message.blocks;
  assert.match(JSON.stringify(blocks[0]), /tg:\/\/user/);
  assert.match(JSON.stringify(blocks[2]), /удалено/);
  assert.equal(blocks.at(-1).type, 'footer');
});

test('profile target follows the actual sender across incoming, owner and automated messages', async () => {
  await start();
  const chat = { ...base.chat, username: 'peer' };
  await receive({ ...base, chat, from: { id: 3, username: 'actual', first_name: 'A' } }, ctx(2));
  await receive({ ...base, chat, from: { id: 1, username: 'owner' } }, ctx(3));
  await receive(
    { ...base, chat, from: { id: 8, username: 'bot' }, sender_business_bot: { id: 8 } },
    ctx(4),
  );
  const links = posts().map((p) => p.rich_message.blocks[0].text.url);
  assert.deepEqual(links, [
    'https://t.me/actual?profile',
    'https://t.me/owner?profile',
    'tg://user?id=1',
  ]);
});
test('native captions preserve the profile link with non-BMP names', async () => {
  await start();
  env.rich = false;
  await receive(
    {
      ...base,
      from: { id: 3, username: 'person', first_name: '🌙 Луна' },
      text: '',
      photo: [{ file_id: 'p' }],
      caption: 'photo',
    },
    ctx(2),
  );
  const sent = posts().at(-1);
  const e = sent.caption_entities[0];
  assert.equal(sent.caption.slice(e.offset, e.offset + e.length), '🌙 Луна');
  assert.equal(e.url, 'https://t.me/person?profile');
});

test('multiline content stays inside the two rules without injected controls', async () => {
  await start();
  const text = 'Один\n\nДва <b>три</b>';
  await receive({ ...base, text, from: me }, ctx(2));
  const blocks = posts()[0].rich_message.blocks;
  assert.equal(blocks[2].text[0], text);
  assert.deepEqual(
    blocks.map((b) => b.type),
    ['heading', 'divider', 'paragraph', 'divider', 'footer'],
  );
  assert.ok(!JSON.stringify(blocks).includes('buttons'));
});
