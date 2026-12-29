import { api, kv } from 'sdk';
export default async function (input) {
  const current = await kv.get('shop', { consistent: true });
  const { price = 0, support = '', app = '' } = { ...current, ...input };
  if (price && !app) throw new Error('Configure Mini App before sales');
  if (
    !Number.isSafeInteger(price) ||
    price < 0 ||
    price > 10000 ||
    typeof support !== 'string' ||
    ((price || support) && !/^@[a-zA-Z0-9_]{5,32}$/.test(support))
  )
    throw new Error('Invalid support or price');
  if (app && !/^https:\/\/app\d+\.tgcloud\.ai\/?$/.test(app)) throw new Error('Invalid app address');
  if (app)
    await api.setChatMenuButton({
      menu_button: { type: 'web_app', text: 'Requiem', web_app: { url: app } },
    });
  await kv.set('shop', { price, support, app });
  return price ? 'Sales enabled' : 'Sales disabled';
}
