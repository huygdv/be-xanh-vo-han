import * as THREE from 'three';

const container = document.getElementById('canvas-container');
const storyEl = document.getElementById('story');
const progressEl = document.getElementById('progress');
const progressText = document.getElementById('progress-text');
const dayEl = document.getElementById('day');
const uiEls = [
  document.getElementById('ui-top'),
  document.getElementById('story'),
  document.getElementById('ui-progress'),
  document.getElementById('ui-hint'),
  document.getElementById('ui-controls'),
];

const STORAGE_KEY = 'be-xanh-infinite-v4';
const SEGMENTS = 10;
const SEGMENT_WIDTH = 10;
const TANK_DEPTH = 6;
const TANK_HEIGHT = 4;

let scene, camera, renderer, tankGroup, ambient, keyLight, fillLight, causticLight;
let scrollOffset = 0, targetScroll = 0;
let fishProgress = 0.08;
let day = 1, viewMode = false, lightMode = 0;
let clock = new THREE.Clock();
let particles, smallFish, school = [], companion = null;
let plants = [], foodParticles = [], rocks = [];
let isDragging = false, lastPointerX = 0;
let mediaRecorder = null, recordedChunks = [], isRecording = false, recordStart = 0;
const recordEvents = [];
let metrics = { fps: 0, plantCount: 0, fishCount: 0, lastCheck: 0 };

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (typeof d.fishProgress === 'number') fishProgress = THREE.MathUtils.clamp(d.fishProgress, 0, 1);
    if (typeof d.lightMode === 'number') lightMode = d.lightMode % 3;
  } catch (_) {}
}
function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ fishProgress, lightMode })); } catch (_) {}
}

function createCausticTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const nx = x / 256 * 8, ny = y / 256 * 8;
      const v = Math.sin(nx * 1.7 + ny * 0.9) * Math.cos(nx * 0.6 - ny * 1.3) * 0.5 + 0.5;
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i+1] = img.data[i+2] = Math.floor(v * 255);
      img.data[i+3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function init() {
  loadState();
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d2a35);
  scene.fog = new THREE.FogExp2(0x0d2a35, 0.008);

  camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 180);
  camera.position.set(0, 0.3, 10);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.8;
  container.appendChild(renderer.domElement);

  ambient = new THREE.AmbientLight(0xb0e0e8, 0.45);
  scene.add(ambient);

  keyLight = new THREE.DirectionalLight(0xfff8e0, 2.8);
  keyLight.position.set(2, 14, 7);
  scene.add(keyLight);

  fillLight = new THREE.DirectionalLight(0x70d8d0, 0.6);
  fillLight.position.set(-7, 1, -1);
  scene.add(fillLight);

  const causticTex = createCausticTexture();
  causticLight = new THREE.SpotLight(0xffffff, 3.5, 30, Math.PI / 5, 0.5);
  causticLight.position.set(0, 8, 0);
  causticLight.map = causticTex;
  scene.add(causticLight);

  tankGroup = new THREE.Group();
  scene.add(tankGroup);

  createTank();
  createEnvironment();
  createFish();
  createParticles();
  applyLightMode();

  window.addEventListener('resize', onResize);
  window.addEventListener('wheel', onWheel, { passive: false });
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  setupUI();
  updateStory();
  animate();
  setInterval(selfCheck, 8000);
}

function createTank() {
  const totalW = SEGMENTS * SEGMENT_WIDTH;

  const floorMat = new THREE.MeshStandardMaterial({ color: 0x1e3a32, roughness: 0.75, metalness: 0.05 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(totalW + 8, TANK_DEPTH + 3), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -TANK_HEIGHT / 2;
  tankGroup.add(floor);

  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(totalW + 8, TANK_HEIGHT + 1.5),
    new THREE.MeshStandardMaterial({ color: 0x152830, roughness: 0.65 })
  );
  back.position.set(0, 0, -TANK_DEPTH / 2);
  tankGroup.add(back);

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xe0f8ff, transparent: true, opacity: 0.08,
    roughness: 0.02, transmission: 0.92, thickness: 0.35, clearcoat: 0.8
  });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(totalW + 8, TANK_HEIGHT + 1.5), glass);
  front.position.set(0, 0, TANK_DEPTH / 2 + 0.12);
  tankGroup.add(front);
}

function createEnvironment() {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const startX = -totalW / 2 + SEGMENT_WIDTH / 2;

  for (let i = 0; i < SEGMENTS; i++) {
    const cx = startX + i * SEGMENT_WIDTH;

    for (let s = 0; s < 7; s++) {
      const size = 0.15 + Math.random() * 0.7;
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(size, 1),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.48, 0.04, 0.22 + Math.random() * 0.18),
          roughness: 0.82
        })
      );
      rock.position.set(
        cx + (Math.random() - 0.5) * SEGMENT_WIDTH * 0.9,
        -TANK_HEIGHT / 2 + size * 0.4,
        (Math.random() - 0.5) * TANK_DEPTH * 0.65
      );
      rock.rotation.set(Math.random(), Math.random(), Math.random());
      rocks.push(rock);
      tankGroup.add(rock);
    }

    const plantCount = 14 + Math.floor(Math.random() * 8);
    for (let p = 0; p < plantCount; p++) {
      const h = 0.9 + Math.random() * 2.2;
      const segs = 6 + Math.floor(Math.random() * 4);
      const plant = new THREE.Mesh(
        new THREE.ConeGeometry(0.05 + Math.random() * 0.06, h, segs),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.34 + Math.random() * 0.06, 0.65, 0.35 + Math.random() * 0.22),
          roughness: 0.6
        })
      );
      plant.position.set(
        cx + (Math.random() - 0.5) * SEGMENT_WIDTH * 0.95,
        -TANK_HEIGHT / 2 + h * 0.5,
        (Math.random() - 0.5) * TANK_DEPTH * 0.7
      );
      plant.userData.phase = Math.random() * Math.PI * 2;
      plant.userData.sway = 0.06 + Math.random() * 0.05;
      plants.push(plant);
      tankGroup.add(plant);
    }
  }
  metrics.plantCount = plants.length;
}

function makeFish(color, scale = 1) {
  const g = new THREE.Group();
  const bodyGeo = new THREE.SphereGeometry(0.16 * scale, 12, 8);
  bodyGeo.scale(1.9, 0.65, 0.48);
  const body = new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.3 }));
  g.add(body);

  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.09 * scale, 0.24 * scale, 5),
    new THREE.MeshStandardMaterial({ color, roughness: 0.35 })
  );
  tail.rotation.z = -Math.PI / 2;
  tail.position.x = -0.28 * scale;
  g.add(tail);

  const fin = new THREE.Mesh(
    new THREE.PlaneGeometry(0.12 * scale, 0.08 * scale),
    new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  fin.position.set(0.05 * scale, 0.08 * scale, 0);
  fin.rotation.x = Math.PI / 2;
  g.add(fin);

  g.userData.phase = Math.random() * Math.PI * 2;
  g.userData.speed = 0.35 + Math.random() * 0.8;
  return g;
}

function createFish() {
  smallFish = makeFish(0xffc050, 1.15);
  tankGroup.add(smallFish);

  const homeX = (SEGMENTS * SEGMENT_WIDTH) / 2 - SEGMENT_WIDTH * 1.1;
  for (let i = 0; i < 20; i++) {
    const f = makeFish(0xff6840, 0.65 + Math.random() * 0.4);
    f.position.set(homeX + (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2.2);
    school.push(f);
    tankGroup.add(f);
  }
  metrics.fishCount = 1 + school.length;

  companion = makeFish(0x60d0ff, 0.95);
  companion.visible = false;
  tankGroup.add(companion);
}

function createParticles() {
  const count = 4200;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * totalW;
    pos[i * 3 + 1] = (Math.random() - 0.5) * TANK_HEIGHT * 0.75;
    pos[i * 3 + 2] = (Math.random() - 0.5) * TANK_DEPTH * 0.7;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  particles = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xa0f0e8, size: 0.018, transparent: true, opacity: 0.65, depthWrite: false
  }));
  tankGroup.add(particles);
}

function spawnFood(worldX) {
  for (let i = 0; i < 16; i++) {
    const p = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 5, 5),
      new THREE.MeshStandardMaterial({ color: 0xf8d090 })
    );
    p.position.set(worldX + (Math.random() - 0.5) * 1.1, TANK_HEIGHT / 2 - 0.15, (Math.random() - 0.5) * 1.6);
    p.userData.vy = -0.18 - Math.random() * 0.12;
    p.userData.life = 5;
    foodParticles.push(p);
    tankGroup.add(p);
  }
}

function applyLightMode() {
  const presets = [
    { key: 0xfff8e0, amb: 0xb0e0e8, exp: 1.8, fog: 0x0d2a35 },
    { key: 0xffb070, amb: 0x906858, exp: 1.25, fog: 0x1c1610 },
    { key: 0x5a98b8, amb: 0x284858, exp: 0.7, fog: 0x0a141c },
  ];
  const p = presets[lightMode];
  keyLight.color.setHex(p.key);
  ambient.color.setHex(p.amb);
  renderer.toneMappingExposure = p.exp;
  scene.background.setHex(p.fog);
  scene.fog.color.setHex(p.fog);
}

function onWheel(e) { e.preventDefault(); targetScroll += e.deltaY * 0.009; clampScroll(); }
function onPointerDown(e) {
  if (e.target.closest && e.target.closest('button')) return;
  isDragging = true; lastPointerX = e.clientX;
  if (!viewMode) { spawnFood(scrollOffset); advanceProgress(0.008); }
}
function onPointerMove(e) {
  if (!isDragging) return;
  targetScroll -= (e.clientX - lastPointerX) * 0.012;
  lastPointerX = e.clientX;
  clampScroll();
}
function onPointerUp() { isDragging = false; }
function clampScroll() {
  const max = (SEGMENTS * SEGMENT_WIDTH) / 2 - 5;
  targetScroll = THREE.MathUtils.clamp(targetScroll, -max, max);
}

function logEvent(type, data = {}) {
  if (!isRecording) return;
  recordEvents.push({ t: +(performance.now() - recordStart).toFixed(1), type, ...data });
}

function captureSnapshot() {
  const ts = Date.now();
  try {
    renderer.domElement.toBlob(blob => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `be-xanh-${ts}.png`;
      a.click();
    }, 'image/png');
  } catch (_) {}
  const json = {
    app: 'be-xanh-vo-han',
    type: 'evidence',
    fishProgress,
    lightMode,
    day,
    metrics,
    recordedAt: new Date().toISOString()
  };
  const j = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
  const ja = document.createElement('a');
  ja.href = URL.createObjectURL(j);
  ja.download = `be-xanh-${ts}.json`;
  ja.click();
}

function startRecording() {
  if (!renderer.domElement.captureStream || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) {
    captureSnapshot();
    return;
  }
  try {
    const stream = renderer.domElement.captureStream(30);
    mediaRecorder = new MediaRecorder(stream);
    recordedChunks = [];
    recordEvents.length = 0;
    recordStart = performance.now();
    mediaRecorder.ondataavailable = e => { if (e.data?.size) recordedChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      const ts = Date.now();
      const blob = new Blob(recordedChunks, { type: 'video/webm' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `be-xanh-${ts}.webm`;
      a.click();
      captureSnapshot();
    };
    mediaRecorder.start(400);
    isRecording = true;
    document.getElementById('btn-record').textContent = 'Stop';
    document.getElementById('btn-record').classList.add('active');
  } catch (e) {
    captureSnapshot();
  }
}

function stopRecording() {
  if (!isRecording || !mediaRecorder) return;
  mediaRecorder.stop();
  isRecording = false;
  document.getElementById('btn-record').textContent = 'Record';
  document.getElementById('btn-record').classList.remove('active');
}

function setupUI() {
  document.getElementById('btn-feed').onclick = () => { logEvent('feed'); spawnFood(scrollOffset); advanceProgress(0.02); };
  document.getElementById('btn-care').onclick = () => { logEvent('care'); advanceProgress(0.035); };
  document.getElementById('btn-light').onclick = () => { lightMode = (lightMode + 1) % 3; logEvent('light', { mode: lightMode }); applyLightMode(); saveState(); };
  document.getElementById('btn-view').onclick = () => {
    viewMode = !viewMode;
    logEvent('view', { on: viewMode });
    uiEls.forEach(el => el.classList.toggle('hidden', viewMode));
  };
  document.getElementById('btn-record').onclick = () => isRecording ? stopRecording() : startRecording();
}

function advanceProgress(amount) {
  const before = fishProgress;
  fishProgress = Math.min(1, fishProgress + amount);
  if (fishProgress !== before) { updateStory(); saveState(); }
}

function updateStory() {
  const pct = Math.round(fishProgress * 100);
  progressEl.style.width = pct + '%';
  progressText.textContent = pct + '%';
  day = 1 + Math.floor(fishProgress * 14);
  dayEl.textContent = `Ngày ${String(day).padStart(2, '0')}`;
  companion.visible = fishProgress >= 0.25;

  if (fishProgress < 0.18) storyEl.textContent = 'Cá nhỏ còn xa. Chăm các đoạn gần để nó tiến dần.';
  else if (fishProgress < 0.42) storyEl.textContent = 'Nó bắt đầu bơi. Bạn đồng hành xuất hiện.';
  else if (fishProgress < 0.72) storyEl.textContent = 'Đường về rõ hơn. Ánh sáng phía trước ấm dần.';
  else if (fishProgress < 0.92) storyEl.textContent = 'Gần đến nhà. Đàn cá đang chờ.';
  else storyEl.textContent = 'Đoàn tụ. Bể trở nên yên và đầy.';
}

function updateFish(t) {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const x = THREE.MathUtils.lerp(-totalW / 2 + 1.8, totalW / 2 - 2.2, fishProgress);
  smallFish.position.set(x, Math.sin(t * 1.05) * 0.5, Math.sin(t * 0.7) * 0.6);
  smallFish.rotation.y = Math.sin(t * 0.5) * 0.3;

  if (companion.visible) {
    companion.position.set(x - 0.7 + Math.sin(t * 0.95) * 0.15, Math.sin(t * 1.25 + 1.2) * 0.35, smallFish.position.z + 0.5);
  }
  school.forEach(f => {
    f.position.y += Math.sin(t * f.userData.speed + f.userData.phase) * 0.006;
    f.rotation.y = Math.sin(t * 0.4 + f.userData.phase) * 0.2;
  });
}

function updatePlants(t) {
  plants.forEach(p => {
    p.rotation.z = Math.sin(t * 0.55 + p.userData.phase) * p.userData.sway;
  });
}

function updateFood(dt) {
  for (let i = foodParticles.length - 1; i >= 0; i--) {
    const p = foodParticles[i];
    p.userData.life -= dt;
    p.position.y += p.userData.vy * dt;
    p.userData.vy -= 0.08 * dt;
    if (p.position.y < -TANK_HEIGHT / 2 + 0.08 || p.userData.life <= 0) {
      tankGroup.remove(p);
      foodParticles.splice(i, 1);
    }
  }
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function selfCheck() {
  const now = performance.now();
  if (metrics.lastCheck) {
    metrics.fps = Math.round(1000 / ((now - metrics.lastCheck) / 8));
  }
  metrics.lastCheck = now;
  if (metrics.plantCount < 100 || metrics.fishCount < 15) {
    console.warn('Harness: low density', metrics);
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  scrollOffset = THREE.MathUtils.lerp(scrollOffset, targetScroll, 0.06);
  tankGroup.position.x = -scrollOffset;

  if (causticLight.map) {
    causticLight.map.offset.x = t * 0.02;
    causticLight.map.offset.y = t * 0.015;
  }

  updateFish(t);
  updatePlants(t);
  updateFood(dt);

  if (particles) {
    const arr = particles.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) arr[i + 1] += Math.sin(t * 0.25 + arr[i] * 0.05) * 0.0004;
    particles.geometry.attributes.position.needsUpdate = true;
  }

  renderer.render(scene, camera);
}

init();
