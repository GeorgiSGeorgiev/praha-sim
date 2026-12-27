// System order is fixed (sim-system skill): clock → demand → transit → traffic → peds → services →
// events → environment → stats. Systems are added here as the milestones build them.
import { FireSystem } from './events/fire';
import { FloodSystem } from './events/flood';
import { BarrierTrucks } from './events/barrier-trucks';
import { RandomDisasters } from './events/random';
import { OutageSystem } from './events/outage';
import { WaterMainSystem } from './events/water-main';
import { CityEventSystem } from './events/city-events';
import { GatheringSystem } from './events/gatherings';
import { LightsSystem } from './lights';
import { AnomalySystem } from './anomalies';
import { FeedSystem } from './feed';
import { MoodSystem } from './mood';
import { PedSystem } from './peds';
import { TrafficSystem } from './traffic';
import { TransitSystem } from './transit';
import type { SimSystem } from './world';

export function createSystems(): SimSystem[] {
  const traffic = new TrafficSystem();
  const peds = new PedSystem();
  const transit = new TransitSystem();
  traffic.transitData = () => transit.data;
  traffic.pedData = () => peds.data;
  const mood = new MoodSystem({
    transit: () => transit.data,
    service: () => transit.service,
    roads: () => traffic.flows,
    vehicles: () => traffic.fleet,
  });
  const systems: SimSystem[] = [
    transit,
    traffic,
    peds,
    new FireSystem(),
    new FloodSystem(),
    new BarrierTrucks(traffic),
    new OutageSystem(),
    new WaterMainSystem(),
    new CityEventSystem(),
    new GatheringSystem(),
    new RandomDisasters((w, cmd) => {
      for (const s of systems) s.onCommand?.(w, cmd);
    }),
    new LightsSystem(traffic, peds, transit),
    new AnomalySystem(traffic),
    mood,
    new FeedSystem({ mood, scenes: () => traffic.sceneList }),
  ];
  return systems;
}
