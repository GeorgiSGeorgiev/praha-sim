// The light and the air of each film set: what one sees before one sees who is there.
export interface Mood {
  /** What falls or hangs in the air. */
  air: 'fog' | 'snow' | 'rain' | 'dust' | null;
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
  bridge: m('fog', 0x9cc4ff, 0x3f74d8, 0x86b2ff, 0x5a8cf0, 'darkcoat'),
  carfire: m('fog', 0x9cc4ff, 0x3f74d8, 0xff8a30, 0x86b2ff, 'policeman'),
  aquarium: m(null, 0xffe2b0, 0x2a9ac8, 0x2fb4e0, 0x58d0f0, 'suit'),
  office: m('snow', 0xffffff, 0xbfc6d0, 0xffffff, 0xd6dbe2, 'greysuit'),
  bodies: m(null, 0xffe0c0, 0xc83a20, 0xff5a3a, 0xff8a5a, 'summer'),
  miami: m(null, 0xffe6c0, 0xff5fae, 0xff5fae, 0x43f0e6, 'summer'),
  wall: m('snow', 0xf4f8ff, 0xbcd0ea, 0xdfeaff, 0xffe2b0, 'policeman'),
  bench: m('snow', 0xcfe0ff, 0x7f9fd8, 0xaec8ff, 0xffe0b0, 'policeman'),
  redcar: m('snow', 0xf4f8ff, 0xbcd0ea, 0xffd8a0, 0xdfeaff, 'ochre'),
  sniper: m(null, 0xffe6b8, 0xffb850, 0xffcf80, 0xffb850, 'waiter'),
  tray: m(null, 0xfff0d0, 0xffd890, 0xffe6b8, 0xffe6b8, 'thug'),
  club: m('dust', 0xff5a5a, 0xc81428, 0xff2020, 0xa030ff, 'rocker'),
  door: m(null, 0xffe0a8, 0xffb04a, 0xffc060, 0xffd890, 'guest'),
  hotel: m(null, 0xffe0a8, 0xffa840, 0xffc060, 0xffe0a0, 'guest'),
  gunshop: m('dust', 0xffdca0, 0xff9a40, 0xffc070, 0xff8a40, 'cultist'),
  neonstreet: m('rain', 0xff70c0, 0xff2f8f, 0x36e6ff, 0xff2f8f, 'umbrella'),
  station: m('rain', 0xffb060, 0xffa02e, 0xffa02e, 0x36e6ff, 'umbrella'),
};
