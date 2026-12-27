// The light and the air of each film set: what one sees before one sees who is there.
export interface Mood {
  /** What falls or hangs in the air. */
  air: 'fog' | 'mist' | 'snow' | 'rain' | 'dust' | null;
  /** The light of the crew's lamps, and the colour that lies on the ground round the scene. */
  lamp: number;
  floor: number;
  /** Two colours of light that come from its large thing. */
  glow: [number, number];
  /** What the extras wear that walk about. */
  extras: string;
}

const m = (air: Mood['air'], lamp: number, floor: number, a: number, b: number, extras: string): Mood => ({ air, lamp, floor, glow: [a, b], extras }); // prettier-ignore

export const MOODS: Record<string, Mood> = {
  stairs: m('fog', 0x9cc4ff, 0x3f74d8, 0xffb860, 0x86b2ff, 'darkcoat'),
  oakgate: m('fog', 0x9cc4ff, 0x3f74d8, 0xffb860, 0x86b2ff, 'policeman'),
  slatgate: m('fog', 0x9cc4ff, 0x3f74d8, 0x86b2ff, 0x5a8cf0, 'darkcoat'),
  wave: m(null, 0xffe2b0, 0x2a7ac8, 0x2fb4e0, 0xffb860, 'suit'),
  bridge: m('fog', 0x9cc4ff, 0x3f74d8, 0x86b2ff, 0x5a8cf0, 'darkcoat'),
  carfire: m('fog', 0x9cc4ff, 0x3f74d8, 0xff8a30, 0x86b2ff, 'policeman'),
  dryden: m('mist', 0xffffff, 0xbfc6d0, 0xffffff, 0xd6dbe2, 'winterfolk'),
  miami: m(null, 0xffd8a0, 0x3f78d8, 0xff9a4a, 0x5a8cf0, 'summer'),
  library: m(null, 0xf4f8ff, 0xffe0b0, 0xf4f8ff, 0xffe0b0, 'greysuit'),
  museum: m(null, 0xf4f8ff, 0xffd8a0, 0xffd8a0, 0xf4f8ff, 'suit'),
  bench: m('snow', 0xcfe0ff, 0x7f9fd8, 0xaec8ff, 0xffe0b0, 'policeman'),
  arrival: m('snow', 0x9cc4ff, 0x3f74d8, 0x4f86e8, 0xffb860, 'winterfolk'),
  bank: m('snow', 0xf4f8ff, 0xbcd0ea, 0xdfeaff, 0xffe2b0, 'winterfolk'),
  consulate: m('snow', 0xf4f8ff, 0xbcd0ea, 0xffe2b0, 0xdfeaff, 'fur'),
  redcar: m('snow', 0xf4f8ff, 0xbcd0ea, 0xffd8a0, 0xdfeaff, 'ochre'),
  tray: m(null, 0xfff0d0, 0xffd890, 0xffe6b8, 0xffe6b8, 'thug'),
  lookout: m(null, 0xfff6e6, 0xd8e4f0, 0xd8e4f0, 0xffe6b8, 'soldier'),
  door: m('mist', 0xbfd4ff, 0x3a5a9c, 0xff2a22, 0xffc060, 'winterfolk'),
  newyork: m('mist', 0xa8e0ea, 0x1f7f90, 0x2c8c9c, 0xff2a22, 'carrier'),
  swan: m(null, 0xcfe0ff, 0x2f6fd0, 0x4fa8ff, 0xff4a2a, 'winterfolk'),
  neonstreet: m('rain', 0xff70c0, 0xff2f8f, 0x36e6ff, 0xff2f8f, 'umbrella'),
  station: m('rain', 0xffb060, 0xffa02e, 0xffa02e, 0x36e6ff, 'umbrella'),
};
