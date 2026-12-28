// The traffic system's scenes and their causes (M5): accidents (accidents.ts) open crash scenes,
// enforcement opens lorry stops, and scenes.ts sends the police and tow trucks. One per network
// (made again when the network is rebuilt).
import type { LogisticsData } from '../data/logistics';
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { Accidents } from './accidents';
import { Enforcement } from './enforcement';
import { Utility } from './utility';
import { Violations } from './violations';
import type { Links } from './links';
import { Router } from './routes';
import { AMBULANCES, FIRE_ENGINES, LADDERS, SERVICE, VOLUNTEER_ENGINES } from '../emergency/dispatch';
import { Scenes } from './scenes';
import { PoliceStops } from './police-stops';
import { answerCalls } from './call-scenes';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

export class Response {
  readonly router: Router;
  readonly scenes: Scenes;
  readonly accidents = new Accidents();
  readonly enforcement: Enforcement;
  readonly stops: PoliceStops;
  readonly utility: Utility;
  readonly violations: Violations;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    capacity: number,
    inside: (l: number) => boolean = () => false,
  ) {
    this.router = new Router(net, L);
    this.scenes = new Scenes(net, L, this.router, capacity);
    this.enforcement = new Enforcement(net);
    this.stops = new PoliceStops(this.scenes, inside);
    this.utility = new Utility(capacity);
    this.violations = new Violations(net, L);
  }

  /** Police stations and tow pounds, and the accident rates, from logistics.json. */
  setData(d: LogisticsData | null): void {
    if (!d) return;
    this.scenes.police = d.sites.filter((s) => s.type === 'police_station').map((s) => ({ x: s.x, z: s.z }));
    this.scenes.tow = d.sites.filter((s) => s.type === 'tow_pound').map((s) => ({ x: s.x, z: s.z }));
    // fire stations and ambulance bases (emergency_stations.yaml): posts the M6 units come from
    const st = d.emergency?.stations ?? [];
    const D = this.scenes.dispatch;
    const named = (t: string) =>
      st.filter((s) => s.type === t).map((s) => ({ x: s.x, z: s.z, name: s.name }));
    D.setPosts(SERVICE.fire, named('fire_station'), FIRE_ENGINES);
    D.addPosts(SERVICE.fire, named('volunteer_fire'), VOLUNTEER_ENGINES);
    D.setPosts(SERVICE.ladder, named('fire_station'), LADDERS);
    D.setPosts(SERVICE.ambulance, named('ambulance_base'), AMBULANCES);
    this.accidents.setRates(d.probabilities?.values);
    this.violations.setData(d.probabilities?.values, d.sites);
  }

  tick(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, t: number, dt: number): void {
    this.accidents.tick(w, V, this.L, win, this.scenes, t, dt);
    this.enforcement.tick(w, V, win, this.stops, owner, t);
    this.stops.tick(w, V, win, owner, t);
    this.violations.tick(w, V, dt);
    this.utility.tick(w, V, this.L, t);
    w.calls.now = t;
    if (w.calls.list.length) answerCalls(w, this.net, this.L, this.scenes, t);
    this.scenes.tick(w, V, win, owner, t);
  }

  /** A crash of the vehicle nearest (x, z) with another one (the `accident` command). */
  crashNear(w: SimWorld, V: Vehicles, x: number, z: number): void {
    this.accidents.ask(w, V, this.L, x, z);
  }

  stats(): Record<string, number> {
    const S = this.scenes;
    const A = this.accidents;
    return {
      crashes: A.crashes,
      rearEnds: A.rearEnds,
      speedingCrashes: A.speeding,
      scenesOpen: S.list.length,
      scenesClosed: S.closed,
      unitsSent: S.unitsSent,
      unitsArrived: S.unitsArrived,
      lastResponseS: Number.isNaN(S.lastResponse) ? -1 : Math.round(S.lastResponse),
      ...this.enforcement.stats(),
      policeStops: this.stops.made,
      policeLate: this.stops.late + this.stops.noPatrol,
      policeNoPlace: this.stops.noPlace,
      binStops: this.utility.binStops,
      ...this.violations.stats(),
    };
  }
}
