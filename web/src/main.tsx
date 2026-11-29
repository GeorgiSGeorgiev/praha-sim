import { render } from 'preact';
import { signal } from '@preact/signals';
import './styles.css';
import { App, type AppState } from './ui/App';
import { lang } from './i18n';
import { Catalog } from './data/catalog';
import { chooseTier } from './core/tier';
import { parseUrlState } from './core/url-state';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
document.documentElement.lang = lang.value;

const url = parseUrlState(window.location.search);
const tier = chooseTier(
  url.tier,
  localStorage.getItem('tier'),
  navigator.hardwareConcurrency || 4,
  /Mobi|Android/i.test(navigator.userAgent),
);
const state = signal<AppState>({ phase: 'loading', app: null, index: null, error: null });
render(<App state={state} tier={tier} />, uiRoot);

async function start(): Promise<void> {
  const catalog = new Catalog('data/');
  let index;
  try {
    index = await catalog.load();
  } catch (err) {
    state.value = { phase: 'nodata', app: null, index: null, error: String(err) };
    return;
  }
  // Three.js and the renderer arrive in their own chunk once the shell is on screen.
  const { createApp } = await import('./render/app');
  const app = createApp(canvas, catalog, tier, url);
  state.value = { phase: 'running', app, index, error: null, catalog };
  // read-only hooks for the e2e and perf scripts
  (window as unknown as { __praha: unknown }).__praha = {
    ready: () => app.isReady(),
    stats: () => app.stats(),
    state: () => app.state(),
    tier: tier.name,
  };
}

void start();
