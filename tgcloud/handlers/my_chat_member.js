import { membership } from '../lib/state.js';

export default async function (event) {
  await membership(event);
}
