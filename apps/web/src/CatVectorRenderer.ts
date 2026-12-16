import type { CatPoseId } from '@circuit/core/save';
import type { TimeOfDay, WeatherKind } from '@circuit/core/weather';

export type CatToolId = 'drill' | 'wrench' | 'screwdriver';
export type CatToolPhase = 'grab' | 'operate';

export interface CatToolActionState {
  tool: CatToolId;
  /** Normalized progress in [0, 1]: 0..0.38 = grab from toolbox, 0.38..1 = execute tool action */
  progress: number;
  /** When true, holds the tool ready in hand right after grabbing from toolbox */
  armed?: boolean;
}

export interface CatWeatherMood {
  weather: WeatherKind;
  timeOfDay: TimeOfDay;
  warmingByLamp?: boolean;
}

export type CatShockKind = 'leak' | 'mix';

export interface VectorCatOptions {
  pose: CatPoseId;
  accessory: string;
  outfit: string;
  x: number;
  y: number;
  size: number;
  timeMs: number;
  toolAction?: CatToolActionState;
  weatherMood?: CatWeatherMood;
  shockKind?: CatShockKind | null;
  getTexture?: (key: string) => CanvasImageSource | undefined;
  preferPose?: boolean;
  /** Optional persistent instance ID (e.g. 'home-cat') for smooth crossfading & damped transitions */
  animId?: string;
  /** Respects user's reducedMotion accessibility preference */
  reducedMotion?: boolean;
}

export type CatLayerCategory = 'body' | 'clothing' | 'accessory' | 'prop' | 'fx';

export interface CatRenderLayer {
  id: string;
  category: CatLayerCategory;
  zIndex: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

const OUTLINE = '#3d251a';
const GRAB_SPLIT = 0.38;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawLightningBolt(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  fill: string,
  stroke?: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(2, -9);
  ctx.lineTo(-5.5, 1);
  ctx.lineTo(-0.5, 1);
  ctx.lineTo(-2.5, 9);
  ctx.lineTo(5.5, -1.2);
  ctx.lineTo(0.5, -1.2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function drawSparkStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string,
  alpha: number,
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r * 0.2, cy - r * 0.2, cx + r, cy);
  ctx.quadraticCurveTo(cx + r * 0.2, cy + r * 0.2, cx, cy + r);
  ctx.quadraticCurveTo(cx - r * 0.2, cy + r * 0.2, cx - r, cy);
  ctx.quadraticCurveTo(cx - r * 0.2, cy - r * 0.2, cx, cy - r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

interface CatKinematics {
  t: number;
  bodyBob: number;
  shiverX: number;
  headTilt: number;
  tailWag: number;
  leftAngle: number;
  rightAngle: number;
  leftShoulderX: number;
  rightShoulderX: number;
  shoulderY: number;
  toolPhase: CatToolPhase | null;
  toolProgress: number;
  opProgress: number;
  grabPull: number;
  toolboxAlpha: number;
  toolboxOpen: number;
  activeTool: CatToolId;
  warmingByLamp: boolean;
  weather: WeatherKind;
  timeOfDay: TimeOfDay;
  shockKind: CatShockKind | null;
}

function smoothBell(x: number, start: number, end: number): number {
  if (x <= start || x >= end) return 0;
  const u = (x - start) / (end - start);
  return 0.5 - 0.5 * Math.cos(Math.PI * 2 * u);
}

function computeNaturalBreath(t: number): number {
  // Asymmetric cozy inhale-hold-exhale rhythm (~3.8s cycle)
  const w = t * 1.65;
  return (Math.sin(w) + 0.16 * Math.sin(w * 2 - 0.55)) / 1.12;
}

function computeKinematics(
  pose: CatPoseId,
  timeMs: number,
  toolAction?: CatToolActionState,
  weatherMood?: CatWeatherMood,
  shockKind?: CatShockKind | null,
  reducedMotion = false,
): CatKinematics {
  const t = reducedMotion ? 0 : timeMs / 1000;
  const breath = reducedMotion ? 0 : computeNaturalBreath(t);
  const weather: WeatherKind = weatherMood?.weather ?? 'clear';
  const timeOfDay: TimeOfDay = weatherMood?.timeOfDay ?? 'day';
  const activeShock: CatShockKind | null = !toolAction && shockKind ? shockKind : null;
  const warmingByLamp = Boolean(weatherMood?.warmingByLamp && !toolAction && !activeShock);

  const p = toolAction ? clamp01(toolAction.progress) : 0;
  const isGrab = Boolean(toolAction && p < GRAB_SPLIT);
  const isOperate = Boolean(toolAction && !toolAction.armed && p >= GRAB_SPLIT);
  const toolPhase: CatToolPhase | null = toolAction ? (isGrab ? 'grab' : 'operate') : null;
  const opProgress = isOperate ? clamp01((p - GRAB_SPLIT) / (1 - GRAB_SPLIT)) : 0;
  const grabT = isGrab ? clamp01(p / GRAB_SPLIT) : 1;
  // Reaches into toolbox (0..0.45), grasps & pulls tool upward (0.45..1.0)
  const grabPull = isGrab ? clamp01((grabT - 0.36) / 0.64) : 1;
  const toolboxAlpha = isGrab ? Math.min(1, grabT * 5) : isOperate ? Math.max(0, 1 - opProgress * 3.8) : 0;
  const toolboxOpen = isGrab ? easeOutBack(Math.min(1, grabT * 2.4)) : isOperate ? Math.max(0, 1 - opProgress * 2.5) : 0;

  // Smooth C1-continuous multi-beat idle choreography (~10.8s cycle)
  const cycle = t % 10.8;
  const perkBell = !reducedMotion && pose === 'idle' && !toolAction && !activeShock ? smoothBell(cycle, 1.8, 3.8) : 0;
  const bounceBell = !reducedMotion && pose === 'idle' && !toolAction && !activeShock ? smoothBell(cycle, 4.9, 6.5) : 0;
  const glanceBell = !reducedMotion && pose === 'idle' && !toolAction && !activeShock ? smoothBell(cycle, 7.8, 9.8) : 0;
  const doubleBounce = bounceBell * (0.5 - 0.5 * Math.cos(((cycle - 4.9) / 1.6) * Math.PI * 4));
  const glanceWave = glanceBell * Math.sin(((cycle - 7.8) / 2.0) * Math.PI * 2);

  let bodyBob = activeShock
    ? -2.8 + Math.sin(t * 40) * 1.7
    : pose === 'celebrate'
      ? -Math.abs(Math.sin(t * 6.5)) * 4.5
      : pose === 'wave'
        ? Math.sin(t * 4.0) * 1.4
        : pose === 'salute'
          ? -1.0 + breath * 0.45
          : warmingByLamp
            ? breath * 0.65
            : breath * 0.55;

  const isChilly = (weather === 'snow' || weather === 'rain') && !warmingByLamp && !toolAction && !activeShock && pose === 'idle';
  const shiverX = activeShock
    ? Math.sin(t * 54) * 3.6
    : isChilly && !reducedMotion
      ? Math.sin(t * 22) * (weather === 'snow' ? 1.1 : 0.65)
      : 0;

  let headTilt = activeShock
    ? Math.sin(t * 34) * 0.085
    : pose === 'celebrate'
      ? Math.sin(t * 4.8) * 0.052
      : pose === 'wave'
        ? Math.sin(t * 3.4) * 0.044
        : pose === 'salute'
          ? -0.024 + breath * 0.008
          : warmingByLamp
            ? -0.042 + Math.sin(t * 1.7) * 0.018 - perkBell * 0.018
            : timeOfDay === 'night' && weather === 'clear'
              ? -0.026 + Math.sin(t * 1.05) * 0.022 + glanceWave * 0.028
              : Math.sin(t * 1.15) * 0.014 + perkBell * 0.032 + glanceWave * 0.028 + (isChilly ? Math.sin(t * 19) * 0.014 : 0);

  const tailWag = activeShock
    ? 0.34 + Math.sin(t * 28) * 0.32
    : pose === 'celebrate'
      ? Math.sin(t * 9.0) * 0.26
      : pose === 'wave'
        ? Math.sin(t * 5.5) * 0.18
        : warmingByLamp
          ? Math.sin(t * 3.0) * 0.13
          : Math.sin(t * 2.0) * 0.085 + bounceBell * 0.08;

  // Arms extend down along +Y before rotation:
  //   x' = -len * sin(angle), y' = len * cos(angle)
  let leftAngle = activeShock
    ? 1.96 + Math.sin(t * 36) * 0.2
    : pose === 'celebrate'
      ? 2.44 + Math.sin(t * 7.5) * 0.14
      : pose === 'wave'
        ? 2.34 + Math.sin(t * 6.5) * 0.22
        : warmingByLamp && pose === 'idle'
          ? 1.14 + Math.sin(t * 4.2) * 0.13
          : 0.36 + breath * 0.035;

  let rightAngle = activeShock
    ? -1.96 - Math.sin(t * 36) * 0.2
    : pose === 'celebrate'
      ? -2.44 - Math.sin(t * 7.5) * 0.14
      : warmingByLamp && pose === 'idle'
        ? 0.42 + Math.cos(t * 4.2) * 0.12
        : -0.36 - breath * 0.035;

  if (isGrab && toolAction) {
    // Reach arm down into open toolbox at right hip, then lift tool smoothly
    const reachCurve = grabT < 0.45
      ? grabT / 0.45
      : 1 - ((grabT - 0.45) / 0.55) * 0.52;
    rightAngle = -0.36 - reachCurve * 0.42;
    headTilt = 0.08 * reachCurve;
    bodyBob = 1.6 * reachCurve;
    leftAngle = 0.48;
  } else if (isOperate && toolAction) {
    // Dynamic working arm motion tailored per tool!
    const liftIn = Math.min(1, opProgress * 3.6);
    if (toolAction.tool === 'drill') {
      // Hoist drill outward-up & chatter with rapid percussive drilling pulse
      const chatter = opProgress > 0.18 && opProgress < 0.86 ? Math.sin(opProgress * 46) * 0.07 : 0;
      rightAngle = -0.58 - liftIn * 1.28 + chatter;
      bodyBob = -2.2 * liftIn + Math.abs(chatter) * 14;
      headTilt = -0.05 * liftIn;
    } else if (toolAction.tool === 'wrench') {
      // Crisp ratcheting wrench torque arcs
      const ratchet = Math.sin(opProgress * Math.PI * 3.5) * 0.44;
      rightAngle = -0.58 - liftIn * 1.18 + ratchet;
      bodyBob = -1.8 * liftIn + Math.sin(opProgress * Math.PI * 3.5) * 1.5;
      headTilt = -0.04 * liftIn + ratchet * 0.08;
    } else {
      // Precision screwdriver plunging & wrist-twisting strokes
      const plunge = Math.sin(opProgress * Math.PI * 4) * 0.18;
      rightAngle = -0.58 - liftIn * 1.22 + plunge;
      bodyBob = -1.6 * liftIn;
      headTilt = -0.06 * liftIn;
    }
    leftAngle = 0.62 * liftIn + 0.36;
  }

  const leftShoulderX = pose === 'wave' || pose === 'celebrate' || activeShock ? 60 : 63;
  const rightShoulderX = pose === 'celebrate' || isOperate || activeShock ? 140 : 137;
  const shoulderY = pose === 'wave' || pose === 'celebrate' || isOperate || activeShock ? 100 : 98;

  return {
    t,
    bodyBob,
    shiverX,
    headTilt,
    tailWag,
    leftAngle,
    rightAngle,
    leftShoulderX,
    rightShoulderX,
    shoulderY,
    toolPhase,
    toolProgress: p,
    opProgress,
    grabPull,
    toolboxAlpha,
    toolboxOpen,
    activeTool: toolAction?.tool ?? 'drill',
    warmingByLamp,
    weather,
    timeOfDay,
    shockKind: activeShock,
  };
}

/**
 * Dynamically computes layer depths (Z-index) based on pose and active tool sequence:
 * - Body, Clothing, Accessory, Prop, and FX layers are explicitly separated.
 * - Clothing layers strictly render above their corresponding body parts.
 * - Active tool prop layers ALWAYS render strictly above the cat's hand/paw layer (`z(prop:tool) > z(body:right-paw)`).
 * - Raised limbs (wave / celebrate / tool operate) and saluting forearm promote dynamically above head/helmet.
 */
export function buildCatRenderPipeline(opts: VectorCatOptions): CatRenderLayer[] {
  const { pose, accessory, outfit, timeMs, toolAction, weatherMood, shockKind } = opts;
  const k = computeKinematics(pose, timeMs, toolAction, weatherMood, shockKind);
  const layers: CatRenderLayer[] = [];

  const isOperate = k.toolPhase === 'operate';
  const isGrab = k.toolPhase === 'grab';
  const isShocked = Boolean(k.shockKind);
  const hasRaincoat = k.weather === 'rain';

  const leftRaised = !isOperate && !isGrab && (pose === 'wave' || pose === 'celebrate' || isShocked);
  const rightRaised = (!isGrab && (pose === 'celebrate' || isShocked)) || isOperate;

  const leftArmZ = leftRaised ? 68 : 42;
  // Operating/celebrating right limb promotes above head (60) and helmet (64)
  const rightArmZ = rightRaised ? 74 : 42;

  // 1. Back Accessory: Hero Cape
  if (accessory === 'cape') {
    layers.push({
      id: 'accessory:cape',
      category: 'accessory',
      zIndex: 10,
      draw: (ctx) => drawBackCape(ctx, k.t, k.headTilt),
    });
  }

  // 2. Body: Tail & Lower Torso + Hind Feet
  layers.push({
    id: 'body:tail',
    category: 'body',
    zIndex: 20,
    draw: (ctx) => drawTail(ctx, k.tailWag, k.shockKind),
  });

  layers.push({
    id: 'body:lower-torso',
    category: 'body',
    zIndex: 28,
    draw: (ctx) => drawLowerTorsoAndFeet(ctx, pose, k.bodyBob),
  });

  // 3. Clothing: Torso Garment (strictly above lower-torso body)
  layers.push({
    id: 'clothing:outfit-torso',
    category: 'clothing',
    zIndex: 36,
    draw: (ctx) => drawOutfitTorso(ctx, outfit, timeMs),
  });

  // 3a. Weather Clothing: Yellow Waterproof Electrician Raincoat in rainy weather
  if (hasRaincoat) {
    layers.push({
      id: 'clothing:weather-raincoat',
      category: 'clothing',
      zIndex: 38,
      draw: (ctx) => drawWeatherRaincoatTorso(ctx, k.t),
    });
  }

  // 3b. Open Electrician Toolbox Prop (appears cleanly beside right hip during grab)
  if (k.toolboxAlpha > 0.02) {
    layers.push({
      id: 'prop:toolbox',
      category: 'prop',
      zIndex: 41,
      draw: (ctx) => drawToolboxProp(ctx, k.toolboxAlpha, k.toolboxOpen, k.activeTool),
    });
  }

  // 4. Left Arm Assembly (relaxed, waving, saluting, warming, shocked, or celebrating)
  if (!isGrab && !isOperate && !isShocked && pose === 'salute') {
    layers.push({
      id: 'body:salute-upper-arm',
      category: 'body',
      zIndex: 42,
      draw: (ctx) => drawSaluteUpperArmFur(ctx),
    });
    if (hasUpperArmSleeve(outfit)) {
      layers.push({
        id: 'clothing:salute-upper-sleeve',
        category: 'clothing',
        zIndex: 43,
        draw: (ctx) => drawSaluteUpperArmSleeve(ctx, outfit),
      });
    }
    if (hasRaincoat) {
      layers.push({
        id: 'clothing:salute-upper-raincoat',
        category: 'clothing',
        zIndex: 44,
        draw: (ctx) => drawSaluteUpperRaincoatSleeve(ctx),
      });
    }
    layers.push({
      id: 'body:salute-forearm',
      category: 'body',
      zIndex: 70,
      draw: (ctx) => drawSaluteForearmFur(ctx),
    });
    if (hasForearmSleeve(outfit)) {
      layers.push({
        id: 'clothing:salute-forearm-sleeve',
        category: 'clothing',
        zIndex: 71,
        draw: (ctx) => drawSaluteForearmSleeve(ctx, outfit),
      });
    }
    if (hasRaincoat) {
      layers.push({
        id: 'clothing:salute-forearm-raincoat',
        category: 'clothing',
        zIndex: 72,
        draw: (ctx) => drawSaluteForearmRaincoatSleeve(ctx),
      });
    }
    layers.push({
      id: 'body:salute-paw',
      category: 'body',
      zIndex: 73,
      draw: (ctx) => drawSalutePaw(ctx),
    });
  } else {
    layers.push({
      id: 'body:left-arm',
      category: 'body',
      zIndex: leftArmZ,
      draw: (ctx) => drawArmFurSegment(ctx, k.leftShoulderX, k.shoulderY, k.leftAngle, -1),
    });
    if (hasSingleArmSleeve(outfit)) {
      layers.push({
        id: 'clothing:left-sleeve',
        category: 'clothing',
        zIndex: leftArmZ + 1,
        draw: (ctx) => drawArmSleeveSegment(ctx, k.leftShoulderX, k.shoulderY, k.leftAngle, outfit),
      });
    }
    if (hasRaincoat) {
      layers.push({
        id: 'clothing:left-raincoat-sleeve',
        category: 'clothing',
        zIndex: leftArmZ + 2,
        draw: (ctx) => drawRaincoatArmSleeve(ctx, k.leftShoulderX, k.shoulderY, k.leftAngle),
      });
    }
    layers.push({
      id: 'body:left-paw',
      category: 'body',
      zIndex: leftArmZ + 3,
      draw: (ctx) => drawArmPawSegment(ctx, k.leftShoulderX, k.shoulderY, k.leftAngle, leftRaised || k.warmingByLamp),
    });
  }

  // 5. Right Arm Assembly + Handheld Animated Electrician Tool Prop
  // Strictly ordered: arm fur < sleeve < raincoat sleeve < paw < prop:tool-* (tool ALWAYS above cat's hand!)
  layers.push({
    id: 'body:right-arm',
    category: 'body',
    zIndex: rightArmZ,
    draw: (ctx) => drawArmFurSegment(ctx, k.rightShoulderX, k.shoulderY, k.rightAngle, 1),
  });
  if (hasSingleArmSleeve(outfit)) {
    layers.push({
      id: 'clothing:right-sleeve',
      category: 'clothing',
      zIndex: rightArmZ + 1,
      draw: (ctx) => drawArmSleeveSegment(ctx, k.rightShoulderX, k.shoulderY, k.rightAngle, outfit),
    });
  }
  if (hasRaincoat) {
    layers.push({
      id: 'clothing:right-raincoat-sleeve',
      category: 'clothing',
      zIndex: rightArmZ + 2,
      draw: (ctx) => drawRaincoatArmSleeve(ctx, k.rightShoulderX, k.shoulderY, k.rightAngle),
    });
  }
  layers.push({
    id: 'body:right-paw',
    category: 'body',
    zIndex: rightArmZ + 3,
    draw: (ctx) => drawToolGrippingPaw(ctx, k.rightShoulderX, k.shoulderY, k.rightAngle, rightRaised || isGrab || k.warmingByLamp),
  });
  layers.push({
    id: `prop:tool-${k.activeTool}`,
    category: 'prop',
    zIndex: rightArmZ + 5,
    draw: (ctx) => drawHeldElectricianTool(ctx, k, pose, timeMs),
  });

  // 6. Neck Accessory: Volt Scarf (above torso outfit & relaxed arms, beneath head chin)
  if (accessory === 'scarf') {
    layers.push({
      id: 'accessory:scarf',
      category: 'accessory',
      zIndex: 55,
      draw: (ctx) => drawNeckScarf(ctx, k.t),
    });
  }

  // 7. Body: Head & Expressive Face
  layers.push({
    id: 'body:head',
    category: 'body',
    zIndex: 60,
    draw: (ctx) => drawCatHead(ctx, pose, k, timeMs),
  });

  // 8. Headgear Accessory: Pink Safety Helmet + Wire-Nut Ear Covers (strictly above head)
  layers.push({
    id: 'accessory:helmet',
    category: 'accessory',
    zIndex: 64,
    draw: (ctx) => drawSafetyHelmet(ctx, accessory, k.headTilt),
  });

  // 8b. Weather Rain Hood Rim over helmet when raining
  if (hasRaincoat) {
    layers.push({
      id: 'clothing:weather-rainhood',
      category: 'clothing',
      zIndex: 65,
      draw: (ctx) => drawWeatherRainHood(ctx, k.headTilt, k.t),
    });
  }

  // 9. Top Head Accessories: Goggles or Crown (strictly above helmet & rainhood)
  if (accessory === 'goggles') {
    layers.push({
      id: 'accessory:goggles',
      category: 'accessory',
      zIndex: 66,
      draw: (ctx) => drawHelmetGoggles(ctx, k.headTilt),
    });
  } else if (accessory === 'crown') {
    layers.push({
      id: 'accessory:crown',
      category: 'accessory',
      zIndex: 66,
      draw: (ctx) => drawHelmetCrown(ctx, k.headTilt),
    });
  }

  // 10. Foreground Pose & Active Tool Spark FX
  layers.push({
    id: 'fx:sparks',
    category: 'fx',
    zIndex: 90,
    draw: (ctx) => drawPoseSparks(ctx, pose, k),
  });

  // 11. Weather Mood FX (warm lamp steam & heart / frosty breath / rain beads)
  if (k.warmingByLamp || k.weather === 'rain' || k.weather === 'snow') {
    layers.push({
      id: 'fx:weather-mood',
      category: 'fx',
      zIndex: 92,
      draw: (ctx) => drawWeatherMoodFx(ctx, k),
    });
  }

  // 12. Electric Shock / Short-Circuit Fried-Fur Arc FX
  if (k.shockKind) {
    layers.push({
      id: 'fx:shock',
      category: 'fx',
      zIndex: 94,
      draw: (ctx) => drawShockArcFx(ctx, k),
    });
  }

  layers.sort((a, b) => a.zIndex - b.zIndex);
  return layers;
}

const POSE_SPRITE_METRICS: Record<string, { w: number; h: number; cx: number }> = {
  'cat-pose-idle': { w: 253, h: 320, cx: 111.5 },
  'cat-pose-wave': { w: 304, h: 320, cx: 163.0 },
  'cat-pose-salute': { w: 260, h: 320, cx: 119.5 },
  'cat-pose-celebrate': { w: 310, h: 320, cx: 169.5 },
};

const OUTFIT_SPRITE_KEYS: Record<string, string> = {
  default: 'cat-outfit-vest',
  vest: 'cat-outfit-vest',
  overalls: 'cat-outfit-overalls',
  hoodie: 'cat-outfit-hoodie',
  tuxedo: 'cat-outfit-tuxedo',
  astronaut: 'cat-outfit-astronaut',
  engineer: 'cat-outfit-engineer',
};

const POSE_SPRITE_KEYS: Record<CatPoseId, string> = {
  idle: 'cat-pose-idle',
  wave: 'cat-pose-wave',
  salute: 'cat-pose-salute',
  celebrate: 'cat-pose-celebrate',
};

interface CatAnimTracker {
  currBaseKey: string;
  prevBaseKey: string | null;
  baseBlend: number;
  currAccessory: string;
  prevAccessory: string | null;
  accBlend: number;
  popTimer: number;
  scaleY: number;
  rot: number;
  bobY: number;
  lastTimeMs: number;
}

const catAnimTrackers = new Map<string, CatAnimTracker>();

function easeInOutCubic(u: number): number {
  const c = clamp01(u);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function drawLayeredAccessory(
  ctx: CanvasRenderingContext2D,
  opts: VectorCatOptions,
  k: CatKinematics,
  baseKey: string,
  accessory: string,
  breath: number,
  rot: number,
  alpha: number,
  popScale = 1,
): void {
  const { x, y, size, getTexture } = opts;
  if (!getTexture || accessory === 'none' || alpha <= 0.01) return;
  const s = size / 200;
  const isPoseSprite = baseKey.startsWith('cat-pose-');
  const crownOnlyTex = accessory === 'crown' ? getTexture('cat-acc-crown-only') : undefined;

  ctx.save();
  ctx.globalAlpha *= alpha;
  if (popScale !== 1) {
    const cx = x + size * 0.5;
    const cy = y + size * 0.36;
    ctx.translate(cx, cy);
    ctx.scale(popScale, popScale);
    ctx.translate(-cx, -cy);
  }

  if (accessory === 'scarf') {
    const scarfTex = getTexture('cat-acc-scarf');
    const scarfSway = opts.reducedMotion ? 0 : Math.sin(k.t * 2.35 - 0.4) * 0.016;
    const scarfLift = breath * 0.85 * s;
    const neckX = x + size * 0.5;
    const neckY = y + size * 0.50;
    ctx.save();
    ctx.translate(neckX, neckY + scarfLift);
    ctx.rotate(scarfSway + rot * 0.08);
    ctx.translate(-neckX, -neckY);
    if (scarfTex) {
      const sw = size * 0.34;
      const sh = sw * (200 / 174);
      ctx.drawImage(scarfTex, x + size * 0.5 - sw / 2, y + size * 0.484, sw, sh);
    } else {
      ctx.save();
      ctx.translate(x + size * 0.5, y + size * 0.5);
      ctx.scale(s * 0.92, s * 0.92);
      ctx.translate(-100, -84);
      drawNeckScarf(ctx, k.t);
      ctx.restore();
    }
    ctx.restore();
  }

  if (accessory === 'goggles') {
    const gogglesTex = getTexture('cat-acc-goggles');
    const browX = x + size * 0.5;
    const browY = y + size * 0.255;
    ctx.save();
    ctx.translate(browX, browY);
    ctx.rotate(rot * 0.14);
    ctx.translate(-browX, -browY);
    if (gogglesTex) {
      const gw = size * 0.39;
      const gh = gw * (125 / 200);
      ctx.drawImage(gogglesTex, x + size * 0.5 - gw / 2, y + size * 0.214, gw, gh);
    } else {
      ctx.save();
      ctx.translate(x + size * 0.5, y + size * 0.5);
      ctx.scale(s * 0.94, s * 0.94);
      ctx.translate(-100, -88);
      drawHelmetGoggles(ctx, k.headTilt);
      ctx.restore();
    }
    ctx.restore();
  } else if (accessory === 'crown' && baseKey !== 'cat-acc-crown') {
    const crownBaseX = x + size * 0.5;
    const crownBaseY = y + size * 0.085;
    const crownLift = -breath * 0.55 * s;
    ctx.save();
    ctx.translate(crownBaseX, crownBaseY + crownLift);
    ctx.rotate(rot * 0.18);
    ctx.translate(-crownBaseX, -crownBaseY);
    if (crownOnlyTex) {
      const cw = size * 0.27;
      const ch = cw * (119 / 160);
      const crownY = y + size * (isPoseSprite ? 0.020 : 0.024);
      ctx.drawImage(crownOnlyTex, x + size * 0.5 - cw / 2, crownY, cw, ch);
    } else {
      ctx.save();
      ctx.translate(x + size * 0.5, y + size * 0.5);
      ctx.scale(s * 0.95, s * 0.95);
      ctx.translate(-100, -76);
      drawHelmetCrown(ctx, k.headTilt);
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.restore();
}

const STATE_SPRITE_ADJUST: Record<string, { scale: number; offsetX: number; offsetY: number }> = {
  'cat-state-shock': { scale: 1.04, offsetX: 0, offsetY: 0 },
  'cat-action-drill': { scale: 1.0, offsetX: 0, offsetY: 0 },
  'cat-action-wrench': { scale: 1.0, offsetX: 0, offsetY: 0 },
  'cat-action-patch': { scale: 1.0, offsetX: 0, offsetY: 0 },
  'cat-outfit-raincoat': { scale: 1.0, offsetX: 0, offsetY: 0 },
};

function drawBaseAndBackCape(
  ctx: CanvasRenderingContext2D,
  opts: VectorCatOptions,
  k: CatKinematics,
  baseKey: string,
  baseTex: CanvasImageSource,
  accessory: string,
  breath: number,
  rot: number,
  alpha: number,
): void {
  const { x, y, size, getTexture } = opts;
  if (!getTexture || alpha <= 0.01) return;
  const s = size / 200;
  const isPoseSprite = baseKey.startsWith('cat-pose-');
  const alreadyHasCape = isPoseSprite || baseKey === 'cat-outfit-engineer' || baseKey === 'cat-acc-crown';

  ctx.save();
  ctx.globalAlpha *= alpha;

  // Red cape overlay behind torso/shoulders with soft trailing billow
  if (accessory === 'cape' && !alreadyHasCape) {
    const capeTex = getTexture('cat-acc-cape');
    const capeSway = opts.reducedMotion ? 0 : Math.sin(k.t * 2.1 - 0.55) * 0.022 + rot * 0.22;
    const capeBillowX = 1 + breath * 0.015;
    const shX = x + size * 0.5;
    const shY = y + size * 0.46;
    ctx.save();
    ctx.translate(shX, shY);
    ctx.rotate(capeSway);
    ctx.scale(capeBillowX, 1);
    ctx.translate(-shX, -shY);
    if (capeTex) {
      const capeW = size * 0.64;
      const capeH = capeW * (146 / 220);
      ctx.drawImage(capeTex, x + size * 0.5 - capeW / 2, y + size * 0.455, capeW, capeH);
    } else {
      ctx.save();
      ctx.translate(x + size * 0.5, y + size * 0.5);
      ctx.scale(s * 0.96, s * 0.96);
      ctx.translate(-100, -96);
      drawBackCape(ctx, k.t, k.headTilt);
      ctx.restore();
    }
    ctx.restore();
  }

  if (isPoseSprite) {
    const meta = POSE_SPRITE_METRICS[baseKey] ?? { w: 253, h: 320, cx: 111.5 };
    const drawH = size * 0.822;
    const drawW = drawH * (meta.w / meta.h);
    const drawX = x + size * 0.5 - (meta.cx / meta.w) * drawW;
    const drawY = y + size * 0.916 - drawH;
    ctx.drawImage(baseTex, drawX, drawY, drawW, drawH);
  } else if (STATE_SPRITE_ADJUST[baseKey]) {
    const adj = STATE_SPRITE_ADJUST[baseKey];
    const sized = baseTex as { width?: number; height?: number };
    const imgW = sized.width || 220;
    const imgH = sized.height || 260;
    const drawH = size * 0.86 * adj.scale;
    const drawW = drawH * (imgW / imgH);
    const drawX = x + size * 0.5 - drawW / 2 + adj.offsetX * s;
    const drawY = y + size * 0.916 - drawH + adj.offsetY * s;
    ctx.drawImage(baseTex, drawX, drawY, drawW, drawH);
  } else {
    ctx.drawImage(baseTex, x, y, size, size);
  }

  ctx.restore();
}

function drawTextureCat(ctx: CanvasRenderingContext2D, opts: VectorCatOptions, k: CatKinematics): boolean {
  const { pose, accessory, outfit, x, y, size, timeMs, toolAction, weatherMood, shockKind, getTexture, preferPose, animId, reducedMotion } = opts;
  if (!getTexture) {
    return false;
  }

  const normalizedOutfit = outfit || 'default';
  const isCustomThemedOutfit = normalizedOutfit !== 'default' && normalizedOutfit !== 'vest';
  const crownOnlyTex = accessory === 'crown' ? getTexture('cat-acc-crown-only') : undefined;
  let baseKey: string | undefined;
  // On interactive stage trackers ('home-cat', 'home-speech-cat'), preserve custom themed skins across poses
  const preserveThemedOutfit = isCustomThemedOutfit && Boolean(animId);
  const isSpecialState = Boolean(shockKind || toolAction || weatherMood?.weather === 'rain');
  if (shockKind) {
    baseKey = 'cat-state-shock';
  } else if (toolAction) {
    baseKey = toolAction.tool === 'drill'
      ? 'cat-action-drill'
      : toolAction.tool === 'wrench'
        ? 'cat-action-wrench'
        : 'cat-action-patch';
  } else if (weatherMood?.weather === 'rain') {
    baseKey = 'cat-outfit-raincoat';
  } else if (preferPose && !preserveThemedOutfit) {
    baseKey = POSE_SPRITE_KEYS[pose] ?? 'cat-pose-idle';
  } else if (accessory === 'crown' && !crownOnlyTex && (normalizedOutfit === 'default' || normalizedOutfit === 'vest')) {
    baseKey = 'cat-acc-crown';
  } else if (normalizedOutfit !== 'default') {
    baseKey = OUTFIT_SPRITE_KEYS[normalizedOutfit];
  } else if (pose !== 'idle') {
    baseKey = POSE_SPRITE_KEYS[pose] ?? 'cat-pose-idle';
  } else {
    baseKey = OUTFIT_SPRITE_KEYS.vest;
  }

  let baseTex = baseKey ? getTexture(baseKey) : undefined;
  if (!baseTex && !isSpecialState) {
    const fallbackKey = normalizedOutfit === 'default' ? 'cat-pose-idle' : OUTFIT_SPRITE_KEYS[normalizedOutfit];
    if (fallbackKey && fallbackKey !== baseKey) {
      baseTex = getTexture(fallbackKey);
      if (baseTex) baseKey = fallbackKey;
    }
  }
  if (!baseTex || !baseKey) {
    return false;
  }

  const s = size / 200;
  const breath = reducedMotion ? 0 : computeNaturalBreath(k.t);

  const targetScaleY = reducedMotion
    ? 1
    : pose === 'celebrate'
      ? 1 + Math.sin(k.t * 6.5) * 0.028
      : pose === 'wave'
        ? 1 + breath * 0.012 + Math.sin(k.t * 3.6) * 0.007
        : pose === 'salute'
          ? 1 + breath * 0.010
          : 1 + breath * 0.011;
  const targetRot = reducedMotion
    ? 0
    : pose === 'idle'
      ? Math.sin(k.t * 0.95) * 0.008
      : k.headTilt * 0.42;
  const targetBobY = reducedMotion
    ? 0
    : pose === 'celebrate'
      ? k.bodyBob * 0.55 * s
      : pose === 'wave'
        ? k.bodyBob * 0.28 * s
        : pose === 'salute'
          ? -0.6 * s
          : 0;

  let activeScaleY = targetScaleY;
  let activeRot = targetRot;
  let activeBobY = targetBobY;
  let prevBaseKey: string | null = null;
  let baseBlend = 1;
  let prevAccessory: string | null = null;
  let accBlend = 1;
  let popBounce = 0;

  if (animId) {
    let tracker = catAnimTrackers.get(animId);
    if (!tracker) {
      tracker = {
        currBaseKey: baseKey,
        prevBaseKey: null,
        baseBlend: 1,
        currAccessory: accessory,
        prevAccessory: null,
        accBlend: 1,
        popTimer: 0,
        scaleY: targetScaleY,
        rot: targetRot,
        bobY: targetBobY,
        lastTimeMs: timeMs,
      };
      catAnimTrackers.set(animId, tracker);
    } else {
      const dt = Math.max(0, Math.min(0.08, (timeMs - tracker.lastTimeMs) / 1000));
      tracker.lastTimeMs = timeMs;

      if (baseKey !== tracker.currBaseKey) {
        tracker.prevBaseKey = tracker.currBaseKey;
        tracker.currBaseKey = baseKey;
        tracker.baseBlend = reducedMotion ? 1 : 0;
        tracker.popTimer = reducedMotion ? 0 : 1;
      }
      if (accessory !== tracker.currAccessory) {
        tracker.prevAccessory = tracker.currAccessory;
        tracker.currAccessory = accessory;
        tracker.accBlend = reducedMotion ? 1 : 0;
      }

      if (tracker.baseBlend < 1) {
        tracker.baseBlend = Math.min(1, tracker.baseBlend + dt / 0.24);
        if (tracker.baseBlend >= 1) tracker.prevBaseKey = null;
      }
      if (tracker.accBlend < 1) {
        tracker.accBlend = Math.min(1, tracker.accBlend + dt / 0.22);
        if (tracker.accBlend >= 1) tracker.prevAccessory = null;
      }
      if (tracker.popTimer > 0) {
        tracker.popTimer = Math.max(0, tracker.popTimer - dt / 0.26);
      }

      const damp = reducedMotion ? 1 : 1 - Math.exp(-dt * 14);
      tracker.scaleY += (targetScaleY - tracker.scaleY) * damp;
      tracker.rot += (targetRot - tracker.rot) * damp;
      tracker.bobY += (targetBobY - tracker.bobY) * damp;
    }

    activeScaleY = tracker.scaleY;
    activeRot = tracker.rot;
    activeBobY = tracker.bobY;
    prevBaseKey = tracker.prevBaseKey;
    baseBlend = easeInOutCubic(tracker.baseBlend);
    prevAccessory = tracker.prevAccessory;
    accBlend = easeInOutCubic(tracker.accBlend);
    popBounce = tracker.popTimer > 0 ? Math.sin(tracker.popTimer * Math.PI) * 0.028 : 0;
  }

  const finalScaleY = activeScaleY + popBounce;
  const finalScaleX = 1 / Math.sqrt(Math.max(0.85, finalScaleY));
  const pivotX = x + size * 0.5 + k.shiverX * s;
  const pivotY = y + size * 0.916;

  ctx.save();
  ctx.translate(pivotX, pivotY + activeBobY);
  ctx.rotate(activeRot);
  ctx.scale(finalScaleX, finalScaleY);
  ctx.translate(-pivotX, -pivotY);

  // Smooth crossfade when pose or outfit texture changes
  if (prevBaseKey && prevBaseKey !== baseKey && baseBlend < 1) {
    const prevTex = getTexture(prevBaseKey);
    if (prevTex) {
      const prevAlpha = baseBlend < 0.35 ? 1 : Math.max(0, 1 - (baseBlend - 0.35) / 0.65);
      drawBaseAndBackCape(ctx, opts, k, prevBaseKey, prevTex, accessory, breath, activeRot, prevAlpha);
    }
    drawBaseAndBackCape(ctx, opts, k, baseKey, baseTex, accessory, breath, activeRot, baseBlend);
  } else {
    drawBaseAndBackCape(ctx, opts, k, baseKey, baseTex, accessory, breath, activeRot, 1);
  }

  const hideAccOverlay = baseKey === 'cat-state-shock' || baseKey === 'cat-outfit-raincoat';
  // Smooth accessory equip/unequip transition with independent secondary motion
  if (!hideAccOverlay) {
    if (prevAccessory && prevAccessory !== accessory && accBlend < 1) {
      drawLayeredAccessory(ctx, opts, k, baseKey, prevAccessory, breath, activeRot, 1 - accBlend, 1);
      const popScale = 0.92 + 0.08 * easeOutBack(accBlend);
      drawLayeredAccessory(ctx, opts, k, baseKey, accessory, breath, activeRot, accBlend, popScale);
    } else {
      drawLayeredAccessory(ctx, opts, k, baseKey, accessory, breath, activeRot, 1, 1);
    }
  }

  ctx.restore();

  // Keep interactive sparkles and weather mood FX active above the felt character
  ctx.save();
  ctx.translate(x + size / 2 + k.shiverX * s, y + size / 2);
  ctx.scale(s * 0.94, s * 0.94);
  ctx.translate(-100, -97 + activeBobY * 0.2);
  drawPoseSparks(ctx, pose, k);
  if (k.warmingByLamp || k.weather === 'rain' || k.weather === 'snow') {
    drawWeatherMoodFx(ctx, k);
  }
  ctx.restore();

  return true;
}

export function drawVectorCat(ctx: CanvasRenderingContext2D, opts: VectorCatOptions): void {
  const { pose, x, y, size, timeMs, toolAction, weatherMood, shockKind, reducedMotion } = opts;
  const s = size / 200;
  const k = computeKinematics(pose, timeMs, toolAction, weatherMood, shockKind, reducedMotion);
  if (drawTextureCat(ctx, opts, k)) {
    return;
  }

  const pipeline = buildCatRenderPipeline(opts);

  ctx.save();
  // Unified coordinate mapping anchor: strictly pins base center at (x + size/2, y + size/2)
  // across idle, wave, salute, celebrate with zero baseline vertical position jitter
  ctx.translate(x + size / 2 + k.shiverX * s, y + size / 2);
  ctx.scale(s * 0.94, s * 0.94);
  ctx.translate(-100, -97 + (k.bodyBob * 0.2));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  for (const layer of pipeline) {
    layer.draw(ctx);
  }

  ctx.restore();
}

// ============================================================================
// BODY & ACCESSORY LAYER PRIMITIVES
// ============================================================================

function drawBackCape(ctx: CanvasRenderingContext2D, t: number, headTilt: number): void {
  ctx.save();
  const sway = Math.sin(t * 3.2) * 3 + headTilt * 18;
  const capeGrad = ctx.createLinearGradient(54, 88, 146, 178);
  capeGrad.addColorStop(0, '#f43f5e');
  capeGrad.addColorStop(0.5, '#dc2626');
  capeGrad.addColorStop(1, '#881337');
  ctx.fillStyle = capeGrad;
  ctx.strokeStyle = '#5c1020';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(64, 90);
  ctx.quadraticCurveTo(36, 128, 30 + sway * 0.5, 174);
  ctx.quadraticCurveTo(68, 183, 100 + sway * 0.35, 174);
  ctx.quadraticCurveTo(132, 183, 170 + sway * 0.5, 174);
  ctx.quadraticCurveTo(164, 128, 136, 90);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 228, 230, 0.32)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(57, 114); ctx.quadraticCurveTo(49, 146, 46 + sway * 0.4, 172);
  ctx.moveTo(143, 114); ctx.quadraticCurveTo(151, 146, 154 + sway * 0.4, 172);
  ctx.stroke();

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(33 + sway * 0.48, 169);
  ctx.quadraticCurveTo(68, 178, 100 + sway * 0.35, 169);
  ctx.quadraticCurveTo(132, 178, 167 + sway * 0.48, 169);
  ctx.stroke();
  ctx.restore();
}

function drawTail(ctx: CanvasRenderingContext2D, tailWag: number, shockKind: CatShockKind | null = null): void {
  ctx.save();
  ctx.translate(128, 152);
  ctx.rotate(tailWag);
  if (shockKind) {
    // Puffed-up bottlebrush fur spikes when startled by electric shock!
    ctx.fillStyle = '#c68a53';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.0;
    const spikes: readonly [number, number, number, number, number, number][] = [
      [10, -7, 16, -20, 22, -6],
      [20, -10, 32, -26, 32, -10],
      [29, -15, 48, -28, 38, -16],
      [35, -24, 52, -35, 36, -32],
      [24, 6, 38, 12, 34, -2],
    ];
    for (const [x0, y0, tx, ty, x1, y1] of spikes) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(tx, ty);
      ctx.lineTo(x1, y1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = shockKind ? 21 : 17;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(22, 6, 40, -6, 36, -24);
  ctx.stroke();

  const tailGrad = ctx.createLinearGradient(0, 0, 38, -24);
  tailGrad.addColorStop(0, '#9a683f');
  tailGrad.addColorStop(0.65, '#b67d4c');
  tailGrad.addColorStop(1, '#633c20');
  ctx.strokeStyle = tailGrad;
  ctx.lineWidth = shockKind ? 16 : 12.2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(22, 6, 40, -6, 36, -24);
  ctx.stroke();

  ctx.strokeStyle = '#5a351c';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(15, 1); ctx.lineTo(18, 6);
  ctx.moveTo(28, -5); ctx.lineTo(33, -2);
  ctx.stroke();

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(32, -16); ctx.lineTo(39, -18);
  ctx.stroke();
  ctx.restore();
}

function drawLowerTorsoAndFeet(ctx: CanvasRenderingContext2D, pose: CatPoseId, bodyBob: number): void {
  const torsoGrad = ctx.createRadialGradient(100, 146, 8, 100, 134, 58);
  torsoGrad.addColorStop(0, '#fffaf0');
  torsoGrad.addColorStop(0.65, '#e8d7bd');
  torsoGrad.addColorStop(1, '#9d6a41');
  ctx.fillStyle = torsoGrad;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.ellipse(100, 138, 45, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff9ee';
  ctx.beginPath();
  ctx.ellipse(100, 144, 29, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#6c4223';
  ctx.lineWidth = 3;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(100 + dir * 40, 136);
    ctx.lineTo(100 + dir * 30, 139);
    ctx.moveTo(100 + dir * 39, 146);
    ctx.lineTo(100 + dir * 29, 148);
    ctx.stroke();
  }

  const footLift = pose === 'celebrate' ? Math.max(0, -bodyBob * 0.45) : 0;
  for (const [fx, dir] of [[73, -1], [127, 1]] as const) {
    ctx.save();
    ctx.translate(fx, 173 - footLift);
    const pawGrad = ctx.createLinearGradient(0, -10, 0, 10);
    pawGrad.addColorStop(0, '#fffaf0');
    pawGrad.addColorStop(1, '#decab0');
    ctx.fillStyle = pawGrad;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 9.5, dir * -0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#8b5e3c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-5, 2); ctx.lineTo(-4, 7);
    ctx.moveTo(5, 2); ctx.lineTo(4, 7);
    ctx.stroke();
    ctx.restore();
  }
}

function drawNeckScarf(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(20, 30, 50, 0.24)';
  ctx.beginPath();
  ctx.moveTo(64, 90);
  ctx.quadraticCurveTo(100, 108, 136, 90);
  ctx.lineTo(132, 105);
  ctx.quadraticCurveTo(100, 121, 68, 105);
  ctx.closePath();
  ctx.fill();

  const flutter = Math.sin(t * 3.4) * 2.5;
  const tailGrad = ctx.createLinearGradient(102, 98, 126, 134);
  tailGrad.addColorStop(0, '#2563eb');
  tailGrad.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = tailGrad;
  ctx.strokeStyle = '#172554';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(104, 98);
  ctx.lineTo(124 + flutter, 129);
  ctx.lineTo(107 + flutter * 0.7, 132);
  ctx.lineTo(96, 104);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawLightningBolt(ctx, 111 + flutter * 0.65, 118, 0.55, '#fde047');

  const collarGrad = ctx.createLinearGradient(64, 83, 64, 110);
  collarGrad.addColorStop(0, '#60a5fa');
  collarGrad.addColorStop(0.55, '#2563eb');
  collarGrad.addColorStop(1, '#1d4ed8');
  ctx.fillStyle = collarGrad;
  ctx.beginPath();
  ctx.moveTo(64, 85);
  ctx.quadraticCurveTo(100, 102, 136, 85);
  ctx.lineTo(133, 101);
  ctx.quadraticCurveTo(100, 117, 67, 101);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(71, 98);
  ctx.quadraticCurveTo(100, 112, 129, 98);
  ctx.stroke();
  ctx.restore();
}

function drawCatHead(
  ctx: CanvasRenderingContext2D,
  pose: CatPoseId,
  k: CatKinematics,
  timeMs: number,
): void {
  ctx.save();
  ctx.translate(100, 58);
  ctx.rotate(k.headTilt);

  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(-36, 8);
  ctx.quadraticCurveTo(0, 42, 36, 8);
  ctx.stroke();
  ctx.strokeStyle = '#4b5563';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-33, 10);
  ctx.quadraticCurveTo(0, 39, 33, 10);
  ctx.stroke();

  roundRect(ctx, 16, 22, 10, 6, 2);
  ctx.fillStyle = '#ef4444';
  ctx.fill();
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  if (k.shockKind) {
    // Spiked fried-fur cheek & side tufts flaring outward
    ctx.fillStyle = '#c68a53';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.4;
    for (const dir of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(dir * 32, -10);
      ctx.lineTo(dir * 52, -14);
      ctx.lineTo(dir * 39, -2);
      ctx.lineTo(dir * 54, 4);
      ctx.lineTo(dir * 38, 12);
      ctx.lineTo(dir * 49, 20);
      ctx.lineTo(dir * 30, 18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  const headGrad = ctx.createRadialGradient(0, -4, 6, 0, 2, 43);
  headGrad.addColorStop(0, '#c68a53');
  headGrad.addColorStop(0.68, '#9f683b');
  headGrad.addColorStop(1, '#734523');
  ctx.fillStyle = headGrad;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.ellipse(0, 2, 39, 32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff9ee';
  ctx.beginPath();
  ctx.moveTo(-4, -18);
  ctx.quadraticCurveTo(0, -21, 4, -18);
  ctx.lineTo(10, -2);
  ctx.quadraticCurveTo(33, 1, 35, 13);
  ctx.quadraticCurveTo(22, 30, 0, 31);
  ctx.quadraticCurveTo(-22, 30, -35, 13);
  ctx.quadraticCurveTo(-33, 1, -10, -2);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#5c3419';
  ctx.lineWidth = 2.3;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * 35, -3); ctx.lineTo(dir * 25, 0);
    ctx.moveTo(dir * 36, 4); ctx.lineTo(dir * 27, 6);
    ctx.stroke();
  }

  const blushAlpha = k.shockKind
    ? 0.62
    : pose === 'celebrate' || pose === 'wave' || k.toolPhase === 'operate' || k.warmingByLamp
      ? 0.54
      : k.weather === 'snow'
        ? 0.46
        : 0.32;
  ctx.fillStyle = k.shockKind
    ? `rgba(239, 68, 68, ${blushAlpha})`
    : `rgba(251, 113, 133, ${blushAlpha})`;
  ctx.beginPath();
  ctx.ellipse(-22, 10, 6.2, 3.6, 0, 0, Math.PI * 2);
  ctx.ellipse(22, 10, 6.2, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  const isBlinking = !k.shockKind && (timeMs % 3800) < 130 && pose !== 'celebrate' && !k.toolPhase;
  for (const dir of [-1, 1]) {
    const ex = dir * 15;
    const ey = 0;
    if (k.shockKind) {
      // Wide startled white sclera + alert hazard ring + pinprick trembling pupils
      const ringColor = k.shockKind === 'mix' ? '#a855f7' : '#ef4444';
      const jitterX = Math.sin(k.t * 58 + dir) * 0.9;
      const jitterY = Math.cos(k.t * 47 + dir) * 0.7;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(ex, ey - 1, 8.2, 9.0, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(ex + jitterX, ey - 1 + jitterY, 4.8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#1e120a';
      ctx.beginPath();
      ctx.arc(ex + jitterX, ey - 1 + jitterY, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(ex - 2.3, ey - 3.6, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if ((pose === 'celebrate' && !k.toolPhase) || (k.warmingByLamp && !k.toolPhase) || isBlinking) {
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(ex, ey + 3, 6.8, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else if (pose === 'wave' && !k.toolPhase && dir === 1) {
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ex, ey + 2.5, 6.2, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#d97706';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 7.2, 7.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(ex, ey + 1.5, 5.2, 0.15, Math.PI - 0.15);
      ctx.fill();

      ctx.fillStyle = '#1e120a';
      ctx.beginPath();
      ctx.ellipse(ex, ey - 0.2, 4.4, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex - 2.2, ey - 2.6, 2.2, 0, Math.PI * 2);
      ctx.arc(ex + 2.1, ey + 2.1, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = '#f47287';
  ctx.strokeStyle = '#9d3b4d';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-4, 7.5);
  ctx.quadraticCurveTo(0, 6.2, 4, 7.5);
  ctx.quadraticCurveTo(2.5, 11.5, 0, 12);
  ctx.quadraticCurveTo(-2.5, 11.5, -4, 7.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (k.shockKind) {
    // Comic electric-shocked jagged open mouth
    ctx.fillStyle = '#7f1d1d';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-8, 16);
    ctx.lineTo(-4, 14);
    ctx.lineTo(0, 17);
    ctx.lineTo(4, 14);
    ctx.lineTo(8, 16);
    ctx.quadraticCurveTo(7.5, 25.5, 0, 25.5);
    ctx.quadraticCurveTo(-7.5, 25.5, -8, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    for (const fx of [-4.2, 4.2]) {
      ctx.beginPath();
      ctx.moveTo(fx - 1.6, 15.5);
      ctx.lineTo(fx, 18.8);
      ctx.lineTo(fx + 1.6, 15.5);
      ctx.closePath();
      ctx.fill();
    }
  } else if (pose === 'celebrate' || pose === 'wave' || (k.toolPhase === 'operate' && k.opProgress > 0.45)) {
    ctx.fillStyle = '#7f1d1d';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-7.5, 14.5);
    ctx.quadraticCurveTo(0, 17, 7.5, 14.5);
    ctx.quadraticCurveTo(6.5, 24.5, 0, 24.5);
    ctx.quadraticCurveTo(-6.5, 24.5, -7.5, 14.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(0, 21.2, 4.2, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    for (const fx of [-4.5, 4.5]) {
      ctx.beginPath();
      ctx.moveTo(fx - 1.5, 15);
      ctx.lineTo(fx, 18);
      ctx.lineTo(fx + 1.5, 15);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 12);
    ctx.lineTo(0, 14.5);
    ctx.moveTo(-7.5, 15.5);
    ctx.quadraticCurveTo(-3.8, 19, 0, 14.5);
    ctx.quadraticCurveTo(3.8, 19, 7.5, 15.5);
    ctx.stroke();
  }

  ctx.strokeStyle = k.shockKind ? '#fef08a' : 'rgba(255, 251, 240, 0.9)';
  ctx.lineWidth = k.shockKind ? 1.8 : 1.3;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    if (k.shockKind) {
      ctx.moveTo(dir * 19, 9);
      ctx.lineTo(dir * 29, 4);
      ctx.lineTo(dir * 34, 8);
      ctx.lineTo(dir * 43, 3);
      ctx.moveTo(dir * 20, 15);
      ctx.lineTo(dir * 31, 18);
      ctx.lineTo(dir * 36, 13);
      ctx.lineTo(dir * 44, 17);
    } else {
      ctx.moveTo(dir * 19, 10); ctx.lineTo(dir * 38, 7);
      ctx.moveTo(dir * 20, 13.5); ctx.lineTo(dir * 39, 14.5);
      ctx.moveTo(dir * 18, 17); ctx.lineTo(dir * 36, 21);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawSafetyHelmet(ctx: CanvasRenderingContext2D, accessory: string, headTilt: number): void {
  ctx.save();
  ctx.translate(100, 58);
  ctx.rotate(headTilt);

  const helmetGrad = ctx.createRadialGradient(-8, -28, 4, 0, -14, 46);
  helmetGrad.addColorStop(0, '#ffd4dc');
  helmetGrad.addColorStop(0.55, '#f295a7');
  helmetGrad.addColorStop(1, '#c95e74');
  ctx.fillStyle = helmetGrad;
  ctx.strokeStyle = '#6c2937';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-42, -6);
  ctx.bezierCurveTo(-45, -36, -24, -44, 0, -44);
  ctx.bezierCurveTo(24, -44, 45, -36, 42, -6);
  ctx.lineTo(39, 8);
  ctx.quadraticCurveTo(37, -11, 24, -15);
  ctx.quadraticCurveTo(0, -21, -24, -15);
  ctx.quadraticCurveTo(-37, -11, -39, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(-10, -32, 9, 3.6, -0.35, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.2;
  for (const [rx, ry] of [[0, -36], [-39, -11], [39, -11]] as const) {
    ctx.beginPath();
    ctx.arc(rx, ry, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (accessory !== 'goggles') {
    drawLightningBolt(ctx, 0, -25, 0.72, '#fde047', '#92400e');
  }

  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * 26, -34);
    ctx.rotate(dir * 0.36);

    const coneGrad = ctx.createLinearGradient(-10, 0, 10, 0);
    coneGrad.addColorStop(0, '#d97706');
    coneGrad.addColorStop(0.45, '#fbbf24');
    coneGrad.addColorStop(1, '#b45309');
    ctx.fillStyle = coneGrad;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-10, 6);
    ctx.quadraticCurveTo(-7, -14, 0, -18);
    ctx.quadraticCurveTo(7, -14, 10, 6);
    ctx.quadraticCurveTo(0, 9, -10, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(120, 53, 15, 0.55)';
    ctx.lineWidth = 1.3;
    for (const ry of [-8, -3, 2]) {
      const rw = 5.5 + (ry + 10) * 0.25;
      ctx.beginPath();
      ctx.moveTo(-rw, ry);
      ctx.quadraticCurveTo(0, ry + 2, rw, ry);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawHelmetGoggles(ctx: CanvasRenderingContext2D, headTilt: number): void {
  ctx.save();
  ctx.translate(100, 58);
  ctx.rotate(headTilt);

  ctx.strokeStyle = '#5c391b';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-43, -13);
  ctx.quadraticCurveTo(0, -24, 43, -13);
  ctx.stroke();

  roundRect(ctx, -6, -24, 12, 5, 2);
  ctx.fillStyle = '#b45309';
  ctx.fill();
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  for (const gx of [-17, 17]) {
    const gy = -22;
    ctx.fillStyle = 'rgba(88, 28, 38, 0.28)';
    ctx.beginPath();
    ctx.arc(gx, gy + 2, 12, 0, Math.PI * 2);
    ctx.fill();

    const rim = ctx.createLinearGradient(gx - 11, gy - 11, gx + 11, gy + 11);
    rim.addColorStop(0, '#fde68a');
    rim.addColorStop(0.5, '#d97706');
    rim.addColorStop(1, '#78350f');
    ctx.fillStyle = rim;
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(gx, gy, 11.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const lens = ctx.createRadialGradient(gx - 3, gy - 3, 1, gx, gy, 8.5);
    lens.addColorStop(0, '#e0f2fe');
    lens.addColorStop(0.55, '#38bdf8');
    lens.addColorStop(1, '#0369a1');
    ctx.fillStyle = lens;
    ctx.beginPath();
    ctx.arc(gx, gy, 8.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(gx - 4.2, gy - 3.5);
    ctx.lineTo(gx - 1.2, gy - 5.8);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHelmetCrown(ctx: CanvasRenderingContext2D, headTilt: number): void {
  ctx.save();
  ctx.translate(100, 58);
  ctx.rotate(headTilt);

  ctx.fillStyle = 'rgba(108, 28, 44, 0.28)';
  ctx.beginPath();
  ctx.moveTo(-19, -37);
  ctx.quadraticCurveTo(0, -43, 19, -37);
  ctx.lineTo(17, -34);
  ctx.quadraticCurveTo(0, -39, -17, -34);
  ctx.closePath();
  ctx.fill();

  const goldGrad = ctx.createLinearGradient(-18, -56, 18, -36);
  goldGrad.addColorStop(0, '#fef08a');
  goldGrad.addColorStop(0.45, '#f59e0b');
  goldGrad.addColorStop(1, '#b45309');
  ctx.fillStyle = goldGrad;
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(-18, -37);
  ctx.lineTo(-16, -51);
  ctx.lineTo(-7, -44);
  ctx.lineTo(0, -56);
  ctx.lineTo(7, -44);
  ctx.lineTo(16, -51);
  ctx.lineTo(18, -37);
  ctx.quadraticCurveTo(0, -43, -18, -37);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  for (const [px, py] of [[-16, -51], [0, -56], [16, -51]] as const) {
    ctx.beginPath();
    ctx.arc(px, py, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ef4444';
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, -45, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawPoseSparks(ctx: CanvasRenderingContext2D, pose: CatPoseId, k: CatKinematics): void {
  if (k.shockKind) return;
  if (k.toolPhase === 'operate') {
    const colorA = k.activeTool === 'drill' ? '#fb923c' : k.activeTool === 'wrench' ? '#38bdf8' : '#34d399';
    const pulse = 0.55 + 0.45 * Math.sin(k.t * 14);
    drawSparkStar(ctx, 178, 42, 6.2, colorA, pulse);
    drawSparkStar(ctx, 185, 68, 4.6, '#fde047', 1 - pulse * 0.45);
    return;
  }
  if (pose === 'celebrate') {
    const p1 = 0.55 + 0.45 * Math.sin(k.t * 7);
    const p2 = 0.55 + 0.45 * Math.cos(k.t * 7);
    drawSparkStar(ctx, 22, 42, 6.5, '#fde047', p1);
    drawSparkStar(ctx, 178, 42, 6.5, '#38bdf8', p2);
    drawSparkStar(ctx, 100, 12, 5.2, '#fde047', p1);
  } else if (pose === 'wave') {
    const p1 = 0.5 + 0.5 * Math.sin(k.t * 6);
    drawSparkStar(ctx, 20, 44, 5.8, '#fde047', p1);
    drawSparkStar(ctx, 36, 30, 4.2, '#38bdf8', 1 - p1 * 0.5);
  } else if (pose === 'salute') {
    const p1 = 0.45 + 0.45 * Math.sin(k.t * 4.5);
    drawSparkStar(ctx, 28, 52, 5.0, '#38e8d8', p1);
  }
}

function drawShockArcFx(ctx: CanvasRenderingContext2D, k: CatKinematics): void {
  const accent = k.shockKind === 'mix' ? '#c084fc' : '#ef4444';
  const pulse = 0.65 + 0.35 * Math.sin(k.t * 28);
  ctx.save();
  // Flashing electric aura behind helmet & arms
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3.2;
  ctx.globalAlpha = pulse;
  const bolts: readonly [number, number, number][] = [
    [22, 48, 0.85],
    [176, 46, 0.85],
    [100, 8, 0.72],
  ];
  for (const [bx, by, sc] of bolts) {
    drawLightningBolt(ctx, bx, by, sc, '#fde047', accent);
  }

  // Crackling static arcs across cheeks & helmet rim
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(48, 36);
  ctx.lineTo(36, 28);
  ctx.lineTo(42, 18);
  ctx.lineTo(29, 10);
  ctx.moveTo(152, 36);
  ctx.lineTo(164, 28);
  ctx.lineTo(158, 18);
  ctx.lineTo(171, 10);
  ctx.stroke();

  // Sharp crimson/violet shock spark stars
  drawSparkStar(ctx, 32, 92, 6.2, accent, pulse);
  drawSparkStar(ctx, 168, 92, 6.2, '#38bdf8', 1 - pulse * 0.35);
  ctx.restore();
}

// ============================================================================
// CLOTHING TORSO LAYER
// ============================================================================

function drawOutfitTorso(ctx: CanvasRenderingContext2D, outfit: string, timeMs: number): void {
  const traceTorso = () => {
    ctx.beginPath();
    ctx.moveTo(64, 86);
    ctx.quadraticCurveTo(100, 96, 136, 86);
    ctx.quadraticCurveTo(143, 114, 148, 148);
    ctx.quadraticCurveTo(124, 158, 100, 155);
    ctx.quadraticCurveTo(76, 158, 52, 148);
    ctx.quadraticCurveTo(57, 114, 64, 86);
    ctx.closePath();
  };

  if (outfit === 'overalls') {
    traceTorso();
    ctx.fillStyle = '#fef6e4';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.6;
    ctx.fill();
    ctx.stroke();

    const ovGrad = ctx.createLinearGradient(54, 88, 54, 156);
    ovGrad.addColorStop(0, '#fbbf24');
    ovGrad.addColorStop(0.5, '#f59e0b');
    ovGrad.addColorStop(1, '#d97706');
    ctx.fillStyle = ovGrad;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(68, 86);
    ctx.lineTo(80, 86);
    ctx.lineTo(81, 105);
    ctx.lineTo(119, 105);
    ctx.lineTo(120, 86);
    ctx.lineTo(132, 86);
    ctx.lineTo(145, 148);
    ctx.quadraticCurveTo(100, 159, 55, 148);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.2;
    roundRect(ctx, 59, 133, 82, 7.5, 3);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.fillStyle = '#cbd5e1';
    ctx.lineWidth = 1.3;
    roundRect(ctx, 105, 101, 5, 13, 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(107.5, 100.5, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    roundRect(ctx, 82, 111, 36, 17, 4);
    ctx.fillStyle = '#ea580c';
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.4;
    for (const bx of [76, 124]) {
      ctx.beginPath();
      ctx.arc(bx, 106, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    return;
  }

  if (outfit === 'hoodie') {
    traceTorso();
    const grad = ctx.createLinearGradient(52, 84, 52, 158);
    grad.addColorStop(0, '#fda4af');
    grad.addColorStop(0.5, '#fb7185');
    grad.addColorStop(1, '#e11d48');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#881337';
    ctx.lineWidth = 2.6;
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#fff1f2';
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(67, 87);
    ctx.quadraticCurveTo(100, 102, 133, 87);
    ctx.stroke();

    ctx.strokeStyle = '#ffe4e6';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(91, 95); ctx.lineTo(89, 113);
    ctx.moveTo(109, 95); ctx.lineTo(111, 113);
    ctx.stroke();

    roundRect(ctx, 72, 126, 56, 22, 8);
    ctx.fillStyle = '#be123c';
    ctx.fill();
    ctx.strokeStyle = '#fda4af';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    drawLightningBolt(ctx, 100, 113, 0.85, '#fde047', '#9f1239');
    return;
  }

  if (outfit === 'tuxedo') {
    traceTorso();
    const tuxGrad = ctx.createLinearGradient(52, 84, 52, 158);
    tuxGrad.addColorStop(0, '#334155');
    tuxGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = tuxGrad;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2.6;
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(78, 86);
    ctx.lineTo(122, 86);
    ctx.lineTo(100, 133);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(68, 86); ctx.lineTo(82, 86); ctx.lineTo(98, 132); ctx.lineTo(78, 116); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(132, 86); ctx.lineTo(118, 86); ctx.lineTo(102, 132); ctx.lineTo(122, 116); ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(85, 89); ctx.lineTo(100, 95); ctx.lineTo(85, 101); ctx.closePath();
    ctx.moveTo(115, 89); ctx.lineTo(100, 95); ctx.lineTo(115, 101); ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(100, 95, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    for (const by of [136, 146]) {
      ctx.beginPath();
      ctx.arc(100, by, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    drawLightningBolt(ctx, 121, 126, 0.55, '#fbbf24');
    return;
  }

  if (outfit === 'astronaut') {
    traceTorso();
    const astroGrad = ctx.createLinearGradient(52, 84, 52, 158);
    astroGrad.addColorStop(0, '#f8fafc');
    astroGrad.addColorStop(0.55, '#e0f2fe');
    astroGrad.addColorStop(1, '#bae6fd');
    ctx.fillStyle = astroGrad;
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2.6;
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(66, 94);
    ctx.quadraticCurveTo(100, 107, 134, 94);
    ctx.moveTo(60, 134);
    ctx.quadraticCurveTo(100, 142, 140, 134);
    ctx.stroke();

    roundRect(ctx, 55, 139, 90, 10, 4);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    roundRect(ctx, 91, 138, 18, 12, 3);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.stroke();

    const pulse = 0.72 + 0.28 * Math.sin(timeMs / 220);
    const halo = ctx.createRadialGradient(100, 118, 2, 100, 118, 18);
    halo.addColorStop(0, `rgba(56, 189, 248, ${0.55 * pulse})`);
    halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(100, 118, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(14, 165, 233, ${0.85 + 0.15 * pulse})`;
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(100, 118, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawLightningBolt(ctx, 100, 118, 0.78, '#ffffff');
    return;
  }

  if (outfit === 'engineer') {
    // Master Electrician Tech Coveralls (猫咪专属传奇电工服)
    traceTorso();
    const engGrad = ctx.createLinearGradient(52, 84, 52, 158);
    engGrad.addColorStop(0, '#0f3a60');
    engGrad.addColorStop(0.55, '#0a2540');
    engGrad.addColorStop(1, '#071a2e');
    ctx.fillStyle = engGrad;
    ctx.strokeStyle = '#030f1c';
    ctx.lineWidth = 2.6;
    ctx.fill();
    ctx.stroke();

    // High-visibility cyan & amber collar trim
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(76, 86);
    ctx.lineTo(100, 103);
    ctx.lineTo(124, 86);
    ctx.lineTo(118, 97);
    ctx.lineTo(100, 109);
    ctx.lineTo(82, 97);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Reflective safety shoulder & chest straps
    for (const side of [-1, 1] as const) {
      const sx = 100 + side * 24;
      roundRect(ctx, sx - 5, 88, 10, 44, 3);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      roundRect(ctx, sx - 2.5, 92, 5, 36, 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
    }

    // Center glowing master electrician crest
    const crestPulse = 0.78 + 0.22 * Math.sin(timeMs / 240);
    const crestGlow = ctx.createRadialGradient(100, 116, 2, 100, 116, 15);
    crestGlow.addColorStop(0, `rgba(253, 224, 71, ${0.65 * crestPulse})`);
    crestGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = crestGlow;
    ctx.beginPath();
    ctx.arc(100, 116, 15, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(100, 116, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawLightningBolt(ctx, 100, 116, 0.74, '#fef08a', '#78350f');

    // Heavy-duty leather utility tool belt + pouches
    roundRect(ctx, 54, 134, 92, 11, 4);
    ctx.fillStyle = '#92400e';
    ctx.fill();
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Left & right utility belt pouches
    roundRect(ctx, 60, 132, 18, 15, 3.5);
    ctx.fillStyle = '#d97706';
    ctx.fill();
    ctx.stroke();
    roundRect(ctx, 122, 132, 18, 15, 3.5);
    ctx.fillStyle = '#d97706';
    ctx.fill();
    ctx.stroke();

    // Glowing gold-cyan belt buckle
    roundRect(ctx, 90, 132, 20, 14, 3);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.stroke();
    roundRect(ctx, 95, 136, 10, 6, 1.5);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    return;
  }

  // Default: Classic Blue Denim Electrician Vest
  traceTorso();
  ctx.fillStyle = '#fff8ec';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.6;
  ctx.fill();
  ctx.stroke();

  const vestGrad = ctx.createLinearGradient(54, 84, 146, 156);
  vestGrad.addColorStop(0, '#6d98c2');
  vestGrad.addColorStop(0.55, '#4b79a1');
  vestGrad.addColorStop(1, '#315577');
  ctx.fillStyle = vestGrad;
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(64, 86);
  ctx.lineTo(84, 87);
  ctx.lineTo(100, 106);
  ctx.lineTo(116, 87);
  ctx.lineTo(136, 86);
  ctx.quadraticCurveTo(143, 114, 148, 148);
  ctx.quadraticCurveTo(124, 158, 102, 154);
  ctx.lineTo(102, 106);
  ctx.lineTo(98, 106);
  ctx.lineTo(98, 154);
  ctx.quadraticCurveTo(76, 158, 52, 148);
  ctx.quadraticCurveTo(57, 114, 64, 86);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(100, 106);
  ctx.lineTo(100, 153);
  ctx.stroke();

  for (const px of [68, 111]) {
    roundRect(ctx, px, 112, 21, 14, 3);
    ctx.fillStyle = '#5a87b3';
    ctx.fill();
    ctx.strokeStyle = '#244566';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    roundRect(ctx, px - 1, 130, 23, 14, 3);
    ctx.fill();
    ctx.stroke();
  }
  drawLightningBolt(ctx, 121.5, 119, 0.56, '#fde047', '#92400e');
}

// ============================================================================
// ARTICULATED ARMS, SLEEVES, PAWS, TOOLBOX & ANIMATED ELECTRICIAN TOOLS
// ============================================================================

const ARM_LEN = 36;

function hasSingleArmSleeve(outfit: string): boolean {
  return outfit === 'hoodie' || outfit === 'tuxedo' || outfit === 'overalls' || outfit === 'astronaut' || outfit === 'engineer';
}

function hasUpperArmSleeve(outfit: string): boolean {
  return hasSingleArmSleeve(outfit);
}

function hasForearmSleeve(outfit: string): boolean {
  return outfit === 'hoodie' || outfit === 'tuxedo' || outfit === 'astronaut' || outfit === 'engineer';
}

function drawArmFurSegment(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  angle: number,
  side: -1 | 1,
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);

  ctx.fillStyle = '#9c673b';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.6;
  roundRect(ctx, -9.5, -6, 19, ARM_LEN, 9.5);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#5c3419';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(side * 8, 12); ctx.lineTo(0, 13.5);
  ctx.moveTo(side * 8, 20); ctx.lineTo(-side * 1, 21.5);
  ctx.stroke();
  ctx.restore();
}

function drawArmSleeveSegment(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  angle: number,
  outfit: string,
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);

  if (outfit === 'hoodie') {
    const sleeveGrad = ctx.createLinearGradient(-10, -6, 10, 24);
    sleeveGrad.addColorStop(0, '#fda4af');
    sleeveGrad.addColorStop(1, '#e11d48');
    ctx.fillStyle = sleeveGrad;
    ctx.strokeStyle = '#881337';
    ctx.lineWidth = 2.4;
    roundRect(ctx, -10.5, -7, 21, 31, 9);
    ctx.fill();
    ctx.stroke();

    roundRect(ctx, -10, 19, 20, 6.5, 3);
    ctx.fillStyle = '#fff1f2';
    ctx.fill();
    ctx.stroke();
  } else if (outfit === 'tuxedo') {
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2.4;
    roundRect(ctx, -10.5, -7, 21, 31, 9);
    ctx.fill();
    ctx.stroke();

    roundRect(ctx, -9.5, 21, 19, 4.5, 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.stroke();
  } else if (outfit === 'overalls') {
    ctx.fillStyle = '#fef6e4';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.4;
    roundRect(ctx, -11, -7, 22, 18, 8);
    ctx.fill();
    ctx.stroke();
  } else if (outfit === 'astronaut') {
    ctx.fillStyle = '#e0f2fe';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2.4;
    roundRect(ctx, -11.5, -8, 23, 20, 9);
    ctx.fill();
    ctx.stroke();
    roundRect(ctx, -10, 20, 20, 5.5, 2.5);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.stroke();
  } else if (outfit === 'engineer') {
    ctx.fillStyle = '#0f3a60';
    ctx.strokeStyle = '#030f1c';
    ctx.lineWidth = 2.4;
    roundRect(ctx, -11, -7, 22, 31, 9);
    ctx.fill();
    ctx.stroke();
    roundRect(ctx, -10.5, 19, 21, 5.5, 2.5);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.restore();
}

function drawArmPawSegment(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  angle: number,
  showPads: boolean,
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);

  ctx.fillStyle = '#fff9ee';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(0, ARM_LEN - 3, 10.5, 9.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (showPads) {
    ctx.fillStyle = '#f9a8b8';
    ctx.beginPath();
    ctx.ellipse(0, ARM_LEN - 1.5, 4.4, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const [bx, by] of [[-4.8, ARM_LEN - 6.8], [0, ARM_LEN - 8.2], [4.8, ARM_LEN - 6.8]] as const) {
      ctx.beginPath();
      ctx.arc(bx, by, 1.85, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = '#a87d56';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-3.5, ARM_LEN + 1); ctx.lineTo(-3, ARM_LEN + 5.5);
    ctx.moveTo(3.5, ARM_LEN + 1); ctx.lineTo(3, ARM_LEN + 5.5);
    ctx.stroke();
  }
  ctx.restore();
}

function drawToolGrippingPaw(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  angle: number,
  raised: boolean,
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);

  // Cream paw behind the tool layer (tool always renders strictly above this hand layer)
  ctx.fillStyle = '#fff9ee';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(0.5, ARM_LEN - 2.5, 10.2, 8.8, 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Soft pink palm bean visible when reaching or hoisting
  if (raised) {
    ctx.fillStyle = '#f9a8b8';
    ctx.beginPath();
    ctx.ellipse(0.5, ARM_LEN - 2.5, 4.0, 3.0, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Miniature red-and-navy Electrician Toolbox that pops beside the cat's right hip
 * whenever the cat grabs a tool (drill / wrench / screwdriver).
 */
function drawToolboxProp(
  ctx: CanvasRenderingContext2D,
  alpha: number,
  openScale: number,
  activeTool: CatToolId,
): void {
  ctx.save();
  ctx.globalAlpha = clamp01(alpha);
  ctx.translate(166, 152);
  const scale = 0.72 + 0.28 * clamp01(openScale);
  ctx.scale(scale, scale);

  // Contact shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 17, 22, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Toolbox main lower steel body
  const boxGrad = ctx.createLinearGradient(-19, -4, -19, 16);
  boxGrad.addColorStop(0, '#ef4444');
  boxGrad.addColorStop(1, '#991b1b');
  ctx.fillStyle = boxGrad;
  ctx.strokeStyle = '#450a0a';
  ctx.lineWidth = 2;
  roundRect(ctx, -19, -3, 38, 19, 3.5);
  ctx.fill();
  ctx.stroke();

  // Dark inner tray shadow & spare mini tool tips peeking out
  roundRect(ctx, -15, -5, 30, 5, 1.5);
  ctx.fillStyle = '#1e293b';
  ctx.fill();

  // Color-coded compartment glow for the active tool being grabbed
  const glowColor = activeTool === 'drill' ? '#fbbf24' : activeTool === 'wrench' ? '#38bdf8' : '#34d399';
  ctx.fillStyle = glowColor;
  ctx.globalAlpha = clamp01(alpha) * 0.45;
  ctx.beginPath();
  ctx.ellipse(0, -4, 14, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = clamp01(alpha);

  // Flipped-open upper lid with silver carrying handle
  ctx.save();
  ctx.translate(-18, -3);
  ctx.rotate(-0.62 * clamp01(openScale));
  roundRect(ctx, 0, -9, 36, 8, 3);
  ctx.fillStyle = '#dc2626';
  ctx.fill();
  ctx.strokeStyle = '#450a0a';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Silver handle arch
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(11, -9);
  ctx.lineTo(13, -13);
  ctx.lineTo(23, -13);
  ctx.lineTo(25, -9);
  ctx.stroke();
  ctx.restore();

  // Gold latch + lightning emblem on front face
  roundRect(ctx, -4, -1, 8, 5, 1.5);
  ctx.fillStyle = '#fde047';
  ctx.fill();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  drawLightningBolt(ctx, 0, 9.5, 0.48, '#fef08a');

  ctx.restore();
}

/**
 * Dispatcher for the active handheld electrician tool layer (`prop:tool-*`).
 * Always rendered strictly ABOVE `body:right-paw`!
 */
function drawHeldElectricianTool(
  ctx: CanvasRenderingContext2D,
  k: CatKinematics,
  pose: CatPoseId,
  timeMs: number,
): void {
  // Smooth scale/opacity interpolation when pulling out of toolbox
  const pull = k.toolPhase === 'grab' ? k.grabPull : 1;
  if (k.toolPhase === 'grab' && pull <= 0.02) return;

  ctx.save();
  ctx.translate(k.rightShoulderX, k.shoulderY);
  ctx.rotate(k.rightAngle);
  ctx.translate(0, ARM_LEN - 3);

  if (k.toolPhase === 'grab') {
    ctx.globalAlpha = Math.min(1, pull * 1.6);
    const s = 0.68 + 0.32 * easeOutBack(pull);
    ctx.scale(s, s);
  }

  if (k.activeTool === 'wrench') {
    drawToolWrench(ctx, k, timeMs);
  } else if (k.activeTool === 'screwdriver') {
    drawToolScrewdriver(ctx, k, timeMs);
  } else {
    drawToolDrill(ctx, k, pose, timeMs);
  }

  ctx.restore();
}

/**
 * Dedicated Animated Frame Set 1: Cordless Electric Drill (`电钻`)
 * Features percussive axial vibration, scrolling spiral bit flutes & arc sparks.
 */
function drawToolDrill(
  ctx: CanvasRenderingContext2D,
  k: CatKinematics,
  pose: CatPoseId,
  timeMs: number,
): void {
  const isOperate = k.toolPhase === 'operate';
  const drillRot = isOperate ? 1.08 : pose === 'celebrate' ? 1.15 : 0.22;
  const vibrateX = isOperate ? Math.sin(k.opProgress * 58) * 1.7 : 0;
  const vibrateY = isOperate ? Math.cos(k.opProgress * 49) * 0.9 : 0;

  ctx.save();
  ctx.rotate(drillRot);
  ctx.translate(vibrateX, vibrateY);

  // Insulated grip handle + battery foot
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  roundRect(ctx, -3.5, -3, 8, 14, 3);
  ctx.fill();
  ctx.stroke();

  roundRect(ctx, -6, 9, 13.5, 5.5, 2.2);
  ctx.fillStyle = '#334155';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(-3.5, 9.5, 8.5, 1.8);

  // Trigger button (pulled during operate)
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(isOperate ? 3.5 : 4.5, 1, 2.5, 3.5);

  // Amber-yellow motor housing
  const bodyGrad = ctx.createLinearGradient(-10, -14, -10, -1);
  bodyGrad.addColorStop(0, '#fde047');
  bodyGrad.addColorStop(0.55, '#f59e0b');
  bodyGrad.addColorStop(1, '#d97706');
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.7;
  roundRect(ctx, -10, -14, 23, 12.5, 4.5);
  ctx.fill();
  ctx.stroke();

  // Slate rear cap & cooling vents
  ctx.fillStyle = '#334155';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.3;
  roundRect(ctx, -10.5, -13, 5.5, 10.5, 2.5);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-2, -11); ctx.lineTo(1, -11);
  ctx.moveTo(-2, -8.5); ctx.lineTo(1, -8.5);
  ctx.stroke();

  // Flashing cyan charge LED
  const ledAlpha = isOperate ? 0.65 + 0.35 * Math.sin(timeMs / 40) : 1;
  ctx.fillStyle = `rgba(56, 189, 248, ${ledAlpha})`;
  ctx.beginPath();
  ctx.arc(7.5, -5.2, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Keyless metallic chuck
  const chuckGrad = ctx.createLinearGradient(13, -12, 13, -3.5);
  chuckGrad.addColorStop(0, '#e2e8f0');
  chuckGrad.addColorStop(0.5, '#94a3b8');
  chuckGrad.addColorStop(1, '#475569');
  ctx.fillStyle = chuckGrad;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.4;
  roundRect(ctx, 12.5, -11.5, 5.5, 7.5, 1.5);
  ctx.fill();
  ctx.stroke();

  // Spiral steel drill bit
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(18, -9.4);
  ctx.lineTo(28.5, -8.2);
  ctx.lineTo(30.5, -7.75);
  ctx.lineTo(28.5, -7.3);
  ctx.lineTo(18, -6.1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Scrolling spiral flute stripes to animate rapid rotation
  const fluteShift = isOperate ? ((timeMs / 35) % 1) * 3.4 : 0;
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let fx = 19.2 + fluteShift; fx < 27.5; fx += 3.4) {
    ctx.moveTo(fx, -9.0);
    ctx.lineTo(fx + 1.8, -6.5);
  }
  ctx.stroke();

  // Impact electric spark arcs & spinning burst at drill bit tip
  if (isOperate) {
    const glow = 0.7 + 0.3 * Math.sin(timeMs / 55);
    ctx.strokeStyle = `rgba(251, 146, 60, ${glow})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(31.5, -7.8, 5 + Math.sin(k.opProgress * 28) * 1.8, -1.1, 1.1);
    ctx.stroke();
    drawSparkStar(ctx, 32, -7.8, 5.2, '#fde047', glow);
  } else if (pose === 'celebrate') {
    const glow = 0.6 + 0.4 * Math.sin(timeMs / 95);
    drawSparkStar(ctx, 31, -7.8, 4.8, '#38bdf8', glow);
  }

  ctx.restore();
}

/**
 * Dedicated Animated Frame Set 2: Chrome-Vanadium Electrician Wrench (`扳手`)
 * Features ratcheting back-and-forth torque motion and golden torque ring FX.
 */
function drawToolWrench(
  ctx: CanvasRenderingContext2D,
  k: CatKinematics,
  timeMs: number,
): void {
  const isOperate = k.toolPhase === 'operate';
  const torqueTurn = isOperate ? Math.sin(k.opProgress * Math.PI * 5) * 0.42 : 0.12;

  ctx.save();
  ctx.rotate(1.12 + torqueTurn);

  // Blue rubberized insulated grip
  const gripGrad = ctx.createLinearGradient(-4, -5, -4, 14);
  gripGrad.addColorStop(0, '#38bdf8');
  gripGrad.addColorStop(1, '#1d4ed8');
  ctx.fillStyle = gripGrad;
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 1.6;
  roundRect(ctx, -4.5, -5, 9, 18, 4);
  ctx.fill();
  ctx.stroke();

  // Brushed chrome steel shaft
  const steelGrad = ctx.createLinearGradient(-4, -24, 4, -24);
  steelGrad.addColorStop(0, '#94a3b8');
  steelGrad.addColorStop(0.5, '#f8fafc');
  steelGrad.addColorStop(1, '#64748b');
  ctx.fillStyle = steelGrad;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  roundRect(ctx, -3.5, -24, 7, 21, 2.5);
  ctx.fill();
  ctx.stroke();

  // Iconic Open-End U-Jaw Head at top (-29)
  ctx.fillStyle = steelGrad;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, -29, 9.2, Math.PI * 0.72, Math.PI * 0.28, true);
  ctx.lineTo(4.2, -33.5);
  ctx.lineTo(3.8, -27);
  ctx.quadraticCurveTo(0, -24.5, -3.8, -27);
  ctx.lineTo(-4.2, -33.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Animated metallic torque motion arcs & cyan sparks while ratcheting
  if (isOperate) {
    const pulse = 0.65 + 0.35 * Math.sin(timeMs / 65);
    ctx.strokeStyle = `rgba(56, 189, 248, ${pulse})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -29, 13, -2.5, -0.6);
    ctx.stroke();
    ctx.strokeStyle = `rgba(253, 224, 71, ${pulse})`;
    ctx.beginPath();
    ctx.arc(0, -29, 13, 0.2, 1.3);
    ctx.stroke();
    drawSparkStar(ctx, 8, -36, 4.6, '#38bdf8', pulse);
  }

  ctx.restore();
}

/**
 * Dedicated Animated Frame Set 3: Insulated Electrician Screwdriver (`螺丝刀`)
 * Features rapid axial tightening plunge + scrolling specular twist lines on shaft.
 */
function drawToolScrewdriver(
  ctx: CanvasRenderingContext2D,
  k: CatKinematics,
  timeMs: number,
): void {
  const isOperate = k.toolPhase === 'operate';
  const plungeY = isOperate ? Math.sin(k.opProgress * Math.PI * 4) * 3.2 : 0;

  ctx.save();
  ctx.rotate(1.18);
  ctx.translate(0, plungeY);

  // Amber & emerald translucent insulated handle gripped in palm
  const handleGrad = ctx.createLinearGradient(-5.5, -10, 5.5, -10);
  handleGrad.addColorStop(0, '#059669');
  handleGrad.addColorStop(0.5, '#34d399');
  handleGrad.addColorStop(1, '#047857');
  ctx.fillStyle = handleGrad;
  ctx.strokeStyle = '#064e3b';
  ctx.lineWidth = 1.6;
  roundRect(ctx, -5, -11, 10, 21, 4.5);
  ctx.fill();
  ctx.stroke();

  // Gold insulated collar bolster
  roundRect(ctx, -5.8, -13.5, 11.6, 4.2, 1.8);
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Vertical grip flutes scrolling sideways to show wrist rotation
  const spinShift = isOperate ? Math.sin(timeMs / 45) * 2.2 : 0;
  ctx.strokeStyle = 'rgba(236, 253, 245, 0.72)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(spinShift - 1.8, -8); ctx.lineTo(spinShift - 1.8, 7);
  ctx.moveTo(spinShift + 1.8, -8); ctx.lineTo(spinShift + 1.8, 7);
  ctx.stroke();

  // Magnetized chrome screwdriver shaft
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.4;
  roundRect(ctx, -1.8, -32, 3.6, 19, 1);
  ctx.fill();
  ctx.stroke();

  // Blackened Phillips magnetic tip
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(-2.4, -32);
  ctx.lineTo(2.4, -32);
  ctx.lineTo(1.2, -37.5);
  ctx.lineTo(-1.2, -37.5);
  ctx.closePath();
  ctx.fill();

  // Spin rings & calibration glow stars at tip while operating
  if (isOperate) {
    const pulse = 0.65 + 0.35 * Math.sin(timeMs / 60);
    ctx.strokeStyle = `rgba(52, 211, 153, ${pulse})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, -35, 7.5, 3, 0, 0, Math.PI * 1.4);
    ctx.stroke();
    drawSparkStar(ctx, 0, -40, 5.0, '#34d399', pulse);
  }

  ctx.restore();
}

// ============================================================================
// SALUTE ARM DECOUPLED BODY & CLOTHING LAYERS
// ============================================================================

function drawSaluteUpperArmFur(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(63, 97);
  ctx.quadraticCurveTo(46, 98, 34, 90);
  ctx.stroke();

  ctx.strokeStyle = '#9c673b';
  ctx.lineWidth = 17;
  ctx.beginPath();
  ctx.moveTo(63, 97);
  ctx.quadraticCurveTo(46, 98, 34, 90);
  ctx.stroke();
  ctx.restore();
}

function drawSaluteUpperArmSleeve(ctx: CanvasRenderingContext2D, outfit: string): void {
  ctx.save();
  if (outfit === 'hoodie' || outfit === 'tuxedo') {
    ctx.strokeStyle = outfit === 'hoodie' ? '#881337' : '#090d16';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(63, 97);
    ctx.quadraticCurveTo(46, 98, 34, 90);
    ctx.stroke();
    ctx.strokeStyle = outfit === 'hoodie' ? '#fb7185' : '#1e293b';
    ctx.lineWidth = 16.5;
    ctx.stroke();
  } else if (outfit === 'overalls') {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(63, 97);
    ctx.quadraticCurveTo(46, 98, 34, 90);
    ctx.stroke();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 16.5;
    ctx.stroke();
  } else if (outfit === 'astronaut') {
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(63, 97);
    ctx.quadraticCurveTo(46, 98, 34, 90);
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 16.5;
    ctx.stroke();
  } else if (outfit === 'engineer') {
    ctx.strokeStyle = '#030f1c';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(63, 97);
    ctx.quadraticCurveTo(46, 98, 34, 90);
    ctx.stroke();
    ctx.strokeStyle = '#0f3a60';
    ctx.lineWidth = 16.5;
    ctx.stroke();
  }
  ctx.restore();
}

function drawSaluteForearmFur(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 21;
  ctx.beginPath();
  ctx.moveTo(34, 90);
  ctx.quadraticCurveTo(36, 71, 52, 49);
  ctx.stroke();

  ctx.strokeStyle = '#9c673b';
  ctx.lineWidth = 16.5;
  ctx.beginPath();
  ctx.moveTo(34, 90);
  ctx.quadraticCurveTo(36, 71, 52, 49);
  ctx.stroke();
  ctx.restore();
}

function drawSaluteForearmSleeve(ctx: CanvasRenderingContext2D, outfit: string): void {
  const sx = 34;
  const sy = 90;
  const ex = 38;
  const ey = 74;
  const px = 52;
  const py = 49;
  const cx = px * 0.55 + ex * 0.45;
  const cy = py * 0.55 + ey * 0.45;

  ctx.save();
  if (outfit === 'hoodie') {
    ctx.strokeStyle = '#881337';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy); ctx.quadraticCurveTo(ex - 2, ey + 4, cx, cy);
    ctx.stroke();
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 16.5;
    ctx.stroke();

    ctx.strokeStyle = '#881337';
    ctx.lineWidth = 7.2;
    ctx.beginPath();
    ctx.moveTo(cx - 5.5, cy - 3.6); ctx.lineTo(cx + 5.5, cy + 3.6);
    ctx.stroke();
    ctx.strokeStyle = '#fff1f2';
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.moveTo(cx - 5.5, cy - 3.6); ctx.lineTo(cx + 5.5, cy + 3.6);
    ctx.stroke();
  } else if (outfit === 'tuxedo') {
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy); ctx.quadraticCurveTo(ex - 2, ey + 4, cx, cy);
    ctx.stroke();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 16.5;
    ctx.stroke();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 3.4); ctx.lineTo(cx + 5, cy + 3.4);
    ctx.stroke();
  } else if (outfit === 'overalls') {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy); ctx.quadraticCurveTo(ex - 2, ey + 4, cx, cy);
    ctx.stroke();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 16.5;
    ctx.stroke();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 6.8;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 3.4); ctx.lineTo(cx + 5, cy + 3.4);
    ctx.stroke();
    ctx.strokeStyle = '#fef6e4';
    ctx.lineWidth = 4.0;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 3.4); ctx.lineTo(cx + 5, cy + 3.4);
    ctx.stroke();
  } else if (outfit === 'astronaut') {
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy); ctx.quadraticCurveTo(ex - 2, ey + 4, cx, cy);
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 16.5;
    ctx.stroke();
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 3.4); ctx.lineTo(cx + 5, cy + 3.4);
    ctx.stroke();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 3.4); ctx.lineTo(cx + 5, cy + 3.4);
    ctx.stroke();
  } else if (outfit === 'engineer') {
    ctx.strokeStyle = '#030f1c';
    ctx.lineWidth = 20.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy); ctx.quadraticCurveTo(ex - 2, ey + 4, cx, cy);
    ctx.stroke();
    ctx.strokeStyle = '#0f3a60';
    ctx.lineWidth = 16.5;
    ctx.stroke();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 3.4); ctx.lineTo(cx + 5, cy + 3.4);
    ctx.stroke();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 3.4); ctx.lineTo(cx + 5, cy + 3.4);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSalutePaw(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.fillStyle = '#fff9ee';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(53, 47, 10.5, 8.2, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#a87d56';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(56, 43); ctx.lineTo(60, 44.5);
  ctx.moveTo(56, 48); ctx.lineTo(60, 49);
  ctx.stroke();
  ctx.restore();
}

// ============================================================================
// WEATHER MOOD LAYERS (YELLOW WATERPROOF RAINCOAT, RAINHOOD, WARMTH & BREATH FX)
// ============================================================================

function drawSaluteUpperRaincoatSleeve(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(254, 249, 195, 0.28)';
  ctx.lineWidth = 22.5;
  ctx.beginPath();
  ctx.moveTo(63, 97);
  ctx.quadraticCurveTo(46, 98, 34, 90);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(234, 179, 8, 0.45)';
  ctx.lineWidth = 18.5;
  ctx.stroke();
  ctx.restore();
}

function drawSaluteForearmRaincoatSleeve(ctx: CanvasRenderingContext2D): void {
  const sx = 34;
  const sy = 90;
  const ex = 38;
  const ey = 74;
  const px = 52;
  const py = 49;
  const cx = px * 0.58 + ex * 0.42;
  const cy = py * 0.58 + ey * 0.42;

  ctx.save();
  ctx.strokeStyle = 'rgba(254, 249, 195, 0.28)';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(ex - 2, ey + 4, cx, cy);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(234, 179, 8, 0.45)';
  ctx.lineWidth = 18;
  ctx.stroke();

  // Yellow waterproof cuff ring
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 5.2;
  ctx.beginPath();
  ctx.moveTo(cx - 6, cy - 3.6);
  ctx.lineTo(cx + 6, cy + 3.6);
  ctx.stroke();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.restore();
}

function drawWeatherRaincoatTorso(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.save();
  // Translucent clear-vinyl electrician poncho with bright yellow waterproof trim
  // so every equipped workshop outfit remains clearly visible underneath
  const coatGrad = ctx.createLinearGradient(50, 84, 150, 158);
  coatGrad.addColorStop(0, 'rgba(254, 249, 195, 0.24)');
  coatGrad.addColorStop(0.5, 'rgba(224, 242, 254, 0.22)');
  coatGrad.addColorStop(1, 'rgba(253, 224, 71, 0.28)');
  ctx.fillStyle = coatGrad;
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(61, 85);
  ctx.quadraticCurveTo(100, 96, 139, 85);
  ctx.quadraticCurveTo(147, 115, 152, 151);
  ctx.quadraticCurveTo(125, 161, 100, 157);
  ctx.quadraticCurveTo(75, 161, 48, 151);
  ctx.quadraticCurveTo(53, 115, 61, 85);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bright yellow waterproof bottom hem + reflective cyan pip
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(50, 149);
  ctx.quadraticCurveTo(100, 160, 150, 149);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(52, 145);
  ctx.quadraticCurveTo(100, 155, 148, 145);
  ctx.stroke();

  // Translucent yellow collar trim & center storm flap seam (subtle so chest badges/bowties stay clear)
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(62, 86);
  ctx.quadraticCurveTo(100, 97, 138, 86);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(234, 179, 8, 0.52)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(100, 95);
  ctx.lineTo(100, 154);
  ctx.stroke();

  // Glossy vinyl sheen + glistening raindrops on clear poncho
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(61, 99);
  ctx.quadraticCurveTo(56, 119, 54, 134);
  ctx.stroke();

  const shimmer = 0.6 + 0.35 * Math.sin(t * 5);
  ctx.fillStyle = `rgba(186, 230, 253, ${shimmer})`;
  for (const [dx, dy] of [[68, 113], [132, 118], [74, 134]] as const) {
    ctx.beginPath();
    ctx.arc(dx, dy, 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRaincoatArmSleeve(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  angle: number,
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);
  const sleeveGrad = ctx.createLinearGradient(-11, -7, 11, 26);
  sleeveGrad.addColorStop(0, 'rgba(254, 249, 195, 0.24)');
  sleeveGrad.addColorStop(1, 'rgba(250, 204, 21, 0.28)');
  ctx.fillStyle = sleeveGrad;
  ctx.strokeStyle = 'rgba(234, 179, 8, 0.85)';
  ctx.lineWidth = 2.1;
  roundRect(ctx, -11, -7, 22, 31, 9.5);
  ctx.fill();
  ctx.stroke();

  // Bright yellow waterproof cuff ring
  roundRect(ctx, -10.5, 19.5, 21, 4.8, 2.4);
  ctx.fillStyle = '#fde047';
  ctx.fill();
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.restore();
}

function drawWeatherRainHood(ctx: CanvasRenderingContext2D, headTilt: number, t: number): void {
  ctx.save();
  ctx.translate(100, 58);
  ctx.rotate(headTilt);

  // Translucent yellow waterproof rain-hood rim arched over helmet
  ctx.strokeStyle = '#854d0e';
  ctx.lineWidth = 6.2;
  ctx.beginPath();
  ctx.arc(0, -8, 43.5, Math.PI * 1.04, Math.PI * 1.96);
  ctx.stroke();

  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.arc(0, -8, 43.5, Math.PI * 1.04, Math.PI * 1.96);
  ctx.stroke();

  // Droplets beading along hood edge
  const dropPhase = (t * 1.4) % 1;
  ctx.fillStyle = 'rgba(186, 230, 253, 0.9)';
  ctx.beginPath();
  ctx.arc(-41, -6 + dropPhase * 7, 1.9, 0, Math.PI * 2);
  ctx.arc(41, -4 + ((dropPhase + 0.5) % 1) * 7, 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawWeatherMoodFx(ctx: CanvasRenderingContext2D, k: CatKinematics): void {
  ctx.save();
  if (k.warmingByLamp) {
    // Cozy rising amber warmth wisps & floating heart between lamp and paws
    for (let i = 0; i < 3; i++) {
      const phase = (k.t * 0.85 + i * 0.33) % 1;
      const wx = 28 + i * 16 + Math.sin(k.t * 3 + i) * 3;
      const wy = 114 - phase * 26;
      ctx.strokeStyle = `rgba(253, 224, 71, ${(1 - phase) * 0.85})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx - 4, wy - 6, wx + 2, wy - 12);
      ctx.stroke();
    }
    const heartY = 58 - ((k.t * 0.7) % 1) * 14;
    const heartAlpha = 0.75 * (1 - ((k.t * 0.7) % 1) * 0.65);
    ctx.fillStyle = `rgba(251, 113, 133, ${heartAlpha})`;
    ctx.beginPath();
    ctx.arc(44, heartY, 3.2, 0, Math.PI * 2);
    ctx.arc(50, heartY, 3.2, 0, Math.PI * 2);
    ctx.moveTo(41, heartY + 1);
    ctx.lineTo(47, heartY + 8);
    ctx.lineTo(53, heartY + 1);
    ctx.fill();
  } else if (k.weather === 'snow') {
    // Soft frosty breath puff drifting from mouth in cold snow night
    const phase = (k.t * 0.9) % 1;
    const bx = 116 + phase * 18;
    const by = 76 - phase * 10;
    ctx.fillStyle = `rgba(224, 242, 254, ${(1 - phase) * 0.65})`;
    ctx.beginPath();
    ctx.arc(bx, by, 3.5 + phase * 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bx + 5, by - 3, 2.5 + phase * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

