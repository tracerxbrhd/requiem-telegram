import { deliver } from '../lib/events.js';

export default async function (job) {
  await deliver(job);
}
