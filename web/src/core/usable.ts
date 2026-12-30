/** Done once the first picture of the city stands: what nobody needs earlier is loaded only then (first visit < 10 MB). */
let done: () => void = () => {};
export const usable = new Promise<void>((ok) => (done = ok));
export const cityUsable = (): void => done();
