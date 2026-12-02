// System order is fixed (sim-system skill): clock → demand → transit → traffic → peds → services →
// events → environment → stats. Systems are added here as the milestones build them.
import type { SimSystem } from './world';

export function createSystems(): SimSystem[] {
  return [];
}
