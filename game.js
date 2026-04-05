const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

let W, H, cx, cy, orbitR;
function resize() {
  W = canvas.width = window.innerWidth;
  H = canvas.height = window.innerHeight;
  cx = W / 2; cy = H / 2;
  orbitR = Math.min(W, H) * 0.22;
}
resize();
window.addEventListener('resize', resize);

// State
const STATE = { MENU: 0, PLAY: 1, DEAD: 2 };
let state = STATE.MENU;
let angle = 0, dir = 1, speed = 2, score = 0, elapsed = 0;
let highScore = +localStorage.getItem('orbit-hi') || 0;
let obstacles = [], particles = [], trail = [];
let deathParticles = [], flashAlpha = 0;
let lastTime = 0, speedTimer = 0;

// Player
const PLAYER_R = 7;
const TRAIL_LEN = 40;
const NEAR_MISS = 15;

function playerPos() {
  return { x: cx + Math.cos(angle) * orbitR, y: cy + Math.sin(angle) * orbitR };
}

// Input
function tap() {
  if (state === STATE.MENU) { startGame(); return; }
  if (state === STATE.DEAD) { state = STATE.MENU; return; }
  dir *= -1;
}
window.addEventListener('pointerdown', tap);
window.addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); tap(); } });

function startGame() {
  state = STATE.PLAY;
  angle = -Math.PI / 2; dir = 1; speed = 2; score = 0; elapsed = 0;
  obstacles = []; particles = []; trail = []; deathParticles = [];
  speedTimer = 0; flashAlpha = 0;
  lastTime = performance.now();
}

// Obstacles
function spawnObstacle() {
  const types = ['line', 'ring', 'bar'];
  const type = types[Math.random() * 3 | 0];
  if (type === 'line') {
    const a = Math.random() * Math.PI * 2;
    const dist = Math.max(W, H) * 0.8;
    const sx = cx + Math.cos(a) * dist;
    const sy = cy + Math.sin(a) * dist;
    const jitter = (Math.random() - 0.5) * orbitR * 0.8;
    const tx = cx + Math.cos(a + Math.PI) * dist + jitter;
    const ty = cy + Math.sin(a + Math.PI) * dist + jitter;
    const spd = 180 + speed * 30;
    const dx = tx - sx, dy = ty - sy;
    const len = Math.sqrt(dx * dx + dy * dy);
    obstacles.push({ type: 'line', x: sx, y: sy, vx: dx / len * spd, vy: dy / len * spd, life: 0, maxLife: len / spd, len: 50 + Math.random() * 40 });
  } else if (type === 'ring') {
    obstacles.push({ type: 'ring', r: 0, maxR: orbitR * 2.2, speed: 100 + speed * 20, life: 0, thick: 3 });
  } else {
    const a = Math.random() * Math.PI * 2;
    const rotSpd = (1.5 + Math.random()) * (Math.random() < 0.5 ? 1 : -1);
    obstacles.push({ type: 'bar', angle: a, rotSpeed: rotSpd, len: orbitR * 1.6, life: 0, maxLife: 3 + Math.random() * 2, thick: 4 });
  }
}

function updateObstacles(dt) {
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i];
    o.life += dt;
    if (o.type === 'line') {
      o.x += o.vx * dt; o.y += o.vy * dt;
      if (o.life > o.maxLife + 0.5) { obstacles.splice(i, 1); continue; }
    } else if (o.type === 'ring') {
      o.r += o.speed * dt;
      if (o.r > o.maxR) { obstacles.splice(i, 1); continue; }
    } else if (o.type === 'bar') {
      o.angle += o.rotSpeed * dt;
      if (o.life > o.maxLife) { obstacles.splice(i, 1); continue; }
    }
  }
}

function drawObstacles() {
  for (const o of obstacles) {
    if (o.type === 'line') {
      const nx = -o.vy, ny = o.vx;
      const mag = Math.sqrt(nx * nx + ny * ny);
      const ux = nx / mag * o.len / 2, uy = ny / mag * o.len / 2;
      ctx.strokeStyle = '#ff3333';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#ff3333';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(o.x - ux, o.y - uy);
      ctx.lineTo(o.x + ux, o.y + uy);
      ctx.stroke();
      ctx.shadowBlur = 0;
    } else if (o.type === 'ring') {
      const alpha = Math.max(0, 1 - o.r / o.maxR);
      ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
      ctx.lineWidth = o.thick;
      ctx.beginPath();
      ctx.arc(cx, cy, o.r, 0, Math.PI * 2);
      ctx.stroke();
    } else if (o.type === 'bar') {
      const alpha = o.life < 0.3 ? o.life / 0.3 : o.life > o.maxLife - 0.5 ? (o.maxLife - o.life) / 0.5 : 1;
      ctx.strokeStyle = `rgba(255,100,100,${Math.max(0, alpha)})`;
      ctx.lineWidth = o.thick;
      ctx.shadowColor = '#ff4444';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(o.angle) * o.len, cy + Math.sin(o.angle) * o.len);
      ctx.lineTo(cx - Math.cos(o.angle) * o.len, cy - Math.sin(o.angle) * o.len);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }
}

// Collision
function distPointSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.sqrt((px - ax) ** 2 + (py - ay) ** 2);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx2 = ax + t * dx, cy2 = ay + t * dy;
  return Math.sqrt((px - cx2) ** 2 + (py - cy2) ** 2);
}

function checkCollisions(px, py) {
  let nearMiss = false;
  for (const o of obstacles) {
    let dist = Infinity;
    if (o.type === 'line') {
      const nx = -o.vy, ny = o.vx;
      const mag = Math.sqrt(nx * nx + ny * ny);
      const ux = nx / mag * o.len / 2, uy = ny / mag * o.len / 2;
      dist = distPointSeg(px, py, o.x - ux, o.y - uy, o.x + ux, o.y + uy);
    } else if (o.type === 'ring') {
      const dr = Math.sqrt((px - cx) ** 2 + (py - cy) ** 2);
      dist = Math.abs(dr - o.r);
      if (dist < o.thick / 2 + PLAYER_R) return { hit: true };
      if (dist < NEAR_MISS + PLAYER_R) nearMiss = true;
      continue;
    } else if (o.type === 'bar') {
      const alpha = o.life < 0.3 ? o.life / 0.3 : 1;
      if (alpha < 0.5) continue;
      const ax = cx + Math.cos(o.angle) * o.len, ay = cy + Math.sin(o.angle) * o.len;
      const bx = cx - Math.cos(o.angle) * o.len, by = cy - Math.sin(o.angle) * o.len;
      dist = distPointSeg(px, py, ax, ay, bx, by);
    }
    if (dist < PLAYER_R + 2) return { hit: true };
    if (dist < PLAYER_R + NEAR_MISS) nearMiss = true;
  }
  return { hit: false, nearMiss };
}

// Particles
function spawnNearMissParticles(px, py) {
  for (let i = 0; i < 5; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 30 + Math.random() * 60;
    particles.push({ x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.4 + Math.random() * 0.3, maxLife: 0.4 + Math.random() * 0.3, r: 2 });
  }
}

function spawnDeathParticles(px, py) {
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 50 + Math.random() * 200;
    deathParticles.push({ x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, maxLife: 0.8 + Math.random() * 0.6, r: 2 + Math.random() * 4 });
  }
}

function updateParticles(arr, dt) {
  for (let i = arr.length - 1; i >= 0; i--) {
    const p = arr[i];
    p.life -= dt;
    if (p.life !== undefined && arr === particles) {
      if (p.life <= 0) { arr.splice(i, 1); continue; }
    }
    if (arr === deathParticles) {
      p.life += dt;
      if (p.life > p.maxLife) { arr.splice(i, 1); continue; }
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.97;
    p.vy *= 0.97;
  }
}

function drawParticles(arr, color) {
  for (const p of arr) {
    const alpha = arr === deathParticles ? Math.max(0, 1 - p.life / p.maxLife) : p.life / p.maxLife;
    ctx.fillStyle = color.replace('A', Math.max(0, alpha).toFixed(2));
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * alpha, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Spawn timer
let spawnTimer = 0;
function getSpawnInterval() { return Math.max(0.4, 1.8 - (speed - 2) * 0.25); }

// Main loop
let nearMissCooldown = 0;

function update(now) {
  requestAnimationFrame(update);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, W, H);

  if (state === STATE.MENU) {
    drawMenu();
    return;
  }

  if (state === STATE.DEAD) {
    drawDeath(dt);
    return;
  }

  // Update speed
  elapsed += dt;
  speedTimer += dt;
  if (speedTimer >= 5) { speedTimer -= 5; speed = Math.min(6, speed + 0.1); }
  score = elapsed;

  // Move player
  angle += dir * speed * dt;

  // Trail
  const p = playerPos();
  trail.push({ a: angle, t: 1 });
  if (trail.length > TRAIL_LEN) trail.shift();
  for (const t of trail) t.t -= dt * 3;

  // Spawn obstacles
  spawnTimer += dt;
  if (spawnTimer >= getSpawnInterval()) { spawnTimer = 0; spawnObstacle(); }

  updateObstacles(dt);

  // Collisions
  nearMissCooldown -= dt;
  const col = checkCollisions(p.x, p.y);
  if (col.hit) {
    die(p.x, p.y);
    return;
  }
  if (col.nearMiss && nearMissCooldown <= 0) {
    spawnNearMissParticles(p.x, p.y);
    nearMissCooldown = 0.2;
  }

  updateParticles(particles, dt);

  // Draw
  drawOrbitRing();
  drawTrail();
  drawObstacles();
  drawPlayer(p);
  drawParticles(particles, 'rgba(0,229,255,A)');
  drawScore();
}

function drawOrbitRing() {
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
  ctx.stroke();
}

function drawTrail() {
  for (let i = 0; i < trail.length - 1; i++) {
    const t = trail[i];
    if (t.t <= 0) continue;
    const alpha = Math.max(0, t.t) * 0.6;
    const x = cx + Math.cos(t.a) * orbitR;
    const y = cy + Math.sin(t.a) * orbitR;
    ctx.fillStyle = `rgba(0,229,255,${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x, y, PLAYER_R * alpha * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPlayer(p) {
  ctx.shadowColor = '#00E5FF';
  ctx.shadowBlur = 20;
  ctx.fillStyle = '#00E5FF';
  ctx.beginPath();
  ctx.arc(p.x, p.y, PLAYER_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

function drawScore() {
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 48px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(score.toFixed(1), cx, 30);
}

function drawMenu() {
  // Title
  ctx.shadowColor = '#00E5FF';
  ctx.shadowBlur = 30;
  ctx.fillStyle = '#00E5FF';
  ctx.font = 'bold 72px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ORBIT', cx, cy - 40);
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#888';
  ctx.font = '18px monospace';
  ctx.fillText('tap or press space to start', cx, cy + 30);

  if (highScore > 0) {
    ctx.fillStyle = '#555';
    ctx.font = '16px monospace';
    ctx.fillText('best: ' + highScore.toFixed(1) + 's', cx, cy + 70);
  }

  // Decorative orbit ring
  drawOrbitRing();
  const demoAngle = performance.now() / 1000 * 1.5;
  const dx = cx + Math.cos(demoAngle) * orbitR;
  const dy = cy + Math.sin(demoAngle) * orbitR;
  ctx.shadowColor = '#00E5FF';
  ctx.shadowBlur = 15;
  ctx.fillStyle = '#00E5FF';
  ctx.beginPath();
  ctx.arc(dx, dy, PLAYER_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

function die(px, py) {
  state = STATE.DEAD;
  flashAlpha = 1;
  spawnDeathParticles(px, py);
  if (score > highScore) {
    highScore = score;
    localStorage.setItem('orbit-hi', highScore.toFixed(1));
  }
}

function drawDeath(dt) {
  // Flash
  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flashAlpha.toFixed(2)})`;
    ctx.fillRect(0, 0, W, H);
    flashAlpha -= dt * 3;
  }

  updateParticles(deathParticles, dt);
  drawOrbitRing();
  drawObstacles();
  drawParticles(deathParticles, 'rgba(0,229,255,A)');

  // Score
  if (flashAlpha <= 0.3) {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 48px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(score.toFixed(1) + 's', cx, cy - 30);

    ctx.fillStyle = '#888';
    ctx.font = '20px monospace';
    ctx.fillText('best: ' + highScore.toFixed(1) + 's', cx, cy + 20);

    ctx.fillStyle = '#555';
    ctx.font = '16px monospace';
    ctx.fillText('tap to continue', cx, cy + 60);
  }
}

lastTime = performance.now();
requestAnimationFrame(update);
