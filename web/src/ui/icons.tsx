// Line icons of the UI shell (our own simple paths, 24×24, drawn in the text colour). Decorative:
// every button that shows one also has a text label or an aria-label.
const PATHS = {
  lenses: 'M12 3 2 8l10 5 10-5-10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  disasters: 'M12 3 2 21h20L12 3zM12 10v5M12 18v.5',
  fairs: 'M3 10l2-6h14l2 6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M5 13v8h14v-8M5 17h14',
  projects: 'M4 21h16M8 21V3M5 21l3-4 3 4M8 5h13M8 3 4 5h4M8 3l9 2M18 5v5M16 10h4v3h-4z',
  collection: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 3 1-6.2L3 9.7l6.2-.9z',
  feed: 'M4 4h16v12H10l-5 4v-4H4zM8 8h8M8 12h5',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 21 21',
  gear: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1',
  sound: 'M4 9.5v5h4l5 4v-13l-5 4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  muted: 'M4 9.5v5h4l5 4v-13l-5 4H4zM16 9.5l5 5M21 9.5l-5 5',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  fire: 'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 2-8 2 1 3 3 3 5 1.5-1.5 2-5 1-9z',
  flood: 'M2 9c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0M2 15c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0',
  outage: 'M13 2 4 14h7l-1 8 9-12h-7l1-8z',
  tram: 'M7 5h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM5 11h14M9 17l-2 4M15 17l2 4M12 5V2M9 2h6',
  waterMain: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z',
  crash: 'M5 13l2-5h10l2 5M4 13h16v4H4zM7 17v2M17 17v2M3 4l3 3M21 4l-3 3',
  marathon: 'M5 21V4M5 4h11l-2 4 2 4H5',
  demonstration: 'M3 10v4h3l7 4V6l-7 4H3zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11',
  film: 'M3 9h18v11H3zM3 9l1-4 17-2v3L3 9M8 4.6l2 3.6M13 4l2 3.4',
  chase:
    'M3 16v-3l3-1 2-4h7l3 4 3 1v3h-2M9 16h6M5.5 16a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0M15.5 16a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0',
  event: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v6M12 16v.5',
  flyover: 'M3 15c4-1 7-4 9-9 2 5 5 8 9 9-4 0-7 1-9 3-2-2-5-3-9-3zM4 21h16',
  follow:
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 1v4M12 19v4M1 12h4M19 12h4',
  close: 'M6 6l12 12M18 6 6 18',
  chevron: 'M6 9l6 6 6-6',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5V8',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      class="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
