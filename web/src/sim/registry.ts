// System order is fixed (sim-system skill): clock → demand → transit → traffic → peds → services →
// events → environment → stats. Systems are added here as the milestones build them.
import { PedSystem } from './peds';
import { TrafficSystem } from './traffic';
import { TransitSystem } from './transit';
import type { SimSystem } from './world';

export function createSystems(): SimSystem[] {
  return [new TransitSystem(), new TrafficSystem(), new PedSystem()];
}
