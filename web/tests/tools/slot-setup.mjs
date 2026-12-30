// Playwright's global setup: the e2e tests wait their turn like every other browser run.
import { holdSlot } from './slot.mjs';

export default async function setup() {
  const release = await holdSlot('e2e');
  return release;
}
