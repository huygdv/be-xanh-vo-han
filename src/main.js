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

const STORAGE_KEY = 'be-xanh-infinite-v2';
const SEGMENTS = 14;
const SEGMENT_WIDTH = 8;
const TANK_DEPTH = 4.5;
const TANK_HEIGHT = 3.4;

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
  scene.background = new THREE.Color(0x0a1a1e);
  scene.fog = new THREE.FogExp2(0x0a1a1e, 0.018);

  camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 140);
  camera.position.set(0, 0.7, 11.2);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.45;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  ambient = new THREE.AmbientLight(0x8ab0c0, 0.28);
  scene.add(ambient);

  keyLight = new THREE.DirectionalLight(0xfff8e8, 2.1);
  keyLight.position.set(4, 10, 6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 40;
  keyLight.shadow.camera.left = -12;
  keyLight.shadow.camera.right = 12;
  keyLight.shadow.camera.top = 8;
  keyLight.shadow.camera.bottom = -8;
  scene.add(keyLight);

  fillLight = new THREE.DirectionalLight(0x6ec8c0, 0.45);
  fillLight.position.set(-8, 3, -3);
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
    new THREE.PlaneGeometry(totalW + 4, TANK_DEPTH + 1.2),
    new THREE.MeshStandardMaterial({ color: 0x1a2a28, roughness: 0.88, metalness: 0.02 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -TANK_HEIGHT / 2;
  floor.receiveShadow = true;
  tankGroup.add(floor);

  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(totalW + 4, TANK_HEIGHT + 0.6),
    new THREE.MeshStandardMaterial({ color: 0x0c1618, roughness: 0.75 })
  );
  back.position.set(0, 0, -TANK_DEPTH / 2);
  tankGroup.add(back);

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xc8e8f4, transparent: true, opacity: 0.09,
    roughness: 0.02, transmission: 0.95, thickness: 0.55,
    clearcoat: 1, clearcoatRoughness: 0.05, ior: 1.33
  });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(totalW + 4, TANK_HEIGHT + 0.6), glass);
  front.position.set(0, 0, TANK_DEPTH / 2 + 0.08);
  tankGroup.add(front);
}

function createEnvironment() {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const startX = -totalW / 2 + SEGMENT_WIDTH / 2;

  for (let i = 0; i < SEGMENTS; i++) {
    const cx = startX + i * SEGMENT_WIDTH;

    for (let s = 0; s < 3; s++) {
      const size = 0.22 + Math.random() * 0.5;
      const stone = new THREE.Mesh(
        new THREE.DodecahedronGeometry(size, 1),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.48, 0.06, 0.18 + Math.random() * 0.12),
          roughness: 0.85
        })
      );
      stone.position.set(
        cx + (Math.random() - 0.5) * SEGMENT_WIDTH * 0.75,
        -TANK_HEIGHT / 2 + size * 0.5,
        (Math.random() - 0.5) * TANK_DEPTH * 0.5
      );
      stone.rotation.set(Math.random(), Math.random(), Math.random());
      stone.castShadow = true;
      stone.receiveShadow = true;
      tankGroup.add(stone);
    }

    const plantCount = 6 + Math.floor(Math.random() * 4);
    for (let p = 0; p < plantCount; p++) {
      const h = 0.7 + Math.random() * 1.4;
      const plant = new THREE.Mesh(
        new THREE.ConeGeometry(0.07 + Math.random() * 0.08, h, 6),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.35 + Math.random() * 0.05, 0.55, 0.35 + Math.random() * 0.18),
          roughness: 0.7
        })
      );
      plant.position.set(
        cx + (Math.random() - 0.5) * SEGMENT_WIDTH * 0.8,
        -TANK_HEIGHT / 2 + h * 0.5,
        (Math.random() - 0.5) * TANK_DEPTH * 0.55
      );
      plant.userData.phase = Math.random() * Math.PI * 2;
      plant.castShadow = true;
      plants.push(plant);
      tankGroup.add(plant);
    }
  }
}

function makeFish(color, scale = 1) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.12 * scale, 12, 8),
    new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2 })
  );
  body.scale.set(1.8, 0.75, 0.55);
  g.add(body);

  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.07 * scale, 0.18 * scale, 4),
    new THREE.MeshStandardMaterial({ color, roughness: 0.45 })
  );
  tail.rotation.z = -Math.PI / 2;
  tail.position.x = -0.22 * scale;
  g.add(tail);

  g.userData.phase = Math.random() * Math.PI * 2;
  g.userData.speed = 0.5 + Math.random() * 0.6;
  return g;
}

function createFish() {
  smallFish = makeFish(0xffb84d, 1.05);
  tankGroup.add(smallFish);

  const homeX = (SEGMENTS * SEGMENT_WIDTH) / 2 - SEGMENT_WIDTH * 1.4;
  for (let i = 0; i < 11; i++) {
    const f = makeFish(0xff6b3d, 0.75 + Math.random() * 0.3);
    f.position.set(homeX + (Math.random() - 0.5) * 3.2, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.8);
    school.push(f);
    tankGroup.add(f);
  }

  companion = makeFish(0x7ad4ff, 0.85);
  companion.visible = false;
  tankGroup.add(companion);
}

function createParticles() {
  const count = 2400;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * totalW;
    pos[i * 3 + 1] = (Math.random() - 0.5) * TANK_HEIGHT * 0.85;
    pos[i * 3 + 2] = (Math.random() - 0.5) * TANK_DEPTH * 0.8;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  particles = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0x9ee0d8, size: 0.028, transparent: true, opacity: 0.6, depthWrite: false
  }));
  tankGroup.add(particles);
}

function spawnFood(worldX) {
  for (let i = 0; i < 12; i++) {
    const p = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 6, 6),
      new THREE.MeshStandardMaterial({ color: 0xf0c878 })
    );
    p.position.set(worldX + (Math.random() - 0.5) * 0.9, TANK_HEIGHT / 2 - 0.25, (Math.random() - 0.5) * 1.4);
    p.userData.vy = -0.22 - Math.random() * 0.18;
    p.userData.life = 4;
    foodParticles.push(p);
    tankGroup.add(p);
  }
}

function applyLightMode() {
  const presets = [
    { key: 0xfff6e0, amb: 0x8ab0c0, exp: 1.25, fog: 0x071014 },
    { key: 0xff9a55, amb: 0x6a5040, exp: 1.0, fog: 0x120e0a },
    { key: 0x4a7a9a, amb: 0x1a3040, exp: 0.68, fog: 0x05080c },
  ];
  const p = presets[lightMode];
  keyLight.color.setHex(p.key);
  ambient.color.setHex(p.amb);
  renderer.toneMappingExposure = p.exp;
  scene.background.setHex(p.fog);
  scene.fog.color.setHex(p.fog);
}

function onWheel(e) { e.preventDefault(); targetScroll += e.deltaY * 0.012; clampScroll(); }
function onPointerDown(e) {
  if (e.target.closest && e.target.closest('button')) return;
  isDragging = true; lastPointerX = e.clientX;
  if (!viewMode) { spawnFood(scrollOffset); advanceProgress(0.012); }
}
function onPointerMove(e) {
  if (!isDragging) return;
  targetScroll -= (e.clientX - lastPointerX) * 0.018;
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

function startRecording() {
  if (isRecording) return;
  const canvas = renderer.domElement;
  if (!canvas.captureStream) {
    alert('Trình duyệt không hỗ trợ ghi video canvas. Sẽ chỉ lưu JSON + ảnh.');
    captureSnapshot();
    return;
  }
  const stream = canvas.captureStream(30);
  const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  let mime = types.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  try {
    mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  } catch (e) {
    console.warn(e);
    captureSnapshot();
    return;
  }
  recordedChunks = [];
  recordEvents.length = 0;
  recordStart = performance.now();
  mediaRecorder.ondataavailable = (e) => { if (e.data?.size) recordedChunks.push(e.data); };
  mediaRecorder.onstop = downloadRecording;
  mediaRecorder.start(250);
  isRecording = true;
  const btn = document.getElementById('btn-record');
  btn.textContent = 'Stop';
  btn.classList.add('active');
}

function captureSnapshot() {
  const ts = Date.now();
  renderer.domElement.toBlob(blob => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `be-xanh-snap-${ts}.png`;
    a.click();
  }, 'image/png');
  const json = {
    app: 'be-xanh-vo-han',
    type: 'snapshot',
    fishProgress,
    lightMode,
    recordedAt: new Date().toISOString()
  };
  const j = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
  const ja = document.createElement('a');
  ja.href = URL.createObjectURL(j);
  ja.download = `be-xanh-snap-${ts}.json`;
  ja.click();
}

function stopRecording() {
  if (!isRecording || !mediaRecorder) return;
  mediaRecorder.stop();
  isRecording = false;
  const btn = document.getElementById('btn-record');
  btn.textContent = 'Record';
  btn.classList.remove('active');
}

function downloadRecording() {
  const ts = Date.now();
  const vBlob = new Blob(recordedChunks, { type: 'video/webm' });
  const va = document.createElement('a');
  va.href = URL.createObjectURL(vBlob);
  va.download = `be-xanh-${ts}.webm`;
  va.click();

  const json = {
    app: 'be-xanh-vo-han',
    version: 'v2',
    durationMs: Math.round(performance.now() - recordStart),
    finalFishProgress: fishProgress,
    lightMode,
    events: recordEvents,
    recordedAt: new Date().toISOString()
  };
  const jBlob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
  const ja = document.createElement('a');
  ja.href = URL.createObjectURL(jBlob);
  ja.download = `be-xanh-${ts}.json`;
  ja.click();
}

function setupUI() {
  document.getElementById('btn-feed').onclick = () => { logEvent('feed'); spawnFood(scrollOffset); advanceProgress(0.03); };
  document.getElementById('btn-care').onclick = () => { logEvent('care'); advanceProgress(0.05); };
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
  companion.visible = fishProgress >= 0.3;

  if (fishProgress < 0.2) storyEl.textContent = 'Cá nhỏ còn xa. Chăm các đoạn gần để nó tiến dần.';
  else if (fishProgress < 0.45) storyEl.textContent = 'Nó bắt đầu bơi. Bạn đồng hành xuất hiện.';
  else if (fishProgress < 0.75) storyEl.textContent = 'Đường về rõ hơn. Ánh sáng phía trước ấm dần.';
  else if (fishProgress < 0.95) storyEl.textContent = 'Gần đến nhà. Đàn cá đang chờ.';
  else storyEl.textContent = 'Đoàn tụ. Bể trở nên yên và đầy.';
}

function updateFish(t) {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const x = THREE.MathUtils.lerp(-totalW / 2 + 1.2, totalW / 2 - 1.8, fishProgress);
  smallFish.position.set(x, Math.sin(t * 1.2) * 0.4, Math.sin(t * 0.8) * 0.5);
  smallFish.rotation.y = Math.sin(t * 0.6) * 0.2;

  if (companion.visible) {
    companion.position.set(x - 0.6 + Math.sin(t * 1.1) * 0.15, Math.sin(t * 1.4 + 1) * 0.3, smallFish.position.z + 0.4);
  }
  school.forEach(f => {
    f.position.y += Math.sin(t * f.userData.speed + f.userData.phase) * 0.004;
  });
}

function updatePlants(t) {
  plants.forEach(p => p.rotation.z = Math.sin(t * 0.65 + p.userData.phase) * 0.08);
}

function updateFood(dt) {
  for (let i = foodParticles.length - 1; i >= 0; i--) {
    const p = foodParticles[i];
    p.userData.life -= dt;
    p.position.y += p.userData.vy * dt;
    p.userData.vy -= 0.12 * dt;
    if (p.position.y < -TANK_HEIGHT / 2 + 0.12 || p.userData.life <= 0) {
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

  scrollOffset = THREE.MathUtils.lerp(scrollOffset, targetScroll, 0.08);
  tankGroup.position.x = -scrollOffset;

  updateFish(t);
  updatePlants(t);
  updateFood(dt);

  if (particles) {
    const arr = particles.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) arr[i + 1] += Math.sin(t * 0.35 + arr[i] * 0.08) * 0.0006;
    particles.geometry.attributes.position.needsUpdate = true;
  }

  renderer.render(scene, camera);
}

init();
