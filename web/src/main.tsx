import { render } from 'preact';
import { signal } from '@preact/signals';
import './styles.css';
import { createScene } from './render/scene';
import { App } from './ui/App';
import { lang } from './i18n';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
document.documentElement.lang = lang.value;

const scene = createScene(canvas);
const now = signal(new Date());
const sun = signal(scene.setTime(now.value));

// Real-time clock for M0; the simulation clock (game time, speeds) arrives in M2/M4.
setInterval(() => {
  now.value = new Date();
  sun.value = scene.setTime(now.value);
}, 1000);

render(<App now={now} sun={sun} />, uiRoot);
