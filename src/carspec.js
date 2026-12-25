export const CAR_SPECS = [
  {
    id: '00s', uiIndex: '02', year: 2006, name: 'MERIDIAN 240', label: '2006 · 00s SEDAN', tag: '2000s SEDAN', shortTag: '2000s',
    color: 0xb0121b, colorCss: '#c01721', colorName: 'Crimson Metallic', style: '00s',
    length: 4.82, width: 1.86, wheelbase: 2.80, track: 1.585, wheelR: 0.342, tireW: 0.225,
    axleF: -1.40, axleR: 1.40, pivotY: 0.68,
    beltY: 0.975, cowlY: 0.965, cowlZ: -0.66, roofY: 1.445, roofHalf: 0.715, roofFrontZ: -0.265, roofRearZ: 1.055,
    hoodY: 0.935, hoodFrontZ: -2.305, hoodRearZ: -0.665, hoodHalfW: 0.765,
    trunkY: 0.955, trunkFrontZ: 1.105, trunkRearZ: 2.30, trunkHalfW: 0.79, deckZ: 1.43,
    hingeFrontZ: -0.605, hingeRearZ: 1.085, bPillarZ: 0.255,
    doorFrontFree: 0.235, doorRearFree: 0.275,
    engineAccel: 10.2, brakeDecel: 23, mass: 1420, maxSpeed: 51,
  },
  {
    id: '90s', uiIndex: '01', year: 1996, name: 'KESTREL 220', label: '1996 · 90s SEDAN', tag: '1990s SEDAN', shortTag: '1990s',
    color: 0x0b5f68, colorCss: '#0e6a73', colorName: 'Lagoon Teal Metallic', style: '90s',
    length: 4.74, width: 1.80, wheelbase: 2.72, track: 1.535, wheelR: 0.33, tireW: 0.21,
    axleF: -1.36, axleR: 1.36, pivotY: 0.68,
    beltY: 0.94, cowlY: 0.925, cowlZ: -0.64, roofY: 1.405, roofHalf: 0.68, roofFrontZ: -0.235, roofRearZ: 1.01,
    hoodY: 0.895, hoodFrontZ: -2.27, hoodRearZ: -0.645, hoodHalfW: 0.75,
    trunkY: 0.915, trunkFrontZ: 1.075, trunkRearZ: 2.26, trunkHalfW: 0.775, deckZ: 1.40,
    hingeFrontZ: -0.59, hingeRearZ: 1.065, bPillarZ: 0.25,
    doorFrontFree: 0.23, doorRearFree: 0.27,
    engineAccel: 9.1, brakeDecel: 21, mass: 1330, maxSpeed: 47,
  },
];

export const SPEC_BY_ID = Object.fromEntries(CAR_SPECS.map((s) => [s.id, s]));
