import * as THREE from 'three';

// 2.5D: rendered in 3D, but all gameplay lives in the x/y plane at z = 0.

// ---------------------------------------------------------------- constants
const ARENA = { w: 60, h: 30, depth: 12 }; // x, y, visual z depth
// goal mouth spans a band on each end wall, 0.25 → 0.75 of arena height
const GOAL_BOTTOM = ARENA.h * 0.25;
const GOAL_TOP = ARENA.h * 0.75;
const GOAL_MID = (GOAL_BOTTOM + GOAL_TOP) / 2;
// How deep the net recess sits behind the goal line. Must exceed the ball's
// diameter plus wall thickness, or the ball can never get fully across the
// line and no goal can ever be scored.
const GOAL_DEPTH = 9;
const HX = ARENA.w / 2;

const PLAYER_GRAVITY = 26;
const BALL_GRAVITY = 20;
const SWING_ACCEL = 40; // A/D force while grappled
const MAX_ROPE = ARENA.h * 0.35;
const RUN_SPEED = 14;
const JUMP_SPEED = 26;
const BALL_RESTITUTION = 0.75;
const KICK_MULTIPLIER = 1.6; // extra punch on player-ball impact
const KICK_BASE = 3.0;

// AI difficulty knobs — lower `react` / `aim` make it harder
const AI_TUNE = {
  react: 0.13, // seconds between decisions (reaction time)
  aim: 1.5, // random position error, in world units
  swing: 0.9, // fraction of SWING_ACCEL it can apply
  run: 0.92, // fraction of RUN_SPEED it can reach
  ropeMaxTime: 1.7, // never hangs on a rope longer than this
};

// ---------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0d10);

const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  200,
);

// fixed camera at arena center, pulled back just far enough that the whole
// arena fills the view (binding dimension depends on window aspect)
function fitCamera() {
  const halfW = HX + 6; // playfield plus enough of each net to see goals land
  const halfH = ARENA.h / 2 + 1.5;
  const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360);
  const dist = Math.max(halfH / tanHalfFov, halfW / (tanHalfFov * camera.aspect));
  camera.position.set(0, ARENA.h / 2, dist);
  camera.lookAt(0, ARENA.h / 2, 0);
}
fitCamera();

scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x201a17, 0.5));

const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
keyLight.position.set(14, 28, 20);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -40;
keyLight.shadow.camera.right = 40;
keyLight.shadow.camera.top = 40;
keyLight.shadow.camera.bottom = -10;
keyLight.shadow.camera.far = 90;
scene.add(keyLight);

// -------------------------------------------------------------------- arena
const BACK_Z = -ARENA.depth / 2;

function slab(sx, sy, sz, color, x, y, z) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(sx, sy, sz),
    new THREE.MeshStandardMaterial({ color, roughness: 0.95 }),
  );
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

slab(ARENA.w + 2, 1, ARENA.depth, 0x14171c, 0, -0.5, 0); // floor
slab(ARENA.w + 2, 1, ARENA.depth, 0x10131a, 0, ARENA.h + 0.5, 0); // ceiling

// End walls are split above and below the goal mouth, leaving a real opening
// the ball can fly through into a recess behind the goal line.
function endWall(xSide, wallColor) {
  const x = xSide * (HX + 0.5);
  const lowH = GOAL_BOTTOM;
  slab(1, lowH, ARENA.depth, wallColor, x, lowH / 2, 0);
  const highH = ARENA.h + 1 - GOAL_TOP;
  slab(1, highH, ARENA.depth, wallColor, x, GOAL_TOP + highH / 2, 0);
  // back of the net, plus floor/ceiling of the recess
  const back = xSide * (HX + GOAL_DEPTH);
  slab(1, GOAL_TOP - GOAL_BOTTOM, ARENA.depth, 0x0d1016, back, GOAL_MID, 0);
  slab(GOAL_DEPTH, 0.5, ARENA.depth, wallColor, xSide * (HX + GOAL_DEPTH / 2), GOAL_BOTTOM, 0);
  slab(GOAL_DEPTH, 0.5, ARENA.depth, wallColor, xSide * (HX + GOAL_DEPTH / 2), GOAL_TOP, 0);
}
endWall(-1, 0x18202e); // blue end
endWall(1, 0x241d16); // orange end

const backWall = new THREE.Mesh(
  new THREE.PlaneGeometry(ARENA.w + 2, ARENA.h + 2),
  new THREE.MeshStandardMaterial({ color: 0x161b23, roughness: 0.95 }),
);
backWall.position.set(0, ARENA.h / 2, BACK_Z);
backWall.receiveShadow = true;
scene.add(backWall);

// pitch markings on the back wall
const markMat = new THREE.MeshBasicMaterial({ color: 0x2c3646 });
const midline = new THREE.Mesh(new THREE.PlaneGeometry(0.18, ARENA.h), markMat);
midline.position.set(0, ARENA.h / 2, BACK_Z + 0.02);
scene.add(midline);
const ring = new THREE.Mesh(new THREE.RingGeometry(4, 4.2, 48), markMat);
ring.position.set(0, ARENA.h / 2, BACK_Z + 0.02);
scene.add(ring);

// goal frames: bars top and bottom of the mouth + glowing mouth on the end wall
function makeGoal(xSide, color) {
  const x = xSide * (HX - 0.2);
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.7,
    roughness: 0.4,
  });
  for (const y of [GOAL_BOTTOM, GOAL_TOP]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, ARENA.depth - 2), mat);
    bar.position.set(x, y, 0);
    scene.add(bar);
  }
  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.25, GOAL_TOP - GOAL_BOTTOM, ARENA.depth - 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22 }),
  );
  mouth.position.set(xSide * (HX - 0.13), GOAL_MID, 0);
  scene.add(mouth);
}
makeGoal(-1, 0x4f8cff); // blue defends -x
makeGoal(1, 0xff9a3c); // orange defends +x

// --------------------------------------------------------------------- ball
const ball = {
  pos: new THREE.Vector2(0, ARENA.h / 2),
  vel: new THREE.Vector2(),
  r: 2.75,
  inGoal: 0, // -1 / +1 while the ball is inside that end's net recess
};

const ballMesh = new THREE.Mesh(
  new THREE.SphereGeometry(ball.r, 32, 20),
  new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.35 }),
);
ballMesh.castShadow = true;
ballMesh.add(
  new THREE.Mesh(
    new THREE.IcosahedronGeometry(ball.r * 1.005, 1),
    new THREE.MeshBasicMaterial({ color: 0x22262e, wireframe: true }),
  ),
);
scene.add(ballMesh);

// the net must be deep enough for the ball to get fully past the goal line,
// and the mouth tall enough for it to fit between the crossbars
if (GOAL_DEPTH - 0.5 <= ball.r * 2) {
  console.warn('GOAL_DEPTH too shallow — goals can never be scored');
}
if (GOAL_TOP - GOAL_BOTTOM <= ball.r * 2) {
  console.warn('goal mouth shorter than the ball — goals can never be scored');
}

// ----------------------------------------------------------------- entities
// Both the human and the AI are the same kind of thing, driven by the same
// virtual inputs (move / jump / grapple). The AI has no physics privileges.
function makeEntity(color, spawnX, attackX) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.9, 24, 16),
    new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.2 }),
  );
  mesh.castShadow = true;
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0x0d1420, roughness: 0.1 }),
  );
  visor.position.set(0.55, 0.25, 0.45);
  mesh.add(visor);
  scene.add(mesh);

  const ropeGeometry = new THREE.BufferGeometry();
  ropeGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(6), 3),
  );
  const ropeLine = new THREE.Line(
    ropeGeometry,
    new THREE.LineBasicMaterial({ color: 0xffe08a }),
  );
  ropeLine.frustumCulled = false;
  ropeLine.visible = false;
  scene.add(ropeLine);

  const anchorMark = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffe08a }),
  );
  anchorMark.visible = false;
  scene.add(anchorMark);

  return {
    pos: new THREE.Vector2(spawnX, 0.9),
    vel: new THREE.Vector2(),
    r: 0.9,
    grounded: false,
    spawnX,
    attackX, // x of the goal this entity is trying to score in
    swingScale: 1,
    runScale: 1,
    grapple: { active: false, anchor: new THREE.Vector2(), len: 0, time: 0 },
    input: { move: 0, jump: false },
    mesh,
    visor,
    ropeGeometry,
    ropeLine,
    anchorMark,
  };
}

const human = makeEntity(0x4f8cff, -22, HX); // blue: defends -x, scores at +x
const bot = makeEntity(0xff9a3c, 22, -HX); // orange: defends +x, scores at -x
bot.swingScale = AI_TUNE.swing;
bot.runScale = AI_TUNE.run;
bot.want = new THREE.Vector2(22, 0.9);
bot.think = 0;

const entities = [human, bot];

function resetPositions() {
  ball.pos.set(0, ARENA.h / 2);
  ball.vel.set(0, 0);
  ball.inGoal = 0;
  for (const e of entities) {
    e.pos.set(e.spawnX, 0.9);
    e.vel.set(0, 0);
    releaseGrapple(e);
  }
}

// ------------------------------------------------------------------ grapple
function fireGrapple(e, targetX, targetY) {
  // the anchor is a fixed point in the air the entity swings around. If the
  // target is beyond rope range, the anchor lands at max range along the
  // direction toward it. Clamped to just inside the arena.
  const g = e.grapple;
  g.anchor.set(targetX, targetY).sub(e.pos);
  if (g.anchor.length() > MAX_ROPE) g.anchor.setLength(MAX_ROPE);
  g.anchor.add(e.pos);
  g.anchor.set(
    THREE.MathUtils.clamp(g.anchor.x, -HX + 0.3, HX - 0.3),
    THREE.MathUtils.clamp(g.anchor.y, 0.3, ARENA.h - 0.3),
  );
  g.len = Math.max(1.5, g.anchor.distanceTo(e.pos));
  g.active = true;
  g.time = 0;
  e.anchorMark.position.set(g.anchor.x, g.anchor.y, 0);
  e.ropeLine.visible = e.anchorMark.visible = true;
}

function releaseGrapple(e) {
  e.grapple.active = false;
  e.ropeLine.visible = e.anchorMark.visible = false;
}

// -------------------------------------------------------------------- input
const keys = new Set();
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'Escape') pause();
  keys.add(e.code);
});
document.addEventListener('keyup', (e) => keys.delete(e.code));

// mouse position, unprojected onto the z = 0 gameplay plane
const mouseNDC = new THREE.Vector2();
const mouseWorld = new THREE.Vector2();
const raycaster = new THREE.Raycaster();

function updateMouseWorld() {
  raycaster.setFromCamera(mouseNDC, camera);
  const { origin, direction } = raycaster.ray;
  if (Math.abs(direction.z) < 1e-6) return;
  const t = -origin.z / direction.z;
  mouseWorld.set(origin.x + direction.x * t, origin.y + direction.y * t);
}

window.addEventListener('mousemove', (e) => {
  mouseNDC.set(
    (e.clientX / window.innerWidth) * 2 - 1,
    -(e.clientY / window.innerHeight) * 2 + 1,
  );
});
window.addEventListener('mousedown', (e) => {
  if (e.button === 0 && !paused) {
    updateMouseWorld();
    fireGrapple(human, mouseWorld.x, mouseWorld.y);
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) releaseGrapple(human);
});

function readHumanInput() {
  let move = 0;
  if (keys.has('KeyD')) move += 1;
  if (keys.has('KeyA')) move -= 1;
  human.input.move = move;
  human.input.jump = keys.has('Space');
}

// -------------------------------------------------------------- pause / HUD
const overlay = document.getElementById('overlay');
const flash = document.getElementById('flash');
const scoreBlueEl = document.querySelector('#score .blue');
const scoreOrangeEl = document.querySelector('#score .orange');

let paused = true;

function pause() {
  paused = true;
  overlay.style.display = 'flex';
  releaseGrapple(human);
  keys.clear();
}

overlay.addEventListener('mousedown', (e) => e.stopPropagation());
overlay.addEventListener('click', () => {
  paused = false;
  overlay.style.display = 'none';
});

// ?autoplay skips the menu and ?debug mirrors sim state into the DOM, so a
// headless browser can drive and inspect the game for smoke tests.
const params = new URLSearchParams(location.search);
if (params.has('autoplay')) {
  paused = false;
  overlay.style.display = 'none';
}
const debugEl = params.has('debug') ? document.createElement('pre') : null;
if (debugEl) {
  debugEl.id = 'debug';
  debugEl.style.cssText =
    'position:fixed;left:8px;top:8px;margin:0;color:#7f8;font:12px monospace;pointer-events:none';
  document.body.appendChild(debugEl);
}
const stats = { botKicks: 0, humanKicks: 0, botGrapples: 0 };

const score = { blue: 0, orange: 0 };

function goalScored(side) {
  score[side] += 1;
  scoreBlueEl.textContent = score.blue;
  scoreOrangeEl.textContent = score.orange;
  flash.style.transition = 'none';
  flash.style.background = side === 'blue' ? '#4f8cff' : '#ff9a3c';
  flash.style.opacity = '0.4';
  requestAnimationFrame(() => {
    flash.style.transition = 'opacity 0.7s ease-out';
    flash.style.opacity = '0';
  });
  resetPositions();
}

// the whole ball must fit between the crossbars to go in, not just its centre
function fitsMouth() {
  return ball.pos.y - ball.r > GOAL_BOTTOM && ball.pos.y + ball.r < GOAL_TOP;
}

// ----------------------------------------------------------------------- AI
const _aim = new THREE.Vector2();

// Decide *where the bot wants to be*, re-evaluated on a reaction timer.
function botThink(dt) {
  bot.think -= dt;
  if (bot.think > 0) return;
  bot.think = AI_TUNE.react;

  // lead the ball slightly so it doesn't chase a stale position
  const lead = 0.28;
  const bx = ball.pos.x + ball.vel.x * lead;
  const by = ball.pos.y + ball.vel.y * lead;

  const ownGoalX = -bot.attackX; // the end the bot must protect
  const ballNearOwnGoal = Math.abs(bx - ownGoalX) < 16;

  if (ballNearOwnGoal && Math.sign(bx) === Math.sign(ownGoalX)) {
    // defend: put itself on the goal side of the ball so any contact
    // knocks the ball back up-field
    _aim.set(
      THREE.MathUtils.clamp(bx + Math.sign(ownGoalX) * (ball.r + bot.r), -HX + 1, HX - 1),
      by,
    );
  } else {
    // attack: line up on the far side of the ball from the target goal, so
    // driving through the ball sends it goalward
    _aim.set(bot.attackX - bx, GOAL_MID - by);
    if (_aim.lengthSq() < 1e-6) _aim.set(-1, 0);
    _aim.normalize().multiplyScalar(-(ball.r + bot.r + 0.25)).add({ x: bx, y: by });
  }

  // human error
  _aim.x += (Math.random() - 0.5) * 2 * AI_TUNE.aim;
  _aim.y += (Math.random() - 0.5) * 2 * AI_TUNE.aim;

  bot.want.set(
    THREE.MathUtils.clamp(_aim.x, -HX + 1.2, HX - 1.2),
    THREE.MathUtils.clamp(_aim.y, bot.r, ARENA.h - 1.2),
  );
}

// Translate "where I want to be" into the same inputs a human presses.
function botDrive() {
  const g = bot.grapple;
  const dx = bot.want.x - bot.pos.x;
  const dy = bot.want.y - bot.pos.y;

  bot.input.jump = false;

  if (g.active) {
    // While hanging, A/D drives circulation around the anchor. Because the
    // anchor is above, `move` maps directly to horizontal travel direction.
    bot.input.move = Math.sign(dx) || 1;

    const highEnough = bot.pos.y > bot.want.y - 1.5;
    const movingRightWay = bot.vel.x * Math.sign(dx) > 0 || Math.abs(dx) < 1.5;
    const nearTarget = Math.hypot(dx, dy) < 2.5;
    if (
      g.time > AI_TUNE.ropeMaxTime ||
      nearTarget ||
      (highEnough && movingRightWay) ||
      bot.pos.y > ARENA.h - 2
    ) {
      releaseGrapple(bot);
    }
    return;
  }

  bot.input.move = Math.abs(dx) > 0.6 ? Math.sign(dx) : 0;

  if (dy > 2.5) {
    // needs height: jump off the floor, else throw a rope up-and-forward and
    // let the pendulum carry it
    if (bot.grounded) {
      bot.input.jump = true;
    } else if (bot.vel.y < 2.5) {
      const dir = Math.sign(dx) || Math.sign(bot.vel.x) || 1;
      const L = MAX_ROPE * 0.92;
      const inv = 1 / Math.hypot(0.55, 1);
      fireGrapple(bot, bot.pos.x + dir * 0.55 * inv * L, bot.pos.y + 1 * inv * L);
      stats.botGrapples += 1;
    }
  }
}

// ------------------------------------------------------------------ physics
const _rope = new THREE.Vector2();
const _n = new THREE.Vector2();

// adds speed along dir only up to maxSpeed, so momentum gained from
// swinging is never clamped away (Quake-style accelerate)
function runAccelerate(e, dir, maxSpeed, accel, h) {
  const current = e.vel.x * dir;
  const add = maxSpeed - current;
  if (add <= 0) return;
  e.vel.x += dir * Math.min(accel * h, add);
}

function stepEntity(e, h) {
  const g = e.grapple;
  const move = e.input.move;

  if (g.active) {
    g.time += h;
    if (move !== 0) {
      // tangential force perpendicular to the rope → consistent circulation
      // around the anchor (rope dir rotated +90° is (-y, x))
      _rope.copy(e.pos).sub(g.anchor).normalize();
      const a = move * SWING_ACCEL * e.swingScale * h;
      e.vel.x += -_rope.y * a;
      e.vel.y += _rope.x * a;
    }
  } else if (move !== 0) {
    const max = RUN_SPEED * e.runScale;
    if (e.grounded) runAccelerate(e, move, max, 110, h);
    else runAccelerate(e, move, max, 30, h); // mild air control
  }

  if (e.grounded) {
    if (!g.active && move === 0) {
      e.vel.x *= Math.max(0, 1 - 10 * h); // ground friction
    }
    if (e.input.jump) {
      e.vel.y = JUMP_SPEED;
      e.grounded = false;
    }
  }

  e.vel.y -= PLAYER_GRAVITY * h;

  // integrate + rigid rope constraint (pendulum)
  e.pos.addScaledVector(e.vel, h);

  if (g.active) {
    _rope.copy(e.pos).sub(g.anchor);
    const dist = _rope.length();
    if (dist > g.len && dist > 1e-6) {
      _rope.multiplyScalar(1 / dist);
      e.pos.copy(g.anchor).addScaledVector(_rope, g.len);
      const radial = e.vel.dot(_rope);
      if (radial > 0) e.vel.addScaledVector(_rope, -radial);
    }
  }

  // arena bounds
  e.grounded = false;
  const px = HX - e.r;
  if (e.pos.x < -px) { e.pos.x = -px; e.vel.x = 0; }
  if (e.pos.x > px) { e.pos.x = px; e.vel.x = 0; }
  if (e.pos.y < e.r) {
    e.pos.y = e.r;
    if (e.vel.y < 0) e.vel.y = 0;
    e.grounded = true;
  }
  if (e.pos.y > ARENA.h - e.r) {
    e.pos.y = ARENA.h - e.r;
    if (e.vel.y > 0) e.vel.y = 0;
  }
}

// player slams into ball: closing speed transfers with a punch multiplier
function kickBall(e) {
  _n.copy(ball.pos).sub(e.pos);
  const dist = _n.length();
  const minDist = ball.r + e.r;
  if (dist >= minDist || dist < 1e-6) return;
  _n.multiplyScalar(1 / dist);
  ball.pos.copy(e.pos).addScaledVector(_n, minDist);
  const closing = (e.vel.x - ball.vel.x) * _n.x + (e.vel.y - ball.vel.y) * _n.y;
  if (closing > 0) {
    ball.vel.addScaledVector(_n, closing * KICK_MULTIPLIER + KICK_BASE);
    e.vel.addScaledVector(_n, -closing * 0.25);
    if (e === bot) stats.botKicks += 1;
    else stats.humanKicks += 1;
  }
}

// equal-mass bump so the two players can body-check each other
function collideEntities(a, b) {
  _n.copy(b.pos).sub(a.pos);
  const dist = _n.length();
  const minDist = a.r + b.r;
  if (dist >= minDist || dist < 1e-6) return;
  _n.multiplyScalar(1 / dist);
  const overlap = (minDist - dist) / 2;
  a.pos.addScaledVector(_n, -overlap);
  b.pos.addScaledVector(_n, overlap);
  const closing = (a.vel.x - b.vel.x) * _n.x + (a.vel.y - b.vel.y) * _n.y;
  if (closing > 0) {
    a.vel.addScaledVector(_n, -closing * 0.85);
    b.vel.addScaledVector(_n, closing * 0.85);
  }
}

function step(h) {
  for (const e of entities) stepEntity(e, h);

  // ---- ball physics
  ball.vel.y -= BALL_GRAVITY * h;
  ball.vel.multiplyScalar(Math.max(0, 1 - 0.06 * h));
  if (ball.vel.length() > 50) ball.vel.setLength(50);
  ball.pos.addScaledVector(ball.vel, h);

  // ---- goal line: the ball only enters the mouth if it clears both
  // crossbars, and only scores once it is *entirely* past the line
  if (ball.inGoal === 0) {
    if (fitsMouth() && ball.pos.x - ball.r < -HX) ball.inGoal = -1;
    else if (fitsMouth() && ball.pos.x + ball.r > HX) ball.inGoal = 1;
  }

  if (ball.inGoal === -1) {
    if (ball.pos.x + ball.r <= -HX) { goalScored('orange'); return; }
    if (ball.pos.x - ball.r >= -HX) ball.inGoal = 0; // squeezed back out
  } else if (ball.inGoal === 1) {
    if (ball.pos.x - ball.r >= HX) { goalScored('blue'); return; }
    if (ball.pos.x + ball.r <= HX) ball.inGoal = 0;
  }

  if (ball.inGoal === 0) {
    // solid end wall
    const bx = HX - ball.r;
    if (ball.pos.x < -bx) {
      ball.pos.x = -bx;
      ball.vel.x = -ball.vel.x * BALL_RESTITUTION;
    }
    if (ball.pos.x > bx) {
      ball.pos.x = bx;
      ball.vel.x = -ball.vel.x * BALL_RESTITUTION;
    }
  } else {
    // inside the recess: bounce off the back of the net and its roof/floor
    const backX = HX + GOAL_DEPTH - 0.5 - ball.r;
    if (ball.pos.x < -backX) { ball.pos.x = -backX; ball.vel.x = -ball.vel.x * BALL_RESTITUTION; }
    if (ball.pos.x > backX) { ball.pos.x = backX; ball.vel.x = -ball.vel.x * BALL_RESTITUTION; }
    const lo = GOAL_BOTTOM + 0.25 + ball.r;
    const hi = GOAL_TOP - 0.25 - ball.r;
    if (ball.pos.y < lo) { ball.pos.y = lo; ball.vel.y = -ball.vel.y * BALL_RESTITUTION; }
    if (ball.pos.y > hi) { ball.pos.y = hi; ball.vel.y = -ball.vel.y * BALL_RESTITUTION; }
  }

  if (ball.pos.y < ball.r) {
    ball.pos.y = ball.r;
    ball.vel.y = Math.abs(ball.vel.y) > 2 ? -ball.vel.y * BALL_RESTITUTION : 0;
    ball.vel.x *= Math.max(0, 1 - 1.2 * h); // rolling friction
  }
  if (ball.pos.y > ARENA.h - ball.r) {
    ball.pos.y = ARENA.h - ball.r;
    ball.vel.y = -ball.vel.y * BALL_RESTITUTION;
  }

  for (const e of entities) kickBall(e);
  collideEntities(human, bot);
}

// --------------------------------------------------------------------- loop
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  fitCamera();
});

const clock = new THREE.Clock();
const SUBSTEPS = 3;

function tick(dt) {
  readHumanInput();
  botThink(dt);
  botDrive();
  const h = dt / SUBSTEPS;
  for (let i = 0; i < SUBSTEPS; i++) step(h);
}

// ?sim=SECONDS runs the fixed-step simulation synchronously with no rendering,
// so a headless browser can measure how the AI actually plays (the human just
// stands still). Results land in the ?debug readout.
let simSeconds = 0;
if (params.has('sim')) {
  simSeconds = Math.min(parseFloat(params.get('sim')) || 30, 600);
  paused = false;
  overlay.style.display = 'none';
  const frameDt = 1 / 60;
  for (let t = 0; t < simSeconds; t += frameDt) tick(frameDt);
}

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (!paused) tick(dt);

  // ---- visuals
  for (const e of entities) {
    e.mesh.position.set(e.pos.x, e.pos.y, 0);
    if (Math.abs(e.vel.x) > 0.5) e.visor.position.x = Math.sign(e.vel.x) * 0.55;
    if (e.grapple.active) {
      const positions = e.ropeGeometry.attributes.position;
      positions.setXYZ(0, e.pos.x, e.pos.y, 0);
      positions.setXYZ(1, e.grapple.anchor.x, e.grapple.anchor.y, 0);
      positions.needsUpdate = true;
    }
  }

  ballMesh.position.set(ball.pos.x, ball.pos.y, 0);
  if (Math.abs(ball.vel.x) > 0.2) {
    ballMesh.rotation.z -= (ball.vel.x / ball.r) * dt;
  }

  if (debugEl) {
    const f = (n) => n.toFixed(1).padStart(6);
    debugEl.textContent =
      `score      ${score.blue} - ${score.orange}\n` +
      `ball    pos${f(ball.pos.x)}${f(ball.pos.y)}  vel${f(ball.vel.x)}${f(ball.vel.y)}\n` +
      `bot     pos${f(bot.pos.x)}${f(bot.pos.y)}  vel${f(bot.vel.x)}${f(bot.vel.y)}\n` +
      `bot want   ${f(bot.want.x)}${f(bot.want.y)}  rope ${bot.grapple.active ? 'yes' : 'no'}\n` +
      `kicks   bot ${stats.botKicks}  human ${stats.humanKicks}  ` +
      `botGrapples ${stats.botGrapples}\n` +
      `simulated  ${simSeconds}s   inGoal ${ball.inGoal}`;
  }

  renderer.render(scene, camera);
});
