// The colours and special features of every species of the zoo that is drawn, by its id in zoo_species.yaml.
import { COAT, type Look } from './coats';

const f = COAT;
const coat = (back: number, belly: number, legs = back, face = back, odd = back, horn = 0x3f352b) => ({ back, belly, legs, face, odd, horn }); // prettier-ignore

export const MAMMALS: Record<string, Look> = {
  'slon-indicky': { c: coat(0x7d7570, 0x857b74, 0x746c67, 0xa08a80, 0x4a4340), coat: [f.skin, 0x5d5652, 0.2], male: { q: { tusks: true } } }, // prettier-ignore
  'zirafa-nubijska': { c: coat(0xe8d5b0, 0xefe4cc, 0xeee4d0, 0xd9c199, 0x6b4a2e, 0x3b2c20), coat: [f.giraffe, 0x8a5227, 0.42] }, // prettier-ignore
  'hroch-obojzivelny': {
    c: coat(0x75635f, 0xb08a80, 0x6d5b57, 0x8f746e, 0x6d5b57),
    coat: [f.skin, 0x574846, 0.25],
  },
  'medved-ledni': { c: coat(0xf0ead8, 0xe9e0c8, 0xeee6d0, 0xe6dcc6), coat: [f.fur, 0xcdbf9d, 0.09] },
  // hoofed animals of the savanna and the mountains
  'primorozec-beisa': { c: coat(0xb79f84, 0xf0e9dc, 0xeae2d4, 0xf0ebe2, 0x1e1916, 0x231d19), q: { horns: 'straight', horn: 0.72, tail: [0.45, 0.02, 0.028, 1.45] }, coat: [f.belt, 0x1e1916, 0.3] }, // prettier-ignore
  'antilopa-vrana': { c: coat(0x6d4630, 0xefe8dc, 0x4b3325, 0xeee4d4, 0x2a1d17), q: { horns: 'back', horn: 0.62, mane: 'erect', nb: 0.2 }, male: { c: { back: 0x241c1a, legs: 0x221a18 }, q: { horn: 0.85 } } }, // prettier-ignore
  'buvolec-belocely': { c: coat(0x7c4a30, 0xefe6da, 0xe7ddd0, 0xf6f2ea, 0x4a2f22), q: { horns: 'lyre', horn: 0.38, hump: 0.03, rump: 0.92 } }, // prettier-ignore
  'antilopa-losi': { c: coat(0xbd9468, 0xc7a47c, 0xb08a60, 0x9d7851, 0x4b3524), q: { horns: 'straight', horn: 0.42, nb: 0.23, hump: 0.04, mane: 'beard' }, coat: [f.whiteLines, 0xdcc6a4, 0.2] }, // prettier-ignore
  'voduska-cervena': { c: coat(0xb87442, 0xf1e9dc, 0x5b3a26, 0xc79468, 0x2a2019), q: { rump: 1.04 }, male: { q: { horns: 'lyre', horn: 0.7 } } }, // prettier-ignore
  'voduska-abok': { c: coat(0xb3793f, 0xf0e8da, 0xa86f3b, 0xc3935e), q: { rump: 1.03 }, male: { c: { back: 0x3b2a22, belly: 0xe9e0d2, legs: 0x33251f, odd: 0xf2ece0 }, q: { horns: 'lyre', horn: 0.75, mane: 'erect' } } }, // prettier-ignore
  'gazela-dama-tmava': { c: coat(0xa85a30, 0xf5f1e8, 0xf0e8da, 0xf5f1e8, 0xe9dfd0), q: { nl: 0.55, horns: 'lyre', horn: 0.28, lb: 0.022 } }, // prettier-ignore
  'bongo-horsky': { c: coat(0xa64a25, 0x4a2b20, 0x3a2520, 0x35211b, 0x2a1c18, 0x5b4632), q: { horns: 'lyre', horn: 0.5, ear: [0.2, 0.08, 0.8], rump: 1.02 }, coat: [f.whiteLines, 0xf3ebdc, 0.13] }, // prettier-ignore
  'sitatunga-zapadoafricka': { c: coat(0x9a5a34, 0xc9a183, 0x7c4c30, 0x7d5138), q: { rump: 1.06 }, coat: [f.whiteLines, 0xdcc4a8, 0.15], male: { c: { back: 0x5a4433, belly: 0x6d5543, legs: 0x4b392c }, q: { horns: 'spiral', horn: 0.6 } } }, // prettier-ignore
  adax: {
    c: coat(0xe9e1d2, 0xf6f2ea, 0xf3ede2, 0x6c584a, 0x6b5442, 0x5b4c3c),
    q: { horns: 'spiral', horn: 0.75 },
  },
  'dikdik-kirkuv': { c: coat(0x957f68, 0xe5dccd, 0xb7916a, 0xa77b52), q: { nl: 0.4, hl: 0.36, ear: [0.2, 0.07, 0.6], lb: 0.022, tail: [0.08, 0.02, 0.015, 1] }, male: { q: { horns: 'short', horn: 0.16 } } }, // prettier-ignore
  'jelen-barmsky': { c: coat(0xa5703f, 0xe0cba9, 0xa8794c, 0x9b704a), male: { c: { back: 0x7a5232 }, q: { horn: 0.85 } }, q: {} }, // prettier-ignore
  'sambar-ostrovni': { c: coat(0x7e634b, 0xa99077, 0x745a44, 0x6f5743), male: { q: { horn: 0.72 } } },
  sob: { c: coat(0x7d6c5c, 0xd9d0c2, 0x5d5046, 0x6d5e51, 0xe9e2d6), q: { bh: 0.5, nb: 0.21, horn: 0.6, ear: [0.1, 0.04, 0.9], lb: 0.033, ft: 0.042 }, male: { q: { horn: 0.95 } } }, // prettier-ignore
  los: { c: coat(0x4c3a2c, 0x5b4838, 0x9d9080, 0x5b4838) },
  'paovce-hrivnata': { c: coat(0xb78c5c, 0xd5bb94, 0xb08557, 0xb58d61, 0xc7a273, 0x6b5639), q: { mane: 'chest', horns: 'curl', horn: 0.42 } }, // prettier-ignore
  'kozorozec-kavkazsky': {
    c: coat(0x8d6e4b, 0xcab491, 0x5b4633, 0x7d6143, 0x4b3826, 0x433527),
    q: { horn: 0.8 },
  },
  'tahr-himalajsky': {
    c: coat(0x6d4e36, 0x8b6a4c, 0x3f2f25, 0x4b382b, 0x94704d),
    q: { mane: 'chest', horn: 0.34 },
  },
  'nahur-modry': {
    c: coat(0x8a8276, 0xefe9de, 0x3a342e, 0x6d665c, 0x2b2622),
    q: { horns: 'curl', horn: 0.42 },
  },
  'goral-secuansky': {
    c: coat(0x7d6b58, 0xb8a68e, 0xa98a62, 0x7a6552, 0x2b2420),
    q: { horns: 'short', horn: 0.2 },
  },
  'koza-domaci': { c: coat(0xe6ddcc, 0xf0ebe0, 0xd9cfbd, 0xd9cbb5), q: { horn: 0.36, mane: 'beard' }, coat: [f.patches, 0x5a4030, 0.28] }, // prettier-ignore
  'ovce-domaci': {
    c: coat(0xcfc3aa, 0xc2b59b, 0x3b342d, 0x37302a, 0xe2d8c2),
    coat: [f.wool, 0xb5a88e, 0.06],
  },
  'takin-indicky': {
    c: coat(0x7a5b36, 0x5b432a, 0x3c2e21, 0x33281f, 0x8d6c42, 0x2c2621),
    coat: [f.fur, 0x4b3823, 0.12],
  },
  'kun-prevalskeho': {
    c: coat(0xc09461, 0xe8d9bb, 0x4a372a, 0xeadfc9, 0x35281f),
    coat: [f.fur, 0xa87f50, 0.12],
  },
  'zebra-grevyho': { c: coat(0xf4f1ea, 0xfaf8f3, 0xf4f1ea, 0x3a322c, 0x1b1817), q: { ear: [0.16, 0.055, 0.3], tail: [0.42, 0.022, 0.03, 1.4] }, coat: [f.zebra, 0x1d1a19, 0.055] }, // prettier-ignore
  'kiang-vychodni': { c: coat(0x9d5f38, 0xf1ebde, 0xefe7d8, 0xf1ebde, 0x33251c), q: { ear: [0.15, 0.04, 0.2], tail: [0.42, 0.022, 0.03, 1.4] } }, // prettier-ignore
  kulan: { c: coat(0xc79a69, 0xf3ece0, 0xefe5d4, 0xf0e8da, 0x4b3525), q: { ear: [0.17, 0.042, 0.2], tail: [0.42, 0.022, 0.03, 1.4] } }, // prettier-ignore
  'anoa-nizinny': { c: coat(0x3b2f29, 0x4a3b32, 0xcfc4b2, 0x35291f), q: { horns: 'straight', horn: 0.3, tail: [0.5, 0.025, 0.022, 1.5] } }, // prettier-ignore
  zebu: { c: coat(0xb9a88e, 0xd8cbb5, 0xa79679, 0x8a7a64, 0x4b4034, 0x4a4036), q: { hump: 0.12, horns: 'bovine', horn: 0.26 } }, // prettier-ignore
  bizon: { c: coat(0x7a5636, 0x4b3524, 0x33261d, 0x2b211b, 0x35271d), coat: [f.wool, 0x50382a, 0.1] },
  'zubr-evropsky': { c: coat(0x6d4a30, 0x553a28, 0x3c2b20, 0x3a2b21, 0x50382a), q: { hump: 0.05, rump: 0.88, nb: 0.23, ha: 0.8 }, coat: [f.fur, 0x4f3625, 0.1] }, // prettier-ignore
  'lama-guanako': { c: coat(0xb0794a, 0xf1eadd, 0xe5d8c4, 0x6d625a), coat: [f.wool, 0x9a683e, 0.07] },
  'lama-alpaka': { c: coat(0xe0d2b8, 0xd8c9ae, 0xd0c0a4, 0xc7b596), q: { w: 0.23, nb: 0.19, nt: 0.13, bh: 0.44, lb: 0.045 }, coat: [f.wool, 0xc4b494, 0.08] }, // prettier-ignore
  'velbloud-dvouhrby': {
    c: coat(0x9a6f45, 0x8a623d, 0xa67c50, 0x9a7650, 0x5c3f28),
    coat: [f.wool, 0x7d5836, 0.12],
  },
  'tapir-jihoamericky': { c: coat(0x57463a, 0x6b584a, 0x43362d, 0x6b5a4d, 0x43362d), q: { mane: 'erect' } },
  'tapir-cabrakovy': { c: coat(0x262322, 0x2a2625, 0x232020, 0x2c2827), coat: [f.saddle, 0xe6e2da, 0.3] },
  stetkoun: { c: coat(0xb05a2c, 0x8f4a28, 0x33241d, 0x2f2622, 0xf0e9dd), q: { ear: [0.26, 0.05, 1], mane: 'erect', bh: 0.42 } }, // prettier-ignore
  'pekari-wagneruv': { c: coat(0x6d6257, 0x7a6f63, 0x5a5047, 0x857a6d, 0xb9ad9b), q: { bh: 0.45, bl: 0.62, hl: 0.48 }, coat: [f.fur, 0x4b433b, 0.05] }, // prettier-ignore
  'prase-domaci': {
    c: coat(0xdba594, 0xe3b3a3, 0xd39c8b, 0xd99f90, 0xc98a7c),
    coat: [f.patches, 0x3a302c, 0.35],
  },
  // hunters
  'lev-indicky': { c: coat(0xb9945f, 0xdcc8a2, 0xb9945f, 0xdac8a6, 0x3a2a1e), q: { tail: [0.85, 0.03, 0.045, 1.1] }, male: { c: { odd: 0x6b4526, horn: 0xa67c48 }, q: { mane: 'lion' } } }, // prettier-ignore
  'tygr-malajsky': {
    c: coat(0xcb7a32, 0xf2e8d8, 0xd08a48, 0xf0e4d0, 0x2a1f19),
    coat: [f.tiger, 0x1e1613, 0.085],
  },
  'tygr-sumatersky': {
    c: coat(0xc06b28, 0xefe2cc, 0xc87a38, 0xeddcc4, 0x241a15),
    coat: [f.tiger, 0x1a1311, 0.07],
  },
  'tygr-ussurijsky': {
    c: coat(0xd09a58, 0xf6f0e4, 0xdcaf76, 0xf3ebdc, 0x33271f),
    coat: [f.tiger, 0x3a2a20, 0.11],
  },
  'levhart-mandzusky': {
    c: coat(0xdcb87c, 0xf4ecdc, 0xe2c79a, 0xeee0c4, 0x2a211b),
    coat: [f.rosettes, 0x2a1f18, 0.115],
  },
  gepard: { c: coat(0xd9b06f, 0xf3ead8, 0xdcb880, 0xeadcc0, 0xf0e6d4), coat: [f.spots, 0x201813, 0.062] },
  manul: { c: coat(0xa3988a, 0xcfc5b5, 0x9a8f80, 0xd8cfc0, 0x3a332d), q: { bh: 0.36, w: 0.3 }, coat: [f.fur, 0x7d7265, 0.03] }, // prettier-ignore
  'kocka-rybarska': { c: coat(0x8d8068, 0xcfc4ac, 0x877a63, 0xbfb299, 0x3a322a), q: { tail: [0.5, 0.06, 0.05, 0.7] }, coat: [f.spots, 0x2f2720, 0.05] }, // prettier-ignore
  'vlk-eurasijsky': {
    c: coat(0x857868, 0xcdc1ad, 0xb09d84, 0xd5cab8, 0x3b332c),
    coat: [f.fur, 0x5a4f44, 0.08],
  },
  'vlk-hrivnaty': { c: coat(0xc07238, 0xc98a52, 0x1e1816, 0xe9dfd0, 0xf2ebe0), q: { bh: 0.66, ear: [0.22, 0.07, 0.35], lb: 0.026, mane: 'erect' } }, // prettier-ignore
  'pes-pralesni': { c: coat(0x6d4e38, 0x3a2b22, 0x2b211b, 0x7a5a42, 0x2f241d), q: { bh: 0.38, w: 0.24, ear: [0.12, 0.06, 0.6], tail: [0.4, 0.06, 0.05, 0.8] } }, // prettier-ignore
  'pes-usaty': { c: coat(0x9d8f7a, 0xd8ccb5, 0x241f1c, 0x2a2420, 0x241f1c), q: { ear: [0.36, 0.13, 0.4], tail: [0.8, 0.09, 0.07, 0.7] } }, // prettier-ignore
  fenek: { c: coat(0xdfc194, 0xf6efe0, 0xe8d3ae, 0xf4ebda, 0x3a2f27), q: { ear: [0.52, 0.17, 0.5], hl: 0.42, tail: [0.95, 0.1, 0.08, 0.5] } }, // prettier-ignore
  'hyena-cabrakova': {
    c: coat(0x4a382c, 0x5a463a, 0xb09a7e, 0x35291f, 0xc7ae88),
    coat: [f.fur, 0x2f241d, 0.07],
  },
  // smaller ones
  'nosal-belohuby': {
    c: coat(0x6d5139, 0x9a7c5d, 0x3b2e25, 0xe5dac8, 0x3b2e25),
    coat: [f.rings, 0x3b2e25, 0.09],
  },
  'vombat-obecny': { c: coat(0x6b5b4b, 0x7a6957, 0x54483c, 0x5a4d41), coat: [f.fur, 0x4b4035, 0.04] },
  'dabel-medvedovity': {
    c: coat(0x231e1c, 0x2a2421, 0x231e1c, 0x3a2c2a, 0x231e1c),
    coat: [f.fur, 0x15110f, 0.04],
  },
  'vydra-severoamericka': { c: coat(0x4a3628, 0x8f7a62, 0x3f2e23, 0x9a8871) },
  tayra: { c: coat(0x3a2b22, 0x3f2f26, 0x2b211b, 0xa38f76, 0x2a201a), q: { nt: 0.17 } },
  surikata: { c: coat(0xb39a77, 0xdccfb5, 0xc0a987, 0xe3d9c6, 0x2a221d) },
  'hrabac-kapsky': { c: coat(0xa08a72, 0xb39d86, 0x6d5a4a, 0xb59a88, 0xb08e80) },
  medojed: { c: coat(0xc9c4b8, 0x1f1b1a, 0x1f1b1a, 0x1f1b1a, 0x4a4541) },
  'mangusta-lisci': { c: coat(0xb98a4f, 0xd9bd92, 0xb98a4f, 0xc79f6c, 0xf0e8da) },
  'daman-stepni': { c: coat(0x8a7a66, 0xe3d9c7, 0x7d6e5b, 0x6d5f4f), q: { tail: [0, 0, 0, 0], hl: 0.48 } },
  'veverka-kapska': {
    c: coat(0xa98a66, 0xeee6d8, 0xb79a78, 0xd9c9b0, 0x5a4a3c),
    q: { tail: [1.7, 0.16, 0.14, -0.7] },
  },
  'psoun-preriovy': { c: coat(0xb79570, 0xe0cfb2, 0xb3936f, 0xc8ab88, 0x2a211c) },
  'sysel-obecny': { c: coat(0x9a8462, 0xd5c39c, 0xa58e6a, 0xb39d79) },
  'dikobraz-jihoafricky': { c: coat(0x2f2724, 0x3a302c, 0x241e1c, 0x3f3530, 0xe9e2d4) },
  'dikobraz-srstnatonosy': { c: coat(0x33291f, 0x3b2f28, 0x261f1b, 0x40352e, 0xede6d8) },
  'urzon-kanadsky': { c: coat(0x3f342b, 0x4a3d32, 0x2f2620, 0x4a3d33, 0xc9b98f), q: { bh: 0.24 }, coat: [f.fur, 0x8f7d58, 0.05] }, // prettier-ignore
  'panda-cervena': {
    c: coat(0xa8522a, 0x241a17, 0x241a17, 0xf3ebe0, 0xf3ebe0),
    coat: [f.rings, 0xd99a62, 0.1],
  },
  kapybara: { c: coat(0x7d5a3b, 0x92704f, 0x6d4e35, 0x5f4633), coat: [f.fur, 0x60452e, 0.05] },
  'mravenecnik-velky': {
    c: coat(0x4b4139, 0x3a312b, 0xcfc6b6, 0x857a6d, 0x3a302a),
    coat: [f.belt, 0x1e1917, 0.3],
  },
  'luskoun-kratkoocasy': {
    c: coat(0x6b5a45, 0xb7a48c, 0x5f4f3d, 0xb59e86),
    coat: [f.scutes, 0x4a3d2e, 0.035],
  },
  // apes, monkeys and lemurs
  'gorila-nizinna': { c: coat(0x2b2725, 0x2d2826, 0x232020, 0x1c1918, 0x232020), coat: [f.fur, 0x1a1716, 0.06], male: { q: { hh: 0.42, w: 0.29, nb: 0.28 }, coat: [f.saddle, 0x8a8580, 0.24] } }, // prettier-ignore
  'orangutan-sumatersky': {
    c: coat(0xb0592a, 0xa04f26, 0xb0592a, 0x6d4a3c, 0xb8642f),
    coat: [f.fur, 0x8a421f, 0.08],
  },
  'gibon-stribrny': { c: coat(0x9d9c98, 0xa9a8a4, 0x8d8c88, 0x2b2927, 0x35322f) },
  'chapan-stredoamericky': { c: coat(0x8a5a38, 0xc9a37a, 0x2a211c, 0xd2ae90, 0x5a3c28), q: { bh: 0.55, w: 0.14, lb: 0.036 } }, // prettier-ignore
  'kotul-veverovity': {
    c: coat(0x8f8a5c, 0xeae4d2, 0xd99a3a, 0xf2ece0, 0x241e1a),
    q: { tail: [1.8, 0.04, 0.045, 0.6] },
  },
  'kockodan-brazzuv': { c: coat(0x6d7068, 0x35322f, 0x1f1c1b, 0xf1ede4, 0x1f1c1b), q: { tail: [1.4, 0.035, 0.03, -0.5], mane: 'beard' } }, // prettier-ignore
  guereza: { c: coat(0x211d1c, 0x24201f, 0x211d1c, 0x4a4543, 0xf4f0e8), q: { tail: [1.4, 0.04, 0.09, 1.2], mane: 'long' } }, // prettier-ignore
  'makak-magot': { c: coat(0xa38a62, 0xd9cbb0, 0x9a8361, 0xd0a68f), coat: [f.fur, 0x857049, 0.04] },
  'makak-vepri': { c: coat(0x7d6b4f, 0xcfc0a3, 0x7a694f, 0xc79e86), q: { tail: [0.35, 0.025, 0.02, -0.8] } },
  'lemur-kata': {
    c: coat(0x8f8983, 0xeeeae2, 0xb5aea6, 0xf3f0ea, 0x1f1b1a),
    coat: [f.rings, 0x1c1918, 0.045],
  },
  'vari-belopasy': { c: coat(0x211d1c, 0x211d1c, 0xf3f0e9, 0x1b1817, 0x1f1b1a), q: { mane: 'long', tail: [1.5, 0.06, 0.055, 0.4] }, coat: [f.saddle, 0xf3f0e9, 0.12] }, // prettier-ignore
  // pouched animals
  'klokan-rudy': {
    c: coat(0x8f8a86, 0xe6e0d6, 0xb0a9a2, 0xcfc8be),
    male: { c: { back: 0xa9603a, belly: 0xe9ddca, legs: 0xb98a68 } },
  },
  'klokan-horsky-vychodni': {
    c: coat(0x8a7f78, 0xcfc6bc, 0x4a413b, 0x5a4f48),
    male: { c: { back: 0x4f4641 } },
  },
  'klokan-obrovsky': { c: coat(0x8a7c6c, 0xd5cbbd, 0x5a5047, 0x6d6155, 0x33291f) },
  'klokan-rudokrky': { c: coat(0x857566, 0xddd4c6, 0x3f352d, 0x5a4b3f, 0x2f2721) },
  // the sea, turtles and reptiles
  'lachtan-jihoafricky': { c: coat(0x5b4a3c, 0x7a6450, 0x2a221d, 0x6d5a49), coat: [f.skin, 0x3f332a, 0.1] },
  'zelva-obrovska': {
    c: coat(0x6b655a, 0x5f594f, 0x6b655a, 0x6b655a, 0x57524a),
    coat: [f.scutes, 0x35312c, 0.14],
  },
  'zelva-sloni': {
    c: coat(0x5f584c, 0x554f45, 0x5f584c, 0x7a7160, 0x443f37),
    coat: [f.scutes, 0x2b2723, 0.15],
  },
  'zelva-bahenni': { c: coat(0x33352a, 0xb7a55a, 0x3a3c2f, 0x4a4a34, 0x2b2d24), q: { bh: 0.15, w: 0.75 }, coat: [f.scutes, 0xc2b04a, 0.025] }, // prettier-ignore
  'varan-komodsky': { c: coat(0x57524a, 0x6d665b, 0x4f4a43, 0x5a5146), coat: [f.scales, 0x3a3630, 0.03] },
  'varan-salvadoriuv': { c: coat(0x2f3a2a, 0x8a9358, 0x2c3527, 0x33402d), coat: [f.scales, 0x9aa04a, 0.035] },
  'gavial-indicky': { c: coat(0x6d6a4b, 0xc9c09a, 0x625f43, 0x77734f), coat: [f.scales, 0x45432f, 0.06] },
  'velemlok-cinsky': { c: coat(0x4b3f33, 0x6d5c4c, 0x463a2f, 0x4b3f33), coat: [f.skin, 0x2b241d, 0.09] },
};

const p = (back: number, belly: number, wing: number, tip: number, neck: number, head: number, beak: number, legs: number, more = {}) => ({ back, belly, wing, tip, neck, head, beak, legs, ...more }); // prettier-ignore

export const PLUMAGES: Record<string, Look> = {
  'plamenak-kubansky': { p: p(0xf0705a, 0xf07a62, 0xee6248, 0xd8452f, 0xf26a52, 0xf27058, 0xf0c0a8, 0xe59a96, { point: 0x1d1817 }) }, // prettier-ignore
  'plamenak-chilsky': { p: p(0xf0b0a2, 0xf5c6ba, 0xeea396, 0xd8564a, 0xf2bcae, 0xf3c0b4, 0xf0e0d2, 0xa9a69c, { point: 0x1d1817 }) }, // prettier-ignore
  'plamenak-ruzovy': { p: p(0xf5d6cc, 0xf8e2da, 0xf2b8ac, 0xe0705f, 0xf7dcd3, 0xf7ded6, 0xf0a59c, 0xe89a94, { point: 0x1d1817 }) }, // prettier-ignore
  'tucnak-humboldtuv': { p: p(0x262a2f, 0xf4f1ea, 0x262a2f, 0x262a2f, 0x262a2f, 0x2a2e33, 0x2a2624, 0x2b2726, { point: 0xb9a9a0 }) }, // prettier-ignore
  'pstros-dvouprsty': { p: p(0x7d6d60, 0x857567, 0x857567, 0xb5a898, 0xb39d8a, 0xb5a08d, 0xa38f7c, 0xb59c88, { tail: 0xcabfae }), male: { p: { back: 0x1d1a19, belly: 0x1f1b1a, wing: 0x1d1a19, tip: 0xf3f0e8, tail: 0xefe9dc } } }, // prettier-ignore
  'kasuar-prilbovy': { p: p(0x1b1918, 0x1b1918, 0x1b1918, 0x1b1918, 0x2c62a8, 0x4a93b8, 0x2f2b29, 0x6d6a5c, { crest: 0x8a7a5c }), b: { crest: 'casque', nl: 0.36, nt: 0.035, leg: 0.42, wide: 0.62, deep: 0.66 }, coat: [f.fur, 0x0e0d0d, 0.07] }, // prettier-ignore
  'emu-hnedy': { p: p(0x5d4f42, 0x7a6b5b, 0x5d4f42, 0x5d4f42, 0x4a4f5a, 0x35363c, 0x35322f, 0x5a5046), b: { nl: 0.38, nt: 0.036, wide: 0.6, deep: 0.62 }, coat: [f.fur, 0x3a3129, 0.08] }, // prettier-ignore
  'pelikan-bily': { p: p(0xf3ede4, 0xf6f1ea, 0xf3ede4, 0x2a2726, 0xf3ede4, 0xf3ebe0, 0x9a93a3, 0xe0a07a, { crest: 0xf0c24a }) }, // prettier-ignore
  'pelikan-kaderavy': { p: p(0xe5e3dd, 0xeceae5, 0xe0ded8, 0x4a4745, 0xe5e3dd, 0xe5e3dd, 0x8d8a92, 0x6d6a6c, { crest: 0xe8923a }) }, // prettier-ignore
  'pelikan-skvrnozoby': { p: p(0xcfcac2, 0xe3dfd8, 0xc7c2ba, 0x4a4643, 0xd9d4cc, 0xd9d3ca, 0xe0b0a0, 0x35312f, { crest: 0xc7a6a8 }) }, // prettier-ignore
  'marabu-africky': { p: p(0x3f474d, 0xf1eee6, 0x3a4248, 0x2a2f33, 0xd99a8a, 0xc98a7c, 0xc2b7a0, 0x6d6a66), b: { nt: 0.03, hr: 0.045, bk: 0.27 } }, // prettier-ignore
  'nesyt-bily': { p: p(0xf5f1e8, 0xf6f2ea, 0xf5f1e8, 0x1f1c1b, 0xf5f1e8, 0xb5695c, 0xe9b04a, 0xb98a80), b: { beak: 'down', bk: 0.24 } }, // prettier-ignore
  'cap-cerny': { p: p(0x23262a, 0xf1eee6, 0x23262a, 0x1f2125, 0x23262a, 0x26292e, 0xb52f26, 0xb52f26) },
  'jerab-mandzusky': { p: p(0xf5f3ec, 0xf5f3ec, 0xf5f3ec, 0xf5f3ec, 0x24211f, 0xf3f0e8, 0x7d7a5c, 0x2c2927, { tail: 0x1d1a19 }) }, // prettier-ignore
  'jerab-bily': { p: p(0xf6f4ee, 0xf6f4ee, 0xf6f4ee, 0xf0ede5, 0xf6f4ee, 0xc2584a, 0xa65a4a, 0xc98a80) },
  'jerab-rajsky': { p: p(0x95a2ae, 0x9ca8b2, 0x8f9ca8, 0x35383c, 0x9ca8b2, 0xd8dade, 0xb08a6c, 0x2c2927, { tail: 0x35383c }) }, // prettier-ignore
  'kolpik-bily': { p: p(0xf6f3ea, 0xf6f3ea, 0xf6f3ea, 0xf6f3ea, 0xf5efdc, 0xf6f1e2, 0x2a2725, 0x2a2725, { point: 0xe9bd4a }), b: { beak: 'spoon', bk: 0.27, crest: 'tuft' } }, // prettier-ignore
  'ibis-skalni': { p: p(0x23262a, 0x262a2c, 0x2b3a36, 0x4a2f3f, 0x23262a, 0xb5695c, 0xb0483c, 0xa3564b), b: { crest: 'tuft' } }, // prettier-ignore
  'ibis-rudy': { p: p(0xd8301e, 0xdc3a26, 0xd8301e, 0x2a1f1d, 0xdc3421, 0xd83a28, 0x5a3a35, 0xd07a6c) },
  'ibis-hagedas': { p: p(0x7d7567, 0x857d70, 0x5a6a5a, 0x3f4742, 0x857d70, 0x857d70, 0x2f2b29, 0x5a4a45) },
  'hadilov-pisar': { p: p(0xaab0b4, 0xb7bcc0, 0xa5abb0, 0x1f1d1c, 0xb5babe, 0xe08a4a, 0xa9b0b5, 0xd9b5a5, { crest: 0x1f1d1c }), coat: [f.feathers, 0x8f959a, 0.06] }, // prettier-ignore
  'clunozobec-africky': { p: p(0x7d868c, 0x8d959a, 0x757e85, 0x5a6268, 0x828b91, 0x868f95, 0xc2ad86, 0x4b4a49, { point: 0x8a7a5c }) }, // prettier-ignore
  'pav-korunkaty': { p: p(0x8a7a62, 0xe0d8c8, 0x8a7a62, 0x5a4c3e, 0x3f6d55, 0xc7b9a0, 0x9a9080, 0x8a8070, { crest: 0x4a6a58 }), male: { p: { back: 0x2f6d6a, belly: 0x1f3f5a, wing: 0xb5a68c, tip: 0x8a5a35, neck: 0x1a49a8, head: 0x1f52b0, crest: 0x4a7a3f }, b: { train: true } }, coat: [f.feathers, 0x2a4a3a, 0.06] }, // prettier-ignore
  'sup-hnedy': { p: p(0x35281f, 0x3a2c23, 0x32261e, 0x241b16, 0x6d5f52, 0xb0a090, 0x6d6a72, 0xb9b0a4), coat: [f.feathers, 0x241b16, 0.09] }, // prettier-ignore
  'sup-kapucin': { p: p(0x55463a, 0x5f5044, 0x504236, 0x2f2620, 0xc79a90, 0xd0a396, 0x35302d, 0x8a8c94), coat: [f.feathers, 0x3a2f27, 0.07] }, // prettier-ignore
  'sup-mrchozravy': { p: p(0xe9e2d2, 0xf0eadc, 0xe5dcc9, 0x241f1d, 0xe9dcc0, 0xe8b13a, 0x6d5a4a, 0xd9b0a0) },
  'kondor-kralovsky': { p: p(0xe9dfd0, 0xf5f1e8, 0xe5dac8, 0x1f1b1a, 0x8a8a8c, 0xd9703a, 0xc7402f, 0xb5b0a8, { crest: 0xe08a2a }) }, // prettier-ignore
  'orlosup-bradaty': { p: p(0x4a4744, 0xd9954e, 0x3f3c3a, 0x2f2c2b, 0xe3b070, 0xf0e4cc, 0x6d6a68, 0x9a9aa0), b: { tail: [0.42, 0.4, 0.1], span: 2.4, nt: 0.09 } }, // prettier-ignore
  'orel-vychodni': { p: p(0x2f2723, 0x352c27, 0x2b2420, 0x241e1b, 0x3a302a, 0x3a302a, 0xe9ab2f, 0xe0a83a, { tail: 0xf3efe6 }), b: { bk: 0.16 }, coat: [f.feathers, 0x1f1916, 0.08] }, // prettier-ignore
  'orel-belohlavy': { p: p(0x3f3028, 0x45362d, 0x3a2c25, 0x2b211c, 0xf4f1ea, 0xf6f3ec, 0xe9b63a, 0xe5b440, { tail: 0xf4f1ea }), coat: [f.feathers, 0x2a201b, 0.08] }, // prettier-ignore
  'pustik-belavy': { p: p(0xb3a896, 0xd9d0c0, 0xa99d8a, 0x7d7262, 0xb3a896, 0xb8ad9b, 0xc7a94a, 0xb5a78f, { crest: 0xcfc7b8 }), coat: [f.feathers, 0x6d6152, 0.045] }, // prettier-ignore
  'pustik-brylaty': { p: p(0x3f3129, 0xd9b77a, 0x3a2c25, 0x5a4a3d, 0x3f3129, 0x35281f, 0xc7b584, 0xc7b08a, { crest: 0xefe6d0 }) }, // prettier-ignore
  'sova-palena': { p: p(0xc79a5c, 0xf5efe0, 0xc2955a, 0x9a8870, 0xc79a5c, 0xc99e62, 0xe3cfb0, 0xc9b9a0, { crest: 0xf7f3ea }), coat: [f.feathers, 0x8a8078, 0.03] }, // prettier-ignore
  'lori-horsky': { p: p(0x2f9a3a, 0xe0862a, 0x2f9a3a, 0x3a7a35, 0xc9c43a, 0x2f55b0, 0xe04a2a, 0x7d7a72) },
  'lori-cernohlavy': { p: p(0xc0282a, 0xc92f2c, 0x2f8a3a, 0x2f6a35, 0xc92f2c, 0x2b2430, 0xe88a2f, 0x55504a) },
  'ara-learuv': { p: p(0x2f55a8, 0x3a68b0, 0x2a4fa5, 0x243f8a, 0x4a78b5, 0x5583b8, 0x24211f, 0x3a3633), b: { tail: [0.6, 0.14, 0.05] } }, // prettier-ignore
  'ara-hyacintovy': { p: p(0x2340b0, 0x2a49b8, 0x203cab, 0x1f3388, 0x2848b8, 0x2b4cba, 0x211e1d, 0x35322f), b: { tail: [0.6, 0.14, 0.05] } }, // prettier-ignore
  'kakadu-palmovy': { p: p(0x35383c, 0x3a3d42, 0x33363a, 0x2b2d31, 0x35383c, 0x3a3d42, 0x26282b, 0x4b4d50, { crest: 0x35383c }), b: { crest: 'tuft' } }, // prettier-ignore
  'dvojzoborozec-indicky': { p: p(0x1f1c1b, 0xf0e9d8, 0x1f1c1b, 0xf0e4c0, 0xf0e2b8, 0x211d1c, 0xeac25a, 0x6d6a5c, { crest: 0xf0c24a, tail: 0xf1ebdc }) }, // prettier-ignore
  'dvojzoborozec-nosorozci': { p: p(0x1d1a19, 0xf0ebe0, 0x1d1a19, 0x1d1a19, 0x1d1a19, 0x1d1a19, 0xf0dfb0, 0x8a8a78, { crest: 0xdd5a26, tail: 0xf1ebe0 }) }, // prettier-ignore
  'sojkovec-dvoubarvy': {
    p: p(0x221f1e, 0x221f1e, 0x221f1e, 0x1d1a19, 0xf0ede6, 0xf3f0ea, 0x2a2725, 0x35322f),
  },
  'stehlik-obecny': { p: p(0xa98558, 0xeee6d8, 0x1f1c1b, 0xe8c02f, 0xe9e0d0, 0xc0301f, 0xe3cdb0, 0xc9a98f) },
  'dudek-chocholaty': { p: p(0xd9a070, 0xe5b88c, 0xf0ece2, 0x1f1c1b, 0xdca678, 0xdca678, 0x35302c, 0x6d6560, { crest: 0xd98f55, tail: 0x1f1c1b }), b: { beak: 'down', bk: 0.36, crest: 'fan', tilt: 0.35 }, coat: [f.tiger, 0x1f1c1b, 0.02] }, // prettier-ignore
  'kur-domaci': { p: p(0xa65f2f, 0x9a5a30, 0x8f4f28, 0x5a3a26, 0xb5763f, 0xb5743d, 0xd0b26a, 0xd8b04a, { crest: 0xc7301f, tail: 0x2a2f2a }) }, // prettier-ignore
  'krocan-domaci': { p: p(0x3a2f29, 0x40342d, 0x4a3b32, 0xb09a84, 0xb5564a, 0x9ab0c2, 0xc9b99a, 0xb07a6c, { crest: 0xc03a2f, tail: 0x5a4030 }), b: { deep: 0.72, wide: 0.66, tail: [0.42, 0.8, -0.8] }, coat: [f.feathers, 0x1f1916, 0.07] }, // prettier-ignore
  'berneska-velka': { p: p(0x7d6c59, 0xcdbfa9, 0x75644f, 0x4a3f35, 0x1f1c1b, 0x1f1c1b, 0x1d1a19, 0x26221f), coat: [f.feathers, 0x5a4d40, 0.06] }, // prettier-ignore
  'berneska-rudokrka': { p: p(0x1f1c1b, 0x211e1c, 0x1f1c1b, 0x1f1c1b, 0x9a3f28, 0x211d1c, 0x1d1a19, 0x26221f, { tail: 0xf0ede6 }), b: { nl: 0.34, bk: 0.08 } }, // prettier-ignore
  'husa-cisarska': { p: p(0x7d868d, 0x868f96, 0x7a838a, 0x5a6268, 0x33363a, 0xf3f0e8, 0xe0a59c, 0xe5a03a, { tail: 0xf3f0e8 }), coat: [f.feathers, 0x33383d, 0.05] }, // prettier-ignore
  'husa-domaci-labuti': { p: p(0x8a7a66, 0xe0d6c4, 0x857560, 0x5f5346, 0xe3d5bd, 0x6d553f, 0x2a2624, 0xd98a3a), coat: [f.feathers, 0xb5a68f, 0.07] }, // prettier-ignore
  'caja-obojkova': { p: p(0x7d7d78, 0x8a8a84, 0x74746f, 0x3a3937, 0x8f8f89, 0x9a9a94, 0x55504b, 0xd9705a), b: { leg: 0.32, beak: 'cone', bk: 0.06, hr: 0.055 } }, // prettier-ignore
  'kachyne-parnikova': { p: p(0x7a7d80, 0xeeebe4, 0x74777a, 0x5f6265, 0x8a8d90, 0x92959a, 0xe5932f, 0xe5a040), coat: [f.feathers, 0x55585b, 0.05] }, // prettier-ignore
  'kachnicka-karolinska': { p: p(0x7d7265, 0xefeae0, 0x6d665c, 0x3a4a5a, 0x8a7d70, 0x8a8178, 0x7d7a78, 0xc9a05a), male: { p: { back: 0x35423a, belly: 0xb5966a, wing: 0x2f4a55, tip: 0x2a2f55, neck: 0x7a3328, head: 0x1f5a3f, beak: 0xc8402f } } }, // prettier-ignore
  'husice-rezava': { p: p(0xc97a35, 0xcd8440, 0xf0e8da, 0x26302a, 0xd79a5c, 0xeacba0, 0x241f1d, 0x2a2624, { tail: 0x1f1c1b }) }, // prettier-ignore
  'kachna-domaci': { p: p(0xf3efe5, 0xf5f2ea, 0xf3efe5, 0xf0ebe0, 0xf3efe5, 0xf3efe5, 0xe89a35, 0xe89035) },
};
