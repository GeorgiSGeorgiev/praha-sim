import { describe, expect, it } from 'vitest';
import { chipName, strongGpu } from '../../src/core/gpu';

describe('graphics that can look into every pixel four times', () => {
  it('cards of their own and Apple chips, as browsers name them', () => {
    for (const n of [
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 2070 with Max-Q Design (0x00001F10) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Ti Direct3D11 vs_5_0 ps_5_0)',
      'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0)',
      'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)',
      'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11)',
    ])
      expect(strongGpu(n), n).toBe(true);
  });
  it('not the graphics inside a processor, software, phones, or what does not tell', () => {
    for (const n of [
      'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)',
      'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)',
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)',
      'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)',
      'ANGLE (NVIDIA, NVIDIA GeForce GT 710 Direct3D11)',
      'Adreno (TM) 730',
      'WebKit WebGL',
      '',
    ])
      expect(strongGpu(n), n).toBe(false);
  });
});

it('the name of the chip for people to read', () => {
  const of = {
    'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)':
      'Intel UHD Graphics 630',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 2070 with Max-Q Design (0x00001F10) Direct3D11 vs_5_0 ps_5_0, D3D11)':
      'NVIDIA GeForce RTX 2070 with Max-Q Design',
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)': 'Apple M2',
    'Mali-G78': 'Mali-G78',
  };
  for (const [name, chip] of Object.entries(of)) expect(chipName(name)).toBe(chip);
});
