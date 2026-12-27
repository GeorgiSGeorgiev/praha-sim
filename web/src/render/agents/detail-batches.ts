// The near detailed vehicle models (one instanced batch per model) and, per kind, the batch it is
// drawn with and the optional parts it shows (a taxi sign, a cab end, a police livery).
import { isFilmCar, isRareCar, KIND, KIND_LOOK } from '../../sim/kinds';
import { ModelBatch } from './batch';
import { BODIES, carBody } from './car-bodies';
import { recoveryTramShape, t3Shape, t6Shape, tram14Shape, tram52Shape } from './tram-shapes';
import {
  busShape,
  ferryShape,
  funicularShape,
  metroShape,
  OPT_CAB_FRONT,
  OPT_BODY_FRONT,
  OPT_BODY_REAR,
  OPT_CAB_REAR,
  OPT_PANTO,
  OPT_POLES,
  OPT_TAXI,
  trainShape,
  tramShape,
  vanShape,
} from './vehicle-shapes';
import {
  ambulanceParts,
  lightTruckShape,
  OPT_AMBULANCE,
  OPT_BEACON,
  OPT_BLADE,
  OPT_CARGO,
  OPT_COMPACTOR,
  OPT_FLATBED,
  OPT_LADDER,
  OPT_TANK,
  OPT_WASHER,
  fireShape,
  OPT_GRITTER,
  OPT_POLICE,
  policeParts,
  gritterShape,
  rigidShape,
  sweeperShape,
  tractorShape,
  trailerShape,
} from './service-shapes';
import {
  arrowSignalShape,
  carSignalShape,
  pedSignalShape,
  SIG_AMBER,
  SIG_GO,
  SIG_GREEN,
  SIG_LEFT,
  SIG_RIGHT,
  SIG_RIGHT_SHIFT,
  SIG_RED,
  SIG_STOP,
  tramSignalShape,
} from './signal-shapes';

/** Bodies with a model of their own beside the common one. */
const CAR_BODIES = Object.keys(BODIES)
  .map(Number)
  .filter((k) => k !== KIND.car);

/** Both ends of a middle rail section are coupled (body to the bellows). */
const BODY_BOTH = OPT_BODY_FRONT | OPT_BODY_REAR;

export type CarKey = `body${100 | 101 | 102 | 103 | 110 | 111 | 112 | 113 | 114 | 115 | 116 | 117}`;
const carKey = (k: number): CarKey => `body${k}` as CarKey;

export type DetailKey =
  | 'car'
  | 'van'
  | 'rigid'
  | 'gritter'
  | 'fire'
  | 'truck35'
  | 'tractor'
  | 'trailer'
  | 'sweeper'
  | 'bus'
  | 'tram'
  | 't3'
  | 'tramTow'
  | 't52'
  | 't6'
  | 't14'
  | 'metro'
  | 'train'
  | 'funicular'
  | 'ferry'
  | 'sigCar'
  | 'sigArrow'
  | 'sigTram'
  | 'sigPed'
  | CarKey;

export interface DetailBatches {
  detail: Record<DetailKey, ModelBatch>;
  /** Per kind: its detail batch (or null). */
  kindDetail: (ModelBatch | null)[];
  /** Per kind: the optional parts it shows. */
  kindMask: Float32Array;
}

export function detailBatches(capacity: number): DetailBatches {
  const L = (k: number) => KIND_LOOK[k]!;
  const cap = Math.min(capacity, 4096);
  const detail = {
    car: new ModelBatch(cap, 'agents-d-car', carBody(KIND.car, policeParts)),
    van: new ModelBatch(cap, 'agents-d-van', vanShape(L(KIND.van), ambulanceParts)),
    rigid: new ModelBatch(cap, 'agents-d-rigid', rigidShape()),
    gritter: new ModelBatch(16, 'agents-d-gritter', gritterShape(L(KIND.gritter))),
    fire: new ModelBatch(cap, 'agents-d-fire', fireShape()),
    truck35: new ModelBatch(cap, 'agents-d-truck35', lightTruckShape(L(KIND.truck35))),
    tractor: new ModelBatch(cap, 'agents-d-tractor', tractorShape(L(KIND.tractor))),
    trailer: new ModelBatch(cap, 'agents-d-trailer', trailerShape(L(KIND.trailer))),
    sweeper: new ModelBatch(cap, 'agents-d-sweeper', sweeperShape(L(KIND.sweeper))),
    bus: new ModelBatch(cap, 'agents-d-bus', busShape(L(KIND.bus))),
    tram: new ModelBatch(cap, 'agents-d-tram', tramShape(L(KIND.tram))),
    t3: new ModelBatch(cap, 'agents-d-t3', t3Shape(L(KIND.tramT3))),
    tramTow: new ModelBatch(16, 'agents-d-tram-tow', recoveryTramShape(L(KIND.tramTow))),
    t52: new ModelBatch(cap, 'agents-d-t52', tram52Shape(L(KIND.tram52))),
    t6: new ModelBatch(cap, 'agents-d-t6', t6Shape(L(KIND.tramT6))),
    t14: new ModelBatch(cap, 'agents-d-t14', tram14Shape(L(KIND.tram14))),
    metro: new ModelBatch(cap, 'agents-d-metro', metroShape(L(KIND.metro))),
    train: new ModelBatch(cap, 'agents-d-train', trainShape(L(KIND.train))),
    funicular: new ModelBatch(cap, 'agents-d-funicular', funicularShape(L(KIND.funicular))),
    ferry: new ModelBatch(cap, 'agents-d-ferry', ferryShape(L(KIND.ferry))),
    sigCar: new ModelBatch(cap, 'agents-d-sig-car', carSignalShape(L(KIND.sigCarRed))),
    sigArrow: new ModelBatch(cap, 'agents-d-sig-arrow', arrowSignalShape(L(KIND.sigLeftRed))),
    sigTram: new ModelBatch(cap, 'agents-d-sig-tram', tramSignalShape(L(KIND.sigTramStop))),
    sigPed: new ModelBatch(cap, 'agents-d-sig-ped', pedSignalShape(L(KIND.sigPedRed))),
  } as Record<DetailKey, ModelBatch>;
  for (const k of CAR_BODIES)
    detail[carKey(k)] = new ModelBatch(
      isRareCar(k) || isFilmCar(k) ? 64 : cap,
      `agents-d-car${k}`,
      carBody(k),
    );
  const D = detail;
  const kindDetail: (ModelBatch | null)[] = [];
  const kindMask = new Float32Array(256);
  const set = (k: number, b: ModelBatch, mask = 0) => {
    kindDetail[k] = b;
    kindMask[k] = mask;
  };
  set(KIND.sigCarRed, D.sigCar, SIG_RED);
  set(KIND.sigCarAmber, D.sigCar, SIG_AMBER);
  set(KIND.sigCarGreen, D.sigCar, SIG_GREEN);
  [SIG_RED, SIG_AMBER, SIG_GREEN, 0].forEach((lit, i) => {
    set(KIND.sigLeftRed + i, D.sigArrow, SIG_LEFT | lit);
    set(KIND.sigRightRed + i, D.sigArrow, SIG_RIGHT | (lit << SIG_RIGHT_SHIFT));
  });
  set(KIND.sigTramStop, D.sigTram, SIG_STOP);
  set(KIND.sigTramGo, D.sigTram, SIG_GO);
  set(KIND.sigPedRed, D.sigPed, SIG_RED);
  set(KIND.sigPedGreen, D.sigPed, SIG_GO);
  set(KIND.sigCarDark, D.sigCar, 0);
  set(KIND.sigPedDark, D.sigPed, 0);
  for (const k of CAR_BODIES) set(k, D[carKey(k)]);
  set(KIND.car, D.car);
  set(KIND.taxi, D.car, OPT_TAXI);
  set(KIND.van, D.van);
  set(KIND.police, D.car, OPT_POLICE);
  set(KIND.ambulance, D.van, OPT_AMBULANCE);
  set(KIND.truck, D.rigid, OPT_CARGO);
  set(KIND.truck18, D.rigid, OPT_CARGO);
  set(KIND.garbage, D.rigid, OPT_COMPACTOR | OPT_BEACON);
  set(KIND.gritter, D.gritter, OPT_GRITTER | OPT_BLADE | OPT_BEACON);
  set(KIND.washer, D.rigid, OPT_WASHER | OPT_BEACON);
  set(KIND.tow, D.rigid, OPT_FLATBED | OPT_BEACON);
  set(KIND.fireEngine, D.fire, OPT_TANK);
  set(KIND.ladder, D.fire, OPT_LADDER);
  set(KIND.ladderUp, D.fire); // (its raised ladder: render/fx/ladder-layer.ts)
  set(KIND.truck35, D.truck35);
  set(KIND.tractor, D.tractor);
  set(KIND.trailer, D.trailer);
  set(KIND.sweeper, D.sweeper);
  set(KIND.bus, D.bus);
  set(KIND.trolleybus, D.bus, OPT_POLES);
  set(KIND.tram, D.tram, OPT_PANTO | BODY_BOTH);
  set(KIND.tramHead, D.tram, OPT_CAB_FRONT | OPT_BODY_REAR);
  set(KIND.tramTail, D.tram, OPT_CAB_REAR | OPT_BODY_FRONT);
  set(KIND.tramT3, D.t3, OPT_CAB_FRONT | OPT_CAB_REAR | OPT_PANTO);
  set(KIND.tramTow, D.tramTow, OPT_CAB_FRONT | OPT_CAB_REAR | OPT_PANTO);
  set(KIND.tram52Head, D.t52, OPT_CAB_FRONT | OPT_PANTO | OPT_BODY_REAR);
  set(KIND.tram52, D.t52, BODY_BOTH);
  set(KIND.tram52Tail, D.t52, OPT_CAB_REAR | OPT_BODY_FRONT);
  set(KIND.tramT6, D.t6, OPT_CAB_FRONT | OPT_CAB_REAR | OPT_PANTO);
  set(KIND.tram14Head, D.t14, OPT_CAB_FRONT | OPT_BODY_REAR);
  set(KIND.tram14, D.t14, BODY_BOTH);
  set(KIND.tram14Tail, D.t14, OPT_CAB_REAR | OPT_BODY_FRONT | OPT_PANTO);
  set(KIND.train, D.train, OPT_PANTO | BODY_BOTH);
  set(KIND.trainHead, D.train, OPT_CAB_FRONT | OPT_BODY_REAR);
  set(KIND.trainTail, D.train, OPT_CAB_REAR | OPT_BODY_FRONT);
  set(KIND.metro, D.metro, OPT_CAB_FRONT | OPT_CAB_REAR);
  for (let line = 0; line < 3; line++) {
    set(KIND.metroA + 3 * line, D.metro, OPT_CAB_FRONT | OPT_BODY_REAR);
    set(KIND.metroA + 3 * line + 1, D.metro, BODY_BOTH);
    set(KIND.metroA + 3 * line + 2, D.metro, OPT_CAB_REAR | OPT_BODY_FRONT);
  }
  set(KIND.funicular, D.funicular, OPT_CAB_FRONT | OPT_CAB_REAR);
  set(KIND.ferry, D.ferry);
  return { detail, kindDetail, kindMask };
}
