import assert from 'node:assert/strict';

export const values = new Map(),
  expiry = new Map(),
  calls = [],
  queue = [];
export const env = {};
export function reset() {
  values.clear();
  expiry.clear();
  calls.length = queue.length = 0;
  Object.assign(env, {
    size: 2,
    valid: true,
    public: false,
    error: null,
    serial: 100,
    rich: true,
    photos: [],
    rejectAvatar: false,
  });
}

export const cache = { get: (k) => kv.get(k), set: (...args) => kv.set(...args) };
export const kv = {
  async set(k, v, options = {}) {
    assert.match(k, /^[A-Za-z0-9._:/-]{1,128}$/);
    assert.ok(Buffer.byteLength(JSON.stringify(v)) <= 65536);
    values.set(k, JSON.parse(JSON.stringify(v)));
    expiry.set(k, options.ttl);
    return true;
  },
  async get(k) {
    return structuredClone(values.get(k) ?? null);
  },
  async getMany(keys) {
    return Promise.all(keys.map((k) => kv.get(k)));
  },
  async delete(k) {
    return values.delete(k);
  },
  async add(k, v, o) {
    return !values.has(k) && kv.set(k, v, o);
  },
  async incr(k, n = 1) {
    const value = (values.get(k) || 0) + n;
    values.set(k, value);
    return value;
  },
  async compareAndSwap(k, expected, v, o) {
    const old = values.get(k) ?? null;
    if (JSON.stringify(old) !== JSON.stringify(expected)) return { ok: false, value: old };
    await kv.set(k, v, o);
    return { ok: true, value: v };
  },
};
export const tasks = {
  async enqueue(name, job, { delay }) {
    assert.equal(name, 'deliver');
    queue.push({ job: structuredClone(job), delay });
  },
};
export const api = new Proxy(
  {},
  {
    get(_, name) {
      return async (p) => {
        calls.push({ ...structuredClone(p), name });
        switch (name) {
          case 'getUserProfilePhotos':
            return { photos: env.photos };
          case 'getMe':
            return { id: 2, username: 'requiem_test' };
          case 'getChat':
            return {
              id: p.chat_id,
              type: 'supergroup',
              is_forum: true,
              username: env.public ? 'public' : '',
            };
          case 'getChatMember':
            return { status: p.user_id === 1 ? 'creator' : 'administrator', can_manage_topics: true };
          case 'getChatMemberCount':
            return env.size;
          case 'getBusinessConnection':
            return { id: p.business_connection_id, user: { id: 1 }, is_enabled: env.valid };
          case 'createForumTopic':
            return { message_thread_id: ++env.serial };
          case 'sendRichMessage':
            if (
              !env.rich ||
              (env.rejectAvatar && p.rich_message.blocks?.some((b) => b.type === 'details'))
            )
              throw { code: 400 };
            break;
        }
        if (p.chat_id < 0 && env.error) throw env.error;
        if (name === 'sendMediaGroup') return p.media.map(() => ({ message_id: ++env.serial }));
        return { message_id: ++env.serial };
      };
    },
  },
);
