import { useEffect, useState } from 'preact/hooks';

/** Renders the component again every `ms`: for what it reads off the running app. A child needs its own:
 * @preact/signals does not render a child again whose props are the same. Returns "render now". */
export function useTick(ms = 500): () => void {
  const [, set] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => set((n) => n + 1), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return () => set((n) => n + 1);
}
