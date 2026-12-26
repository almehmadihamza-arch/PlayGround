import { clamp, lerp, smoothstep } from './utils.js';

/**
 * Hand-tuned dimensions, styling and handling for each car.
 * Local car space: +Z = forward, +X = right, +Y = up. Ground at y = 0.
 */
export const CAR_SPECS = {
  classic: {
    id: 'classic', name: '1990s Classic Sedan', short: '1990s Classic',
    blurb: 'Boxy three-box legend · chrome bumpers · slatted grille · hubcaps',
    L: 4.62, W: 1.82, H: 1.47, wb: 2.72, track: 1.69, wheelR: 0.335, wheelW: 0.22,
    axleFrontZ: 1.36, bottomY: 0.31, beltY: 0.99,
    cowlZ: 0.80, roofFrontZ: 0.48, roofRearZ: -1.06, cabinRearBaseZ: -1.44,
    hoodFrontZ: 2.23, hoodFrontY: 0.87, hoodCowlY: 1.015,
    roofY: 1.435, roofHalfW: 0.70, deckRearY: 0.985, trunkRearZ: -2.27,
    doors: 4, bPillarZ: -0.17, doorStartZ: 0.90, doorEndZ: -0.90,
    colors: { body: 0x2b7f80, body2: 0x1d5a5c, accent: 0xd8dfe2, stripe: 0xf2e6c8, interior: 0xbf9061, interior2: 0x8d6842, caliper: 0x2b2b2b },
    wheelFace: 'hubcap', hubcapStyle: 'chrome', rimColor: 0x181b1f,
    perf: { topSpeed: 36.5, accel: 9.2, brake: 15, reverse: 8, grip: 8.4, handbrakeGrip: 1.75, steerMax: 0.56, steerSpeed: 3.2, mass: 1380, turn: 1.0 },
    engine: { idle: 52, max: 118, type: 'sawtooth' },
    profile: { bulge: 0.012, tumble: 0.035, frontTaper: 0.12, rearTaper: 0.06, hoodCrown: 0.035, deckCrown: 0.025, roofCrown: 0.035, noseTaperPow: 2.2, wrap: 0.10, powerDome: 0, sideSkirt: 0.0 },
  },
  modern: {
    id: 'modern', name: '2004 Modern Sedan', short: '2004 Modern',
    blurb: 'Rounded turn-of-the-century sedan · angled lights · trapezoid grille · hubcaps',
    L: 4.68, W: 1.86, H: 1.48, wb: 2.76, track: 1.76, wheelR: 0.34, wheelW: 0.225,
    axleFrontZ: 1.38, bottomY: 0.29, beltY: 1.0,
    cowlZ: 0.88, roofFrontZ: 0.42, roofRearZ: -1.06, cabinRearBaseZ: -1.52,
    hoodFrontZ: 2.22, hoodFrontY: 0.82, hoodCowlY: 1.025,
    roofY: 1.445, roofHalfW: 0.67, deckRearY: 0.995, trunkRearZ: -2.30,
    doors: 4, bPillarZ: -0.19, doorStartZ: 0.88, doorEndZ: -0.89,
    colors: { body: 0x1f5ed0, body2: 0x123b8c, accent: 0xd9dee5, stripe: 0xf4f7fb, interior: 0x393d45, interior2: 0x24272d, caliper: 0x1d1e20 },
    wheelFace: 'hubcap', hubcapStyle: 'silver', rimColor: 0x17191c,
    perf: { topSpeed: 40, accel: 10.1, brake: 16, reverse: 8.5, grip: 9.1, handbrakeGrip: 1.7, steerMax: 0.55, steerSpeed: 3.5, mass: 1430, turn: 1.0 },
    engine: { idle: 50, max: 112, type: 'sine' },
    profile: { bulge: 0.045, tumble: 0.075, frontTaper: 0.88, rearTaper: 0.5, hoodCrown: 0.06, deckCrown: 0.035, roofCrown: 0.045, noseTaperPow: 2.5, wrap: 0.20, powerDome: 0, sideSkirt: 0.015 },
  },
  muscle: {
    id: 'muscle', name: 'Modern V8 Muscle Sedan', short: 'V8 Muscle',
    blurb: 'Blown V8 four-door · power-dome hood · narrow angled lights · 5-spoke alloys · no wing',
    L: 4.88, W: 1.96, H: 1.46, wb: 2.94, track: 1.85, wheelR: 0.36, wheelW: 0.275,
    axleFrontZ: 1.47, bottomY: 0.285, beltY: 1.0,
    cowlZ: 0.93, roofFrontZ: 0.38, roofRearZ: -1.14, cabinRearBaseZ: -1.62,
    hoodFrontZ: 2.36, hoodFrontY: 0.86, hoodCowlY: 1.035,
    roofY: 1.425, roofHalfW: 0.70, deckRearY: 1.0, trunkRearZ: -2.40,
    doors: 4, bPillarZ: -0.19, doorStartZ: 0.93, doorEndZ: -0.95,
    colors: { body: 0xe24a1b, body2: 0xa42d0c, accent: 0x191b1f, stripe: 0x141518, interior: 0x1b1c20, interior2: 0x0f1013, caliper: 0xd62a1f },
    wheelFace: 'alloy5', hubcapStyle: null, rimColor: 0x1c1e23,
    perf: { topSpeed: 47, accel: 13.0, brake: 16.5, reverse: 9, grip: 9.6, handbrakeGrip: 1.35, steerMax: 0.54, steerSpeed: 3.7, mass: 1810, turn: 1.05 },
    engine: { idle: 44, max: 104, type: 'sawtooth' },
    profile: { bulge: 0.06, tumble: 0.075, frontTaper: 0.16, rearTaper: 0.06, hoodCrown: 0.05, deckCrown: 0.03, roofCrown: 0.04, noseTaperPow: 2.2, wrap: 0.16, powerDome: 0.095, sideSkirt: 0.02 },
  },
  hyper: {
    id: 'hyper', name: 'Mid-Engine Hypercar', short: 'Hypercar',
    blurb: 'Low-slung wedge hypercar · sharp lights · side intakes · active rear wing · black alloys',
    L: 4.74, W: 2.02, H: 1.27, wb: 2.72, track: 1.88, wheelR: 0.355, wheelW: 0.30,
    axleFrontZ: 1.45, bottomY: 0.235, beltY: 0.87,
    cowlZ: 0.72, roofFrontZ: 0.24, roofRearZ: -0.62, cabinRearBaseZ: -1.14,
    hoodFrontZ: 2.26, hoodFrontY: 0.545, hoodCowlY: 0.895,
    roofY: 1.215, roofHalfW: 0.615, deckRearY: 0.865, trunkRearZ: -2.33,
    doors: 2, bPillarZ: -0.10, doorStartZ: 0.94, doorEndZ: -0.77,
    colors: { body: 0xeadf22, body2: 0x9f9420, accent: 0x15171b, stripe: 0x17191d, interior: 0x17191d, interior2: 0x0d0e11, caliper: 0xe8b923 },
    wheelFace: 'alloyBlack', hubcapStyle: null, rimColor: 0x101216,
    perf: { topSpeed: 55, accel: 16.5, brake: 19, reverse: 9.5, grip: 10.8, handbrakeGrip: 1.45, steerMax: 0.52, steerSpeed: 4.2, mass: 1490, turn: 1.08 },
    engine: { idle: 60, max: 138, type: 'flat' },
    profile: { bulge: 0.04, tumble: 0.075, frontTaper: 1.0, rearTaper: 0.1, hoodCrown: 0.035, deckCrown: 0.03, roofCrown: 0.03, noseTaperPow: 1.25, wrap: 0.28, powerDome: 0, sideSkirt: 0.05, wedge: 1 },
  },
};

export const CAR_ORDER = ['classic', 'modern', 'muscle', 'hyper'];

/** Shape helper bound to a spec. All functions use local car coordinates. */
export function makeShape(spec) {
  const { L, W, H, wb, wheelR, beltY, bottomY, cowlZ, roofFrontZ, roofRearZ, cabinRearBaseZ,
    hoodFrontZ, hoodFrontY, hoodCowlY, deckRearY, trunkRearZ, roofHalfW, profile, axleFrontZ, doors } = spec;
  const halfL = L / 2;
  const axleRearZ = axleFrontZ - wb;
  const P = profile;

  // outer half-width of the lower body at a longitudinal position
  function halfWidth(z) {
    let w = W / 2;
    const fz = Math.max(0, z);
    const rz = Math.max(0, -z);
    // front taper curve (how quickly the nose narrows)
    let f;
    if (spec.id === 'hyper') {
      f = smoothstep(0.55, halfL, fz);
      f = Math.pow(f, P.noseTaperPow);
      w -= P.frontTaper * 0.30 * f;
      // front fender haunch
      w += 0.018 * Math.exp(-Math.pow((z - axleFrontZ) / 0.52, 2));
    } else {
      f = Math.pow(smoothstep(1.15, halfL + 0.02, fz), P.noseTaperPow * 0.5);
      w -= P.frontTaper * 0.075 * f;
      w += 0.012 * Math.exp(-Math.pow((z - axleFrontZ) / 0.58, 2));
    }
    const r = Math.pow(smoothstep(1.2, halfL + 0.02, rz), 1.4);
    w -= P.rearTaper * 0.075 * r;
    if (spec.id === 'muscle' || spec.id === 'hyper') {
      w += (spec.id === 'hyper' ? 0.035 : 0.024) * Math.exp(-Math.pow((z - axleRearZ) / 0.58, 2));
    }
    return w;
  }

  // side surface x at height y. Includes shoulder tumblehome and mid-body bulge.
  function sideX(z, y) {
    const base = halfWidth(z);
    const t = clamp((y - bottomY) / (beltY - bottomY), 0, 1.15);
    const bulge = P.bulge * Math.sin(Math.PI * clamp(t, 0, 1)) * (0.92 + 0.08 * Math.cos((z - 0.1) * 1.3));
    const top = smoothstep(0.52, 1.0, t);
    const scallop = clamp(t, 0, 1);
    let extra = 0;
    if (spec.id === 'hyper') {
      // deep door scallop feeding the side intake
      const doorZone = smoothstep(0.5, 1.0, z) * (1 - smoothstep(-0.82, -0.55, z));
      extra = -0.07 * Math.pow(Math.sin(Math.PI * clamp((t - 0.1) / 0.85, 0, 1)), 1.3) * doorZone;
    } else if (spec.id === 'modern') {
      extra = -0.012 * Math.sin(Math.PI * scallop) * smoothstep(0.8, 1.2, Math.abs(z + 0.1));
    } else if (spec.id === 'muscle') {
      extra = -0.018 * Math.sin(Math.PI * clamp((t - 0.08) / 0.8, 0, 1)) * smoothstep(0.95, 1.25, Math.abs(z + 0.02));
    }
    return base + bulge - top * top * base * P.tumble + extra;
  }

  // Height of the top edge of the body side at longitudinal position z.
  // Over the hood and engine deck the top edge follows the hood/deck surface,
  // and across the cabin it is the beltline.
  function sideTopY(z) {
    if (z > cowlZ) return hoodY(z);
    if (z < cabinRearBaseZ) return trunkY(z);
    return beltY;
  }

  function shoulderX(z) { return sideX(z, beltY); }

  function hoodHalf(z) {
    return sideX(z, sideTopY(z)) - 0.004;
  }

  function hoodY(z) {
    const t = clamp((z - cowlZ) / (hoodFrontZ - cowlZ), 0, 1);
    let y;
    if (spec.id === 'hyper') {
      y = lerp(hoodCowlY, hoodFrontY, Math.pow(t, 0.72)) - 0.045 * Math.sin(Math.PI * t);
    } else if (spec.id === 'modern') {
      y = lerp(hoodCowlY, hoodFrontY, Math.pow(t, 1.06)) + 0.04 * Math.sin(Math.PI * t);
    } else if (spec.id === 'muscle') {
      y = lerp(hoodCowlY, hoodFrontY, Math.pow(t, 1.0)) + 0.022 * Math.sin(Math.PI * t);
    } else {
      y = lerp(hoodCowlY, hoodFrontY, Math.pow(t, 0.9)) + 0.014 * Math.sin(Math.PI * t);
    }
    return y;
  }

  function hoodSurfaceY(x, z) {
    const t = clamp((z - cowlZ) / (hoodFrontZ - cowlZ), 0, 1);
    const hw = hoodHalf(z);
    const xn = clamp(x / hw, -1, 1);
    let y = hoodY(z);
    // cross-section crown
    y += P.hoodCrown * (1 - xn * xn) * (0.35 + 0.65 * Math.sin(Math.PI * clamp(t, 0, 1)) + 0.15);
    if (spec.id === 'muscle') {
      // raised power dome with a crisp plateau
      const dome = 1 - smoothstep(0.30, 0.50, Math.abs(x));
      const fade = smoothstep(0.02, 0.16, t) * (1 - smoothstep(0.84, 0.99, t) * 0.72);
      y += P.powerDome * dome * fade;
      // twin crease ridges at the dome edge
      y += 0.012 * Math.exp(-Math.pow((Math.abs(x) - 0.50) / 0.045, 2)) * fade;
      // heat extractor recess near front
      y -= 0.018 * (1 - smoothstep(0.10, 0.26, Math.abs(Math.abs(x) - 0.44))) * smoothstep(0.72, 0.82, t) * (1 - smoothstep(0.9, 0.98, t));
    } else if (spec.id === 'hyper') {
      // center spine and deep side channels
      y += 0.028 * (1 - smoothstep(0.1, 0.34, Math.abs(x))) * (1 - 0.5 * t);
      y -= 0.022 * smoothstep(0.34, 0.52, Math.abs(x)) * (1 - smoothstep(0.7, 0.92, Math.abs(x)));
    } else if (spec.id === 'classic') {
      // subtle twin character lines
      y += 0.008 * Math.exp(-Math.pow((Math.abs(x) - hw * 0.62) / 0.05, 2));
    } else {
      // modern twin sculpted creases
      y += 0.013 * Math.exp(-Math.pow((Math.abs(x) - hw * 0.56) / 0.06, 2)) * (0.4 + 0.6 * t);
    }
    return y;
  }

  function roofHalf(z) {
    const t = clamp((roofFrontZ - z) / (roofFrontZ - roofRearZ), 0, 1);
    if (spec.id === 'hyper') return roofHalfW * (1 - 0.11 * smoothstep(0.25, 1, t));
    if (spec.id === 'modern') return roofHalfW * (1 - 0.045 * smoothstep(0.3, 1, t));
    if (spec.id === 'muscle') return roofHalfW * (1 - 0.025 * smoothstep(0.4, 1, t));
    return roofHalfW;
  }

  function roofSurfaceY(x, z) {
    const hw = roofHalf(z);
    const xn = clamp(x / hw, -1, 1);
    const t = clamp((z - roofRearZ) / (roofFrontZ - roofRearZ), 0, 1);
    return spec.roofY + P.roofCrown * (1 - xn * xn) * (0.9 + 0.1 * Math.sin(Math.PI * t)) - 0.012 * smoothstep(0.8, 1, Math.abs(xn));
  }

  function trunkY(z) {
    const t = clamp((z - trunkRearZ) / (cabinRearBaseZ - trunkRearZ), 0, 1); // 0 rear -> 1 base
    if (spec.id === 'hyper') {
      return lerp(deckRearY, beltY + 0.005, Math.pow(t, 0.78)) + 0.015 * Math.sin(Math.PI * t);
    }
    if (spec.id === 'muscle') {
      // subtle integrated ducktail at the trailing edge
      return lerp(deckRearY, beltY + 0.006, t) + 0.035 * (1 - smoothstep(0, 0.22, t)) + 0.018 * Math.sin(Math.PI * t);
    }
    return lerp(deckRearY, beltY + (spec.id === 'modern' ? 0.008 : 0.006), t) + 0.016 * Math.sin(Math.PI * t);
  }

  function deckSurfaceY(x, z) {
    const t = clamp((z - trunkRearZ) / (cabinRearBaseZ - trunkRearZ), 0, 1);
    const hw = deckHalf(z);
    const xn = clamp(x / hw, -1, 1);
    let y = trunkY(z) + P.deckCrown * (1 - xn * xn);
    if (spec.id === 'muscle') {
      y += 0.014 * Math.exp(-Math.pow((Math.abs(x) - hw * 0.62) / 0.07, 2));
    }
    if (spec.id === 'hyper') {
      y += 0.022 * (1 - smoothstep(0.1, 0.32, Math.abs(x)));
    }
    return y;
  }

  function deckHalf(z) {
    return sideX(z, sideTopY(z)) - 0.008;
  }

  // Glass top edge x at the roof rail, slightly inside roof half width
  function glassTopX(z) { return roofHalf(z) - 0.045; }

  /** Side glass helper: returns x on the sloped side window plane. t=0 at belt, t=1 at roof rail. */
  function sideGlassX(z, y) {
    const t = clamp((y - (beltY + 0.035)) / (spec.roofY - 0.085 - (beltY + 0.035)), 0, 1);
    const xb = shoulderX(z) - 0.015;
    const xt = glassTopX(clamp(z, roofRearZ, roofFrontZ));
    return lerp(xb, xt, Math.pow(t, 0.92));
  }

  const rearAxleZ = axleRearZ;
  return {
    spec, halfL, axleFrontZ, axleRearZ, halfWidth, sideX, shoulderX, sideTopY, hoodHalf, hoodY, hoodSurfaceY,
    roofHalf, roofSurfaceY, trunkY, deckHalf, deckSurfaceY, glassTopX, sideGlassX,
    frontApproach: { z: halfL, topY: hoodFrontY, bottomY },
  };
}
