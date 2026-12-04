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

const STORAGE_KEY = 'be-xanh-infinite-v3';
const SEGMENTS = 12;
const SEGMENT_WIDTH = 9;
const TANK_DEPTH = 5;
const TANK_HEIGHT = 3.6;

let scene, camera, renderer, tankGroup, ambient, keyLight, fillLight;
let scrollOffset = 0, targetScroll = 0;
let fishProgress = 0.08;
let day = 1, viewMode = false, lightMode = 0;
let clock = new THREE.Clock();
let particles, smallFish, school = [], companion = null;
let plants = [], foodParticles = [];
let isDragging = false, lastPointerX = 0;
let mediaRecorder = null, recordedChunks = [], isRecording = false, recordStart = 0;
const recordEvents = [];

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

function init() {
  loadState();
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x12303a);
  scene.fog = new THREE.FogExp2(0x12303a, 0.012);

  camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 160);
  camera.position.set(0, 0.4, 9.5);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.65;
  container.appendChild(renderer.domElement);

  ambient = new THREE.AmbientLight(0xa8d4e0, 0.55);
  scene.add(ambient);

  keyLight = new THREE.DirectionalLight(0xfff4d0, 2.4);
  keyLight.position.set(3, 12, 8);
  scene.add(keyLight);

  fillLight = new THREE.DirectionalLight(0x6ed0c8, 0.7);
  fillLight.position.set(-6, 2, -2);
  scene.add(fillLight);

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
}

function createTank() {
  const totalW = SEGMENTS * SEGMENT_WIDTH;

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(totalW + 6, TANK_DEPTH + 2),
    new THREE.MeshStandardMaterial({ color: 0x2a4038, roughness: 0.82 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -TANK_HEIGHT / 2;
  tankGroup.add(floor);

  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(totalW + 6, TANK_HEIGHT + 1),
    new THREE.MeshStandardMaterial({ color: 0x1a3040, roughness: 0.7 })
  );
  back.position.set(0, 0, -TANK_DEPTH / 2);
  tankGroup.add(back);

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xd0f0ff, transparent: true, opacity: 0.12,
    roughness: 0.05, transmission: 0.9, thickness: 0.4, clearcoat: 0.6
  });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(totalW + 6, TANK_HEIGHT + 1), glass);
  front.position.set(0, 0, TANK_DEPTH / 2 + 0.1);
  tankGroup.add(front);
}

function createEnvironment() {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const startX = -totalW / 2 + SEGMENT_WIDTH / 2;

  for (let i = 0; i < SEGMENTS; i++) {
    const cx = startX + i * SEGMENT_WIDTH;

    for (let s = 0; s < 5; s++) {
      const size = 0.18 + Math.random() * 0.55;
      const stone = new THREE.Mesh(
        new THREE.DodecahedronGeometry(size, 1),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.5, 0.05, 0.25 + Math.random() * 0.15),
          roughness: 0.8
        })
      );
      stone.position.set(
        cx + (Math.random() - 0.5) * SEGMENT_WIDTH * 0.85,
        -TANK_HEIGHT / 2 + size * 0.45,
        (Math.random() - 0.5) * TANK_DEPTH * 0.6
      );
      stone.rotation.set(Math.random(), Math.random(), Math.random());
      tankGroup.add(stone);
    }

    const plantCount = 10 + Math.floor(Math.random() * 6);
    for (let p = 0; p < plantCount; p++) {
      const h = 0.8 + Math.random() * 1.8;
      const plant = new THREE.Mesh(
        new THREE.ConeGeometry(0.06 + Math.random() * 0.07, h, 5),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.36 + Math.random() * 0.04, 0.6, 0.38 + Math.random() * 0.2),
          roughness: 0.65
        })
      );
      plant.position.set(
        cx + (Math.random() - 0.5) * SEGMENT_WIDTH * 0.9,
        -TANK_HEIGHT / 2 + h * 0.5,
        (Math.random() - 0.5) * TANK_DEPTH * 0.65
      );
      plant.userData.phase = Math.random() * Math.PI * 2;
      plants.push(plant);
      tankGroup.add(plant);
    }
  }
}

function makeFish(color, scale = 1) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.14 * scale, 10, 8),
    new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25 })
  );
  body.scale.set(1.7, 0.7, 0.5);
  g.add(body);

  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.08 * scale, 0.2 * scale, 4),
    new THREE.MeshStandardMaterial({ color, roughness: 0.4 })
  );
  tail.rotation.z = -Math.PI / 2;
  tail.position.x = -0.25 * scale;
  g.add(tail);

  g.userData.phase = Math.random() * Math.PI * 2;
  g.userData.speed = 0.4 + Math.random() * 0.7;
  return g;
}

function createFish() {
  smallFish = makeFish(0xffc060, 1.1);
  tankGroup.add(smallFish);

  const homeX = (SEGMENTS * SEGMENT_WIDTH) / 2 - SEGMENT_WIDTH * 1.2;
  for (let i = 0; i < 16; i++) {
    const f = makeFish(0xff7040, 0.7 + Math.random() * 0.35);
    f.position.set(homeX + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 2);
    school.push(f);
    tankGroup.add(f);
  }

  companion = makeFish(0x70d0ff, 0.9);
  companion.visible = false;
  tankGroup.add(companion);
}

function createParticles() {
  const count = 3200;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * totalW;
    pos[i * 3 + 1] = (Math.random() - 0.5) * TANK_HEIGHT * 0.8;
    pos[i * 3 + 2] = (Math.random() - 0.5) * TANK_DEPTH * 0.75;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  particles = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xb0f0e8, size: 0.022, transparent: true, opacity: 0.7, depthWrite: false
  }));
  tankGroup.add(particles);
}

function spawnFood(worldX) {
  for (let i = 0; i < 14; i++) {
    const p = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 5, 5),
      new THREE.MeshStandardMaterial({ color: 0xf5d080 })
    );
    p.position.set(worldX + (Math.random() - 0.5) * 1, TANK_HEIGHT / 2 - 0.2, (Math.random() - 0.5) * 1.5);
    p.userData.vy = -0.2 - Math.random() * 0.15;
    p.userData.life = 4.5;
    foodParticles.push(p);
    tankGroup.add(p);
  }
}

function applyLightMode() {
  const presets = [
    { key: 0xfff4d0, amb: 0xa8d4e0, exp: 1.65, fog: 0x12303a },
    { key: 0xffaa66, amb: 0x806050, exp: 1.2, fog: 0x1a140e },
    { key: 0x5a90b0, amb: 0x204050, exp: 0.75, fog: 0x081018 },
  ];
  const p = presets[lightMode];
  keyLight.color.setHex(p.key);
  ambient.color.setHex(p.amb);
  renderer.toneMappingExposure = p.exp;
  scene.background.setHex(p.fog);
  scene.fog.color.setHex(p.fog);
}

function onWheel(e) { e.preventDefault(); targetScroll += e.deltaY * 0.01; clampScroll(); }
function onPointerDown(e) {
  if (e.target.closest && e.target.closest('button')) return;
  isDragging = true; lastPointerX = e.clientX;
  if (!viewMode) { spawnFood(scrollOffset); advanceProgress(0.01); }
}
function onPointerMove(e) {
  if (!isDragging) return;
  targetScroll -= (e.clientX - lastPointerX) * 0.015;
  lastPointerX = e.clientX;
  clampScroll();
}
function onPointerUp() { isDragging = false; }
function clampScroll() {
  const max = (SEGMENTS * SEGMENT_WIDTH) / 2 - 4.5;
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
    recordedAt: new Date().toISOString()
  };
  const j = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
  const ja = document.createElement('a');
  ja.href = URL.createObjectURL(j);
  ja.download = `be-xanh-${ts}.json`;
  ja.click();
  alert('Đã lưu ảnh + JSON (mobile thường không hỗ trợ ghi video canvas).');
}

function startRecording() {
  if (!renderer.domElement.captureStream || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) {
    captureSnapshot();
    return;
  }
  try {
    const stream = renderer.domElement.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : '';
    mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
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
      const json = { app: 'be-xanh-vo-han', durationMs: Math.round(performance.now() - recordStart), fishProgress, lightMode, events: recordEvents, recordedAt: new Date().toISOString() };
      const j = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
      const ja = document.createElement('a');
      ja.href = URL.createObjectURL(j);
      ja.download = `be-xanh-${ts}.json`;
      ja.click();
    };
    mediaRecorder.start(300);
    isRecording = true;
    const btn = document.getElementById('btn-record');
    btn.textContent = 'Stop';
    btn.classList.add('active');
  } catch (e) {
    captureSnapshot();
  }
}

function stopRecording() {
  if (!isRecording || !mediaRecorder) return;
  mediaRecorder.stop();
  isRecording = false;
  const btn = document.getElementById('btn-record');
  btn.textContent = 'Record';
  btn.classList.remove('active');
}

function setupUI() {
  document.getElementById('btn-feed').onclick = () => { logEvent('feed'); spawnFood(scrollOffset); advanceProgress(0.025); };
  document.getElementById('btn-care').onclick = () => { logEvent('care'); advanceProgress(0.04); };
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
  companion.visible = fishProgress >= 0.28;

  if (fishProgress < 0.2) storyEl.textContent = 'Cá nhỏ còn xa. Chăm các đoạn gần để nó tiến dần.';
  else if (fishProgress < 0.45) storyEl.textContent = 'Nó bắt đầu bơi. Bạn đồng hành xuất hiện.';
  else if (fishProgress < 0.75) storyEl.textContent = 'Đường về rõ hơn. Ánh sáng phía trước ấm dần.';
  else if (fishProgress < 0.95) storyEl.textContent = 'Gần đến nhà. Đàn cá đang chờ.';
  else storyEl.textContent = 'Đoàn tụ. Bể trở nên yên và đầy.';
}

function updateFish(t) {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const x = THREE.MathUtils.lerp(-totalW / 2 + 1.5, totalW / 2 - 2, fishProgress);
  smallFish.position.set(x, Math.sin(t * 1.1) * 0.45, Math.sin(t * 0.75) * 0.55);
  smallFish.rotation.y = Math.sin(t * 0.55) * 0.25;

  if (companion.visible) {
    companion.position.set(x - 0.65 + Math.sin(t) * 0.12, Math.sin(t * 1.3 + 1) * 0.32, smallFish.position.z + 0.45);
  }
  school.forEach(f => {
    f.position.y += Math.sin(t * f.userData.speed + f.userData.phase) * 0.005;
  });
}

function updatePlants(t) {
  plants.forEach(p => p.rotation.z = Math.sin(t * 0.6 + p.userData.phase) * 0.09);
}

function updateFood(dt) {
  for (let i = foodParticles.length - 1; i >= 0; i--) {
    const p = foodParticles[i];
    p.userData.life -= dt;
    p.position.y += p.userData.vy * dt;
    p.userData.vy -= 0.1 * dt;
    if (p.position.y < -TANK_HEIGHT / 2 + 0.1 || p.userData.life <= 0) {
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

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  scrollOffset = THREE.MathUtils.lerp(scrollOffset, targetScroll, 0.07);
  tankGroup.position.x = -scrollOffset;

  updateFish(t);
  updatePlants(t);
  updateFood(dt);

  if (particles) {
    const arr = particles.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) arr[i + 1] += Math.sin(t * 0.3 + arr[i] * 0.06) * 0.0005;
    particles.geometry.attributes.position.needsUpdate = true;
  }

  renderer.render(scene, camera);
}

init();
