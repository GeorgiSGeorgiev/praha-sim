// The streets and their hourly traffic for the lenses (traffic, air, noise), loaded once, on first use. The
// changes of the finished construction projects lie over them, as in the simulation (project-flows.ts).
import { fetchBinary, fetchJson } from '../data/decode';
import { decodeMacro } from '../sim/data/macro';
import { decodeNetwork, type NetworkData } from '../sim/data/network';
import type { MacroFlows } from '../sim/traffic/demand';
import { ProjectFlows, type ProjectFlowsFile } from '../sim/traffic/project-flows';

export class CityFlows {
  net: NetworkData | null = null;
  macro: MacroFlows | null = null;
  /** Counts the changes of the flows. */
  rev = 0;
  private changes: ProjectFlows | null = null;
  private done: readonly string[] = [];
  private loading: Promise<void> | null = null;

  constructor(private readonly urls: { network?: string; macro?: string; projectFlows?: string }) {}

  /** The projects finished now. */
  finished(done: readonly string[]): void {
    this.done = done;
    if (!this.changes) return;
    this.changes.apply(done);
    this.rev++;
  }

  load(): Promise<void> {
    return (this.loading ??= this.fetch());
  }

  private async fetch(): Promise<void> {
    const { network, macro, projectFlows } = this.urls;
    if (!network) return;
    try {
      const net = decodeNetwork(await fetchBinary(network));
      if (macro) this.macro = decodeMacro(await fetchBinary(macro), 2 * net.edgeFrom.length);
      if (this.macro && projectFlows) {
        this.changes = new ProjectFlows(this.macro, await fetchJson<ProjectFlowsFile>(projectFlows));
        this.finished(this.done);
      }
      this.net = net;
    } catch (err) {
      console.warn('streets and traffic for the lenses not loaded', err);
    }
  }
}
