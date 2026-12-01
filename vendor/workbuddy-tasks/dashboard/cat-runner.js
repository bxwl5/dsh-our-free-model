// 小猫跑酷（Chrome 离线小恐龙 1-bit 像素风格）—— 纯 vanilla ESM，零依赖，Node 测试可直接导入纯逻辑。

export const GAME_CFG = {
  WORLD_H: 180,
  GROUND_Y: 152,
  MIN_WORLD_W: 420,
  MAX_WORLD_W: 760,
  PIXEL: 2,
  CAT_PIXEL: 2.5,
  CAT_X: 46,
  SPEED_START: 340,
  SPEED_ACCEL: 8,
  SPEED_MAX: 780,
  GRAVITY: 2100,
  FAST_FALL_MULT: 2.8,
  JUMP_VELOCITY: -680,
  JUMP_RELEASE_VY: -280,
  JUMP_BUFFER_MS: 90,
  RESTART_COOLDOWN_MS: 260,
  SCORE_RATE: 0.025,
  MILESTONE_STEP: 100,
  NIGHT_INTERVAL: 700,
  NIGHT_DURATION: 220,
  PTERO_MIN_SCORE: 250,
  PTERO_OFFSETS: [28, 42, 64],
  HIGH_SCORE_KEY: "wbt.catRunner.hi",
  MUTE_KEY: "wbt.catRunner.muted",
};

// Gemini 风格方块像素小猫精灵（视觉灵感源自 https://github.com/RMvdesi/obsidian-prism 中的 Gemini 桌宠小猫；
// 像素矩阵与游戏逻辑为独立净室原创实现，未采用上游任何代码）：
// # = 协调主色（跟随游戏墨色），H = 顶部/耳尖微高光，E = 背景镂空竖眼，W = 撞击瞳点，. = 透明。
// 站立/奔跑/跳跃/撞击统一 14x11（CAT_PIXEL=2.5 -> 逻辑 35x27.5），下蹲压扁态统一 16x7（逻辑 40x17.5）。
export const CAT_SPRITES = {
  idle: [
    "...H.........H",
    "...H#.......#H",
    "...HHHHHHHHHHH",
    "...###########",
    "#..###E####E##",
    "#..###E####E##",
    "#..###########",
    "##############",
    "...###########",
    "....#.#...#.#.",
    "....#.#...#.#.",
  ],
  blink: [
    "...H.........H",
    "...H#.......#H",
    "...HHHHHHHHHHH",
    "...###########",
    "#..###########",
    "#..##EE###EE##",
    "#..###########",
    "##############",
    "...###########",
    "....#.#...#.#.",
    "....#.#...#.#.",
  ],
  run1: [
    "...H.........H",
    "...H#.......#H",
    "...HHHHHHHHHHH",
    "...###########",
    "#..###E####E##",
    "#..###E####E##",
    "#..###########",
    "##############",
    "...###########",
    "....#.#...#.#.",
    "....#.....#...",
  ],
  run2: [
    "...H.........H",
    "...H#.......#H",
    "...HHHHHHHHHHH",
    "...###########",
    ".#.###E####E##",
    ".#.###E####E##",
    ".#.###########",
    ".#############",
    "...###########",
    "....#.#...#.#.",
    "......#.....#.",
  ],
  jump: [
    "...H.........H",
    "...H#.......#H",
    "...HHHHHHHHHHH",
    "...###########",
    "...###E####E##",
    "...###E####E##",
    "...###########",
    "##############",
    "...###########",
    "....#.#...#.#.",
    "..............",
  ],
  crash: [
    "...H.........H",
    "...H#.......#H",
    "...HHHHHHHHHHH",
    "#..###########",
    "#..##EE###EE##",
    "#..##EW###EW##",
    "#..###########",
    "##############",
    "...###########",
    "....#.#...#.#.",
    "....#.#...#.#.",
  ],
  duck1: [
    "...H...........H",
    "...HHHHHHHHHHHHH",
    "...####E#####E##",
    "################",
    "...#############",
    "....#.#.....#.#.",
    "....#.......#...",
  ],
  duck2: [
    "...H...........H",
    "...HHHHHHHHHHHHH",
    "...####E#####E##",
    "################",
    "...#############",
    "....#.#.....#.#.",
    "......#.......#.",
  ],
};

// 仙人掌与翼龙障碍物（按精巧比例缩放，与可爱小猫协调匹配）
export const OBSTACLE_SPRITES = {
  cactusSmall1: [
    "...###...",
    "...###...",
    "#..###...",
    "##.###...",
    "##.###.##",
    "##.###.##",
    "######.##",
    ".########",
    "...#####.",
    "...###...",
    "...###...",
    "...###...",
    "...###...",
    "...###...",
    "...###...",
  ],
  cactusSmall2: [
    "...###......##..",
    "...###.....####.",
    "#..###..#..####.",
    "##.###.##..####.",
    "##.###.##..#####",
    "######.###.#####",
    ".#########.#####",
    "...###.#########",
    "...###..#######.",
    "...###.....####.",
    "...###.....####.",
    "...###.....####.",
    "...###.....####.",
    "...###.....####.",
    "...###.....####.",
  ],
  cactusSmall3: [
    "...###......##.....###.",
    "...###.....####....###.",
    "#..###..#..####.#..###.",
    "##.###.##..######..####",
    "######.##..######.#####",
    ".########..######.#####",
    "...###.###.############",
    "...###.#########.###...",
    "...###..######...###...",
    "...###.....###...###...",
    "...###.....###...###...",
    "...###.....###...###...",
    "...###.....###...###...",
    "...###.....###...###...",
    "...###.....###...###...",
  ],
  cactusTall1: [
    "....###....",
    "...#####...",
    "...#####...",
    "...#####...",
    "#..#####...",
    "##.#####...",
    "##.#####.##",
    "##.#####.##",
    "########.##",
    ".##########",
    "....######.",
    "....####...",
    "....####...",
    "....####...",
    "....####...",
    "....####...",
    "....####...",
    "....####...",
    "....####...",
    "....####...",
  ],
  cactusTall2: [
    "....###.........###..",
    "...#####.......#####.",
    "...#####.......#####.",
    "#..#####..##...#####.",
    "##.#####..###..#####.",
    "##.#####..###..######",
    "########..###.#######",
    ".########.###########",
    "....#####.######.####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
    "....#####..####..####",
  ],
  ptero1: [
    "........##..........",
    ".......###..........",
    "......#####.........",
    "..####W#####........",
    ".############.......",
    "##############......",
    "......##########....",
    ".......############.",
    "........##########..",
    "........#######.....",
    "........#####.......",
    ".........###........",
    "..........#.........",
    "....................",
  ],
  ptero2: [
    "....................",
    ".........#..........",
    "........###.........",
    "..####..#####.......",
    ".#####W#######......",
    "##############......",
    "......##########....",
    ".......############.",
    "......#########.....",
    ".....######.........",
    ".....####...........",
    "......##............",
    "....................",
    "....................",
  ],
};

export const DECOR_SPRITES = {
  cloud: [
    "........######..........",
    "......##########........",
    "....##############......",
    "..##################....",
    ".####################...",
    "######################..",
    "########################",
    "........................",
  ],
  moon: [
    "....#####.",
    "..#######.",
    ".######...",
    "#####.....",
    "####......",
    "####......",
    "####......",
    "#####.....",
    ".######...",
    "..#######.",
    "....#####.",
  ],
  star1: [
    "..#..",
    "..#..",
    "#####",
    "..#..",
    "..#..",
  ],
  star2: [
    "#...#",
    ".#.#.",
    "..#..",
    ".#.#.",
    "#...#",
  ],
  replay: [
    "......######......",
    "....##########....",
    "...####....####...",
    "..###........###..",
    "..##..........##..",
    ".##............##.",
    ".##...........####",
    ".##..........#####",
    ".##...........###.",
    ".##...............",
    "..##..........##..",
    "..###........###..",
    "...####....####...",
    "....##########....",
    "......######......",
    "..................".slice(0, 18),
  ],
};

const CACTUS_KEYS = [
  "cactusSmall1",
  "cactusSmall2",
  "cactusSmall3",
  "cactusTall1",
  "cactusTall2",
];

function spriteWidth(grid) {
  return grid[0].length * GAME_CFG.PIXEL;
}
function spriteHeight(grid) {
  return grid.length * GAME_CFG.PIXEL;
}

export function readHighScore(storage = safeStorage()) {
  if (!storage) return 0;
  try {
    const raw = Number(storage.getItem(GAME_CFG.HIGH_SCORE_KEY));
    if (!Number.isFinite(raw) || raw < 0) return 0;
    return Math.min(99999, Math.floor(raw));
  } catch {
    return 0;
  }
}

export function writeHighScore(score, storage = safeStorage()) {
  if (!storage) return;
  try {
    const n = Math.max(0, Math.min(99999, Math.floor(Number(score) || 0)));
    storage.setItem(GAME_CFG.HIGH_SCORE_KEY, String(n));
  } catch {}
}

function readMuted(storage = safeStorage()) {
  if (!storage) return false;
  try {
    return storage.getItem(GAME_CFG.MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeMuted(muted, storage = safeStorage()) {
  if (!storage) return;
  try {
    storage.setItem(GAME_CFG.MUTE_KEY, muted ? "1" : "0");
  } catch {}
}

function safeStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function seedGroundBumps(worldW) {
  const bumps = [];
  for (let x = 20; x < worldW + 80; x += 28) {
    bumps.push({
      x,
      w: (x % 3) + 2,
      dy: ((x * 7) % 5) + 2,
    });
  }
  return bumps;
}

function seedClouds(worldW) {
  return [
    { x: Math.round(worldW * 0.38), y: 38, speed: 0.22 },
    { x: Math.round(worldW * 0.78), y: 58, speed: 0.16 },
  ];
}

function seedStars(worldW) {
  return [
    { x: Math.round(worldW * 0.22), y: 34, variant: 0 },
    { x: Math.round(worldW * 0.56), y: 52, variant: 1 },
    { x: Math.round(worldW * 0.84), y: 28, variant: 0 },
  ];
}

export function createGameState({
  worldW = 640,
  highScore = 0,
  muted = false,
} = {}) {
  const w = Math.max(GAME_CFG.MIN_WORLD_W, Math.min(GAME_CFG.MAX_WORLD_W, Math.round(worldW)));
  return {
    status: "idle", // idle | running | paused | over
    worldW: w,
    worldH: GAME_CFG.WORLD_H,
    groundY: GAME_CFG.GROUND_Y,
    catX: GAME_CFG.CAT_X,
    catY: 0, // <= 0（0 为地面，负值为跳起高度）
    catVy: 0,
    ducking: false,
    jumpHeld: false,
    jumpBufferedUntil: 0,
    speed: GAME_CFG.SPEED_START,
    distance: 0,
    score: 0,
    highScore: Math.max(0, Math.floor(Number(highScore) || 0)),
    lastMilestone: 0,
    milestoneFlashLeft: 0,
    milestoneValue: 0,
    night: false,
    nightAlpha: 0,
    animTime: 0,
    idleBlinkTimer: 0,
    nextObstacleDist: 280,
    obstacles: [],
    clouds: seedClouds(w),
    stars: seedStars(w),
    moonX: Math.round(w * 0.72),
    groundBumps: seedGroundBumps(w),
    overAtMs: 0,
    muted: Boolean(muted),
    events: [], // 当前帧触发的音效事件："jump" | "milestone" | "crash"
  };
}

export function resetRun(g, { start = true } = {}) {
  g.catY = 0;
  g.catVy = 0;
  g.ducking = false;
  g.jumpHeld = false;
  g.jumpBufferedUntil = 0;
  g.speed = GAME_CFG.SPEED_START;
  g.distance = 0;
  g.score = 0;
  g.lastMilestone = 0;
  g.milestoneFlashLeft = 0;
  g.milestoneValue = 0;
  g.night = false;
  g.nightAlpha = 0;
  g.nextObstacleDist = 260;
  g.obstacles = [];
  g.events = [];
  g.status = start ? "running" : "idle";
}

export function triggerJump(g, nowMs = 0) {
  if (g.status === "over") {
    if (nowMs - g.overAtMs < GAME_CFG.RESTART_COOLDOWN_MS) return false;
    resetRun(g, { start: true });
    return true;
  }
  if (g.status === "idle" || g.status === "paused") {
    if (g.status === "idle") {
      resetRun(g, { start: true });
    } else {
      g.status = "running";
    }
  }
  g.jumpHeld = true;
  if (g.catY === 0) {
    g.catVy = GAME_CFG.JUMP_VELOCITY;
    g.ducking = false;
    g.jumpBufferedUntil = 0;
    g.events.push("jump");
    return true;
  }
  g.jumpBufferedUntil = nowMs + GAME_CFG.JUMP_BUFFER_MS;
  return false;
}

export function releaseJump(g) {
  g.jumpHeld = false;
  if (g.catVy < GAME_CFG.JUMP_RELEASE_VY) {
    g.catVy = GAME_CFG.JUMP_RELEASE_VY;
  }
}

export function setDuck(g, active) {
  g.ducking = Boolean(active);
}

export function catHitbox(g) {
  const px = GAME_CFG.CAT_PIXEL;
  if (g.ducking && g.catY === 0) {
    const w = CAT_SPRITES.duck1[0].length * px;
    const h = CAT_SPRITES.duck1.length * px;
    return {
      x: g.catX + 8,
      y: g.groundY - h + 2.5,
      w: w - 13,
      h: h - 4,
    };
  }
  const w = CAT_SPRITES.idle[0].length * px;
  const h = CAT_SPRITES.idle.length * px;
  return {
    x: g.catX + 8,
    y: g.groundY - h + g.catY + 3,
    w: w - 12,
    h: h - 5,
  };
}

export function obstacleHitbox(ob) {
  if (ob.kind === "ptero") {
    return {
      x: ob.x + 6,
      y: ob.y + 5,
      w: ob.w - 12,
      h: ob.h - 10,
    };
  }
  return {
    x: ob.x + 3,
    y: ob.y + 4,
    w: ob.w - 6,
    h: ob.h - 4,
  };
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

export function checkCollision(g) {
  const c = catHitbox(g);
  for (const ob of g.obstacles) {
    if (rectsOverlap(c, obstacleHitbox(ob))) return true;
  }
  return false;
}

function spawnObstacle(g, rng = Math.random) {
  const allowPtero = g.score >= GAME_CFG.PTERO_MIN_SCORE;
  const pickPtero = allowPtero && rng() < 0.28;
  if (pickPtero) {
    const grid = OBSTACLE_SPRITES.ptero1;
    const w = spriteWidth(grid);
    const h = spriteHeight(grid);
    // 三种经典高度：低空跳越 / 中空下蹲或跳越 / 高空跑过不跳
    const tiers = GAME_CFG.PTERO_OFFSETS.map((off) => g.groundY - off);
    const y = tiers[Math.floor(rng() * tiers.length) % tiers.length];
    g.obstacles.push({
      kind: "ptero",
      sprite: "ptero1",
      x: g.worldW + 16,
      y,
      w,
      h,
      speedBias: rng() > 0.5 ? 24 : -18,
    });
  } else {
    const key = CACTUS_KEYS[Math.floor(rng() * CACTUS_KEYS.length) % CACTUS_KEYS.length];
    const grid = OBSTACLE_SPRITES[key];
    const w = spriteWidth(grid);
    const h = spriteHeight(grid);
    g.obstacles.push({
      kind: "cactus",
      sprite: key,
      x: g.worldW + 16,
      y: g.groundY - h,
      w,
      h,
      speedBias: 0,
    });
  }
  // 间距随当前速度自适应放大，确保任何速度下总有可行反应窗口
  const minGap = Math.max(210, g.speed * 0.56);
  const spread = 170 + g.speed * 0.22;
  g.nextObstacleDist = minGap + rng() * spread;
}

export function stepGame(g, dtSec, rng = Math.random, nowMs = 0) {
  const dt = Math.min(0.05, Math.max(0, Number(dtSec) || 0));
  g.animTime += dt;
  if (g.status === "idle") {
    g.idleBlinkTimer += dt;
    return;
  }
  if (g.status !== "running") return;

  // 速度爬坡
  g.speed = Math.min(GAME_CFG.SPEED_MAX, g.speed + GAME_CFG.SPEED_ACCEL * dt);
  const dx = g.speed * dt;
  g.distance += dx;

  // 垂直物理（支持可变跳高 + 空中按 ↓ 快速下落）
  if (g.catY < 0 || g.catVy < 0) {
    const grav = g.ducking ? GAME_CFG.GRAVITY * GAME_CFG.FAST_FALL_MULT : GAME_CFG.GRAVITY;
    g.catVy += grav * dt;
    g.catY += g.catVy * dt;
    if (g.catY >= 0) {
      g.catY = 0;
      g.catVy = 0;
      if (g.jumpBufferedUntil > nowMs) {
        g.jumpBufferedUntil = 0;
        g.catVy = GAME_CFG.JUMP_VELOCITY;
        g.ducking = false;
        g.events.push("jump");
      }
    }
  }

  // 地面颗粒、云与夜空装饰滚动
  for (const b of g.groundBumps) {
    b.x -= dx;
    if (b.x < -10) b.x += g.worldW + 70;
  }
  for (const c of g.clouds) {
    c.x -= dx * c.speed;
    if (c.x < -64) c.x = g.worldW + 30 + rng() * 90;
  }
  if (g.night) {
    g.moonX -= dx * 0.06;
    if (g.moonX < -30) g.moonX = g.worldW + 30;
    for (const s of g.stars) {
      s.x -= dx * 0.08;
      if (s.x < -12) s.x = g.worldW + 20;
    }
  }

  // 障碍物推进与生成
  for (const ob of g.obstacles) {
    ob.x -= (g.speed + (ob.speedBias || 0)) * dt;
  }
  g.obstacles = g.obstacles.filter((ob) => ob.x + ob.w > -24);

  g.nextObstacleDist -= dx;
  if (g.nextObstacleDist <= 0) {
    spawnObstacle(g, rng);
  }

  // 分数、百米里程碑与昼夜反转
  g.score = Math.min(99999, Math.floor(g.distance * GAME_CFG.SCORE_RATE));
  const milestone = Math.floor(g.score / GAME_CFG.MILESTONE_STEP) * GAME_CFG.MILESTONE_STEP;
  if (milestone > g.lastMilestone && milestone > 0) {
    g.lastMilestone = milestone;
    g.milestoneValue = milestone;
    g.milestoneFlashLeft = 1.2;
    g.events.push("milestone");
  }
  if (g.milestoneFlashLeft > 0) {
    g.milestoneFlashLeft = Math.max(0, g.milestoneFlashLeft - dt);
  }

  const cyclePos = g.score % GAME_CFG.NIGHT_INTERVAL;
  const shouldNight = g.score >= GAME_CFG.NIGHT_INTERVAL && cyclePos < GAME_CFG.NIGHT_DURATION;
  g.night = shouldNight;
  const targetAlpha = shouldNight ? 1 : 0;
  g.nightAlpha += (targetAlpha - g.nightAlpha) * Math.min(1, dt * 4);

  // 碰撞检测
  if (checkCollision(g)) {
    g.status = "over";
    g.overAtMs = nowMs;
    g.jumpHeld = false;
    if (g.score > g.highScore) {
      g.highScore = g.score;
    }
    g.events.push("crash");
  }
}

// ---- WebAudio 8-bit 零资产音效 ------------------------------------------------------------------

function createSoundPlayer() {
  let ctx = null;
  function ensureCtx() {
    if (ctx) {
      if (ctx.state === "suspended") {
        try {
          ctx.resume();
        } catch {}
      }
      return ctx;
    }
    const AC = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    try {
      ctx = new AC();
      return ctx;
    } catch {
      return null;
    }
  }

  function beep(freqStart, freqEnd, dur, type = "square", gainPeak = 0.045, delay = 0) {
    const c = ensureCtx();
    if (!c) return;
    try {
      const t0 = c.currentTime + delay;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, t0);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + dur);
      }
      gain.gain.setValueAtTime(gainPeak, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.01);
    } catch {}
  }

  return {
    play(kind) {
      if (kind === "jump") {
        beep(520, 760, 0.085, "square", 0.04);
      } else if (kind === "milestone") {
        beep(660, 660, 0.07, "square", 0.04, 0);
        beep(990, 990, 0.14, "square", 0.045, 0.075);
      } else if (kind === "crash") {
        beep(180, 70, 0.19, "sawtooth", 0.055);
      }
    },
    close() {
      if (ctx && typeof ctx.close === "function") {
        try {
          ctx.close();
        } catch {}
      }
      ctx = null;
    },
  };
}

// ---- 主题色板与像素渲染 -------------------------------------------------------------------------

function isDarkTheme() {
  if (typeof document === "undefined") return false;
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark") return true;
  if (attr === "light") return false;
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

function mixHex(a, b, t) {
  const pa = [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
  const pb = [parseInt(b.slice(1, 3), 16), parseInt(b.slice(3, 5), 16), parseInt(b.slice(5, 7), 16)];
  const ch = (i) => Math.round(pa[i] + (pb[i] - pa[i]) * t).toString(16).padStart(2, "0");
  return `#${ch(0)}${ch(1)}${ch(2)}`;
}

function parseColorToHex(raw, fallback) {
  const s = String(raw || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s);
  if (m) {
    const hex = (n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, "0");
    return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
  }
  return fallback;
}

function readSurfaceBg(hostEl, fallback) {
  if (typeof getComputedStyle !== "function") return fallback;
  try {
    const target = hostEl || (typeof document !== "undefined" ? document.documentElement : null);
    if (!target) return fallback;
    const cs = getComputedStyle(target);
    const v = cs.getPropertyValue("--surface-2") || cs.backgroundColor;
    return parseColorToHex(v, fallback);
  } catch {
    return fallback;
  }
}

function currentPalette(g, hostEl) {
  const dark = isDarkTheme();
  const dayBg = readSurfaceBg(hostEl, dark ? "#191d28" : "#f7f8fb");
  const dayInk = dark ? "#cfd6e3" : "#535353";
  const dayMuted = dark ? "#687389" : "#a8b0be";
  const nightBg = dark ? "#0d1017" : "#222631";
  const nightInk = dark ? "#f1f4f9" : "#eceff5";
  const nightMuted = dark ? "#515b6e" : "#707a8e";

  const t = Math.max(0, Math.min(1, g.nightAlpha));
  const bg = mixHex(dayBg, nightBg, t);
  const ink = mixHex(dayInk, nightInk, t);
  return {
    bg,
    nightBg,
    ink,
    muted: mixHex(dayMuted, nightMuted, t),
    catBody: ink,
    catHi: mixHex(dark ? "#e2e8f2" : "#6e6e6e", "#ffffff", t),
    catEye: bg,
    catSpark: ink,
  };
}

function drawSprite(ctx, grid, x, y, ink, cutout, scale = GAME_CFG.PIXEL) {
  const px = Math.round(x);
  const py = Math.round(y);
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === ".") continue;
      ctx.fillStyle = ch === "W" ? cutout : ink;
      ctx.fillRect(px + c * scale, py + r * scale, scale, scale);
    }
  }
}

function drawCatSprite(ctx, grid, x, y, pal, scale = GAME_CFG.CAT_PIXEL) {
  const px = Math.round(x);
  const py = Math.round(y);
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    const y0 = Math.round(py + r * scale);
    const y1 = Math.round(py + (r + 1) * scale);
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === ".") continue;
      const x0 = Math.round(px + c * scale);
      const x1 = Math.round(px + (c + 1) * scale);
      ctx.fillStyle =
        ch === "H" ? pal.catHi
          : ch === "E" ? pal.catEye
            : ch === "W" ? pal.catSpark
              : pal.catBody;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
}

function selectCatSprite(g) {
  if (g.status === "over") return CAT_SPRITES.crash;
  if (g.status === "idle") {
    const cycle = g.idleBlinkTimer % 3.4;
    return cycle > 3.15 ? CAT_SPRITES.blink : CAT_SPRITES.idle;
  }
  if (g.catY < 0) return CAT_SPRITES.jump;
  const frame = Math.floor(g.animTime * 11) % 2;
  if (g.ducking) return frame === 0 ? CAT_SPRITES.duck1 : CAT_SPRITES.duck2;
  return frame === 0 ? CAT_SPRITES.run1 : CAT_SPRITES.run2;
}

function pad5(n) {
  return String(Math.max(0, Math.min(99999, Math.floor(n)))).padStart(5, "0");
}

function renderGame(ctx, g, cssW, cssH, hostEl) {
  const pal = currentPalette(g, hostEl);
  const scaleX = cssW / g.worldW;
  const scaleY = cssH / g.worldH;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // 日间保持透明画布，与外层空态面板背景无缝融为一体；黑夜周期再淡入夜空底色
  ctx.clearRect(0, 0, cssW, cssH);
  if (g.nightAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, g.nightAlpha);
    ctx.fillStyle = pal.nightBg;
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.restore();
  }
  ctx.scale(scaleX, scaleY);

  // 夜空月亮与闪烁星点
  if (g.nightAlpha > 0.08) {
    ctx.save();
    ctx.globalAlpha = g.nightAlpha * 0.78;
    drawSprite(ctx, DECOR_SPRITES.moon, g.moonX, 26, pal.muted, pal.bg, 2);
    for (let i = 0; i < g.stars.length; i++) {
      const st = g.stars[i];
      const twinkle = ((Math.floor(g.animTime * 2) + i) % 2) === 0 ? DECOR_SPRITES.star1 : DECOR_SPRITES.star2;
      drawSprite(ctx, twinkle, st.x, st.y, pal.muted, pal.bg, 1.5);
    }
    ctx.restore();
  }

  // 远景像素云
  for (const c of g.clouds) {
    drawSprite(ctx, DECOR_SPRITES.cloud, c.x, c.y, pal.muted, pal.bg, 2);
  }

  // 地面线与滚动颗粒
  ctx.fillStyle = pal.ink;
  ctx.fillRect(0, g.groundY, g.worldW, 2);
  for (const b of g.groundBumps) {
    ctx.fillRect(Math.round(b.x), g.groundY + b.dy + 2, b.w * 2, 2);
  }

  // 障碍物（仙人掌 / 翼龙）
  for (const ob of g.obstacles) {
    let spriteKey = ob.sprite;
    if (ob.kind === "ptero") {
      spriteKey = Math.floor(g.animTime * 6) % 2 === 0 ? "ptero1" : "ptero2";
    }
    drawSprite(ctx, OBSTACLE_SPRITES[spriteKey], ob.x, ob.y, pal.ink, pal.bg, GAME_CFG.PIXEL);
  }

  // Gemini 风格像素小猫主角
  const catGrid = selectCatSprite(g);
  const catDrawY = Math.floor(g.groundY - catGrid.length * GAME_CFG.CAT_PIXEL + g.catY);
  drawCatSprite(ctx, catGrid, g.catX, catDrawY, pal, GAME_CFG.CAT_PIXEL);

  // 右上角 Chrome Dino 风格分数 HUD
  ctx.font = '700 13px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  ctx.textBaseline = "top";
  ctx.textAlign = "right";
  if (g.highScore > 0) {
    ctx.fillStyle = pal.muted;
    ctx.fillText(`HI ${pad5(g.highScore)}`, g.worldW - 68, 14);
  }
  const showScore = g.milestoneFlashLeft <= 0 || Math.floor(g.milestoneFlashLeft * 7) % 2 === 0;
  if (showScore) {
    const shown = g.milestoneFlashLeft > 0 ? g.milestoneValue : g.score;
    ctx.fillStyle = pal.ink;
    ctx.fillText(pad5(shown), g.worldW - 14, 14);
  }

  // 覆盖提示：待机 / 暂停 / 结束
  ctx.textAlign = "center";
  if (g.status === "idle") {
    ctx.fillStyle = pal.muted;
    ctx.font = '600 12px "SF Pro Text", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText("按 空格 / 点击画面 开始奔跑", g.worldW / 2 + 24, 72);
  } else if (g.status === "paused") {
    ctx.fillStyle = pal.ink;
    ctx.font = '700 13px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    ctx.fillText("P A U S E D · 点击或按空格继续", g.worldW / 2, 74);
  } else if (g.status === "over") {
    ctx.fillStyle = pal.ink;
    ctx.font = '700 14px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    ctx.fillText("G A M E   O V E R", g.worldW / 2, 54);
    const rw = spriteWidth(DECOR_SPRITES.replay);
    drawSprite(ctx, DECOR_SPRITES.replay, g.worldW / 2 - rw / 2, 78, pal.ink, pal.bg, GAME_CFG.PIXEL);
  }

  ctx.restore();
}

// ---- DOM / Canvas 挂载控制器 -------------------------------------------------------------------

function isInteractiveTarget(node) {
  if (!node || typeof node.tagName !== "string") return false;
  const tag = node.tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A" || tag === "SUMMARY") {
    return true;
  }
  return Boolean(node.isContentEditable);
}

export function createCatRunner({ doc = document, win = window, storage = safeStorage() } = {}) {
  const g = createGameState({
    highScore: readHighScore(storage),
    muted: readMuted(storage),
  });
  const sfx = createSoundPlayer();

  const root = doc.createElement("div");
  root.className = "cat-runner";

  const stage = doc.createElement("div");
  stage.className = "cat-runner-stage";
  stage.tabIndex = 0;
  stage.setAttribute("role", "application");
  stage.setAttribute("aria-label", "小猫跑酷小游戏：按空格或点击画面跳跃，按向下键下蹲");

  const canvas = doc.createElement("canvas");
  canvas.className = "cat-runner-canvas";
  stage.append(canvas);

  const bar = doc.createElement("div");
  bar.className = "cat-runner-bar";

  const hint = doc.createElement("span");
  hint.className = "cat-runner-hint";
  hint.textContent = "点击画面或按 Space / ↑ 跳跃 · ↓ 下蹲";

  const muteBtn = doc.createElement("button");
  muteBtn.type = "button";
  muteBtn.className = "mini-btn cat-runner-mute";

  function syncMuteBtn() {
    muteBtn.textContent = g.muted ? "音效：关" : "音效：开";
    muteBtn.setAttribute("aria-pressed", g.muted ? "false" : "true");
    muteBtn.title = g.muted ? "开启 8-bit 像素音效" : "关闭游戏音效";
  }
  syncMuteBtn();

  muteBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    g.muted = !g.muted;
    writeMuted(g.muted, storage);
    syncMuteBtn();
    stage.focus({ preventScroll: true });
  });

  bar.append(hint, muteBtn);
  root.append(stage, bar);

  const ctx = canvas.getContext("2d");
  let cssW = 640;
  let cssH = 200;
  let rafId = 0;
  let lastTs = 0;
  let destroyed = false;

  function syncCanvasSize() {
    const rect = stage.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width || 640));
    const h = Math.max(160, Math.round(rect.height || 200));
    cssW = w;
    cssH = h;
    // 根据实际画布比例推算逻辑宽度，保持像素正方形不变形
    const idealW = Math.round((w / h) * GAME_CFG.WORLD_H);
    g.worldW = Math.max(GAME_CFG.MIN_WORLD_W, Math.min(GAME_CFG.MAX_WORLD_W, idealW));
    const dpr = Math.max(1, Math.min(3, win.devicePixelRatio || 1));
    const pxW = Math.round(w * dpr);
    const pxH = Math.round(h * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function flushEvents() {
    if (!g.events.length) return;
    const evts = g.events.splice(0, g.events.length);
    for (const kind of evts) {
      if (kind === "crash") {
        writeHighScore(g.highScore, storage);
      }
      if (!g.muted) {
        sfx.play(kind);
      }
    }
  }

  function frame(ts) {
    if (destroyed) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    stepGame(g, dt, Math.random, ts);
    flushEvents();
    if (ctx) {
      renderGame(ctx, g, cssW, cssH, root);
    }
    rafId = win.requestAnimationFrame(frame);
  }

  function hasOpenModal() {
    return Boolean(doc.querySelector("dialog[open]"));
  }

  function stageFocused() {
    const active = doc.activeElement;
    return active === stage || stage.contains(active);
  }

  function onPointerDown(ev) {
    if (ev.button && ev.button !== 0) return;
    ev.preventDefault();
    try {
      stage.focus({ preventScroll: true });
    } catch {}
    triggerJump(g, performance.now());
    flushEvents();
  }

  function onPointerUp() {
    releaseJump(g);
  }

  function onKeyDown(ev) {
    if (hasOpenModal() || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const code = ev.code;
    const isJump = code === "Space" || code === "ArrowUp" || code === "KeyW";
    const isDuck = code === "ArrowDown" || code === "KeyS";
    if (!isJump && !isDuck) return;

    if (isInteractiveTarget(ev.target) || isInteractiveTarget(doc.activeElement)) {
      if (g.status === "running") {
        g.status = "paused";
        setDuck(g, false);
        releaseJump(g);
      }
      return;
    }

    const activePlay = stageFocused() || g.status === "running" || g.status === "over";
    if (!activePlay) return;

    if (isJump) {
      ev.preventDefault();
      if (!ev.repeat) {
        triggerJump(g, performance.now());
        flushEvents();
      }
    } else if (isDuck) {
      ev.preventDefault();
      if (g.status === "idle") {
        resetRun(g, { start: true });
      }
      setDuck(g, true);
    }
  }

  function onKeyUp(ev) {
    const code = ev.code;
    if (code === "Space" || code === "ArrowUp" || code === "KeyW") {
      releaseJump(g);
    } else if (code === "ArrowDown" || code === "KeyS") {
      setDuck(g, false);
    }
  }

  function onVisibilityChange() {
    if (doc.hidden && g.status === "running") {
      g.status = "paused";
      setDuck(g, false);
      releaseJump(g);
    }
  }

  function onWindowBlur() {
    if (g.status === "running") {
      g.status = "paused";
    }
    setDuck(g, false);
    releaseJump(g);
  }

  stage.addEventListener("pointerdown", onPointerDown);
  win.addEventListener("pointerup", onPointerUp);
  win.addEventListener("keydown", onKeyDown);
  win.addEventListener("keyup", onKeyUp);
  win.addEventListener("blur", onWindowBlur);
  doc.addEventListener("visibilitychange", onVisibilityChange);

  let ro = null;
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => {
      syncCanvasSize();
      if (ctx) renderGame(ctx, g, cssW, cssH, root);
    });
    ro.observe(stage);
  } else {
    win.addEventListener("resize", syncCanvasSize);
  }

  // 延迟到首帧前同步一次尺寸并启动循环
  syncCanvasSize();
  rafId = win.requestAnimationFrame(frame);

  return {
    el: root,
    getState: () => g,
    refreshTheme() {
      if (ctx) renderGame(ctx, g, cssW, cssH, root);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId) win.cancelAnimationFrame(rafId);
      rafId = 0;
      if (ro) ro.disconnect();
      else win.removeEventListener("resize", syncCanvasSize);
      stage.removeEventListener("pointerdown", onPointerDown);
      win.removeEventListener("pointerup", onPointerUp);
      win.removeEventListener("keydown", onKeyDown);
      win.removeEventListener("keyup", onKeyUp);
      win.removeEventListener("blur", onWindowBlur);
      doc.removeEventListener("visibilitychange", onVisibilityChange);
      sfx.close();
    },
  };
}
