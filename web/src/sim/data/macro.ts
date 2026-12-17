// macro_flows.bin.gz decoder (docs/schemas.md, "Simulation globals"): hourly flow (veh/h) and speed
// (km/h) per directed link from 11_demand_assignment (an estimate calibrated to TSK counts). Link order
// is traffic/links.ts: 2e from → to, 2e + 1 to → from.
import { decodeContainer } from '../../data/decode';
import type { MacroFlows } from '../traffic/demand';

export function decodeMacro(buf: ArrayBuffer, links: number): MacroFlows {
  const c = decodeContainer(buf);
  if (c.kind !== 4) throw new Error(`macro_flows.bin: kind ${c.kind}`);
  const meta = c.sections.get(0)?.[0] as Int32Array | undefined;
  if (!meta || meta[0] !== 1) throw new Error(`macro_flows.bin: version ${meta?.[0]}`);
  if (meta[1] !== links || meta[2] !== 24)
    throw new Error(`macro_flows.bin: ${meta[1]} links × ${meta[2]} h, network has ${links}`);
  const [flow, speed] = (c.sections.get(1) ?? []) as [Uint16Array, Uint8Array];
  if (!flow || !speed || flow.length !== links * 24 || speed.length !== links * 24)
    throw new Error('macro_flows.bin: bad flow section');
  // section 2 (optional): lorry share per link in per mille of its daily flow (heavy-vehicle class)
  const heavy = c.sections.get(2)?.[0] as Uint8Array | undefined;
  return { flow, speed, n: links, heavy: heavy && heavy.length === links ? heavy : undefined };
}
