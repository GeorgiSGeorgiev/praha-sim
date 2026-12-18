// System order is fixed (sim-system skill): clock → demand → transit → traffic → peds → services →
// events → environment → stats. Systems are added here as the milestones build them.
import { FireSystem } from './events/fire';
import { LightsSystem } from './lights';
import { PedSystem } from './peds';
import { TrafficSystem } from './traffic';
import { TransitSystem } from './transit';
import type { SimSystem } from './world';

export function createSystems(): SimSystem[] {
  const traffic = new TrafficSystem();
  const peds = new PedSystem();
  const transit = new TransitSystem();
  return [transit, traffic, peds, new FireSystem(), new LightsSystem(traffic, peds, transit)];
}
