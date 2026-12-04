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

const STORAGE_KEY = 'be-xanh-infinite-v5';
const SEGMENTS = 8;
const SEGMENT_WIDTH = 12;
const TANK_DEPTH = 5.5;
const TANK_HEIGHT = 3.8;

let scene, camera, renderer, tankGroup, ambient, keyLight, overhead;
let scrollOffset = 0, targetScroll = 0;
let fishProgress = 0.08;
let day = 1, viewMode = false, lightMode = 0;
let clock = new THREE.Clock();
let particles, smallFish, school = [], companion = null;
let foodParticles = [];
let plantLayers = [];
let isDragging = false, lastPointerX = 0;
let mediaRecorder = null, recordedChunks = [], isRecording = false, recordStart = 0;
const recordEvents = [];
let metrics = { fps: 0, plantCount: 0, fishCount: 0 };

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
  scene.background = new THREE.Color(0x0a2028);
  scene.fog = new THREE.FogExp2(0x0a2028, 0.006);

  camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.position.set(0, 0.2, 9.2);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.9;
  container.appendChild(renderer.domElement);

  ambient = new THREE.AmbientLight(0xc0e8f0, 0.4);
  scene.add(ambient);

  keyLight = new THREE.DirectionalLight(0xfff5e0, 2.2);
  keyLight.position.set(0, 10, 4);
  scene.add(keyLight);

  overhead = new THREE.RectAreaLight(0xffffff, 8, 18, 1.2);
  overhead.position.set(0, 3.2, 0);
  overhead.lookAt(0, 0, 0);
  scene.add(overhead);

  tankGroup = new THREE.Group();
  scene.add(tankGroup);

  createTank();
  createDenseAquascape();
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
    new THREE.PlaneGeometry(totalW + 4, TANK_DEPTH + 2),
    new THREE.MeshStandardMaterial({ color: 0x1a2e28, roughness: 0.85 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -TANK_HEIGHT / 2;
  tankGroup.add(floor);

  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(totalW + 4, TANK_HEIGHT + 1),
    new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.7 })
  );
  back.position.set(0, 0, -TANK_DEPTH / 2);
  tankGroup.add(back);

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xe8f8ff, transparent: true, opacity: 0.06,
    roughness: 0.01, transmission: 0.94, thickness: 0.3, clearcoat: 1
  });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(totalW + 4, TANK_HEIGHT + 1), glass);
  front.position.set(0, 0, TANK_DEPTH / 2 + 0.08);
  tankGroup.add(front);
}

function makePlantLayer(geo, count, yBase, heightRange, colorFn, scaleRange) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const totalW = SEGMENTS * SEGMENT_WIDTH;

  for (let i = 0; i < count; i++) {
    dummy.position.set(
      (Math.random() - 0.5) * totalW * 0.98,
      yBase + Math.random() * heightRange,
      (Math.random() - 0.5) * TANK_DEPTH * 0.85
    );
    dummy.rotation.y = Math.random() * Math.PI * 2;
    const s = scaleRange[0] + Math.random() * (scaleRange[1] - scaleRange[0]);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, col.copy(colorFn()));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  tankGroup.add(mesh);
  plantLayers.push(mesh);
  return count;
}

function createDenseAquascape() {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  let totalPlants = 0;

  // Carpet layer
  totalPlants += makePlantLayer(
    new THREE.ConeGeometry(0.035, 0.28, 4),
    4800,
    -TANK_HEIGHT / 2 + 0.12,
    0.05,
    () => new THREE.Color().setHSL(0.32 + Math.random() * 0.04, 0.7, 0.42 + Math.random() * 0.18),
    [0.7, 1.3]
  );

  // Mid bush
  totalPlants += makePlantLayer(
    new THREE.ConeGeometry(0.08, 0.9, 5),
    1400,
    -TANK_HEIGHT / 2 + 0.35,
    0.15,
    () => {
      const h = 0.02 + Math.random() * 0.12;
      return new THREE.Color().setHSL(h, 0.65, 0.38 + Math.random() * 0.2);
    },
    [0.6, 1.4]
  );

  // Tall stems
  totalPlants += makePlantLayer(
    new THREE.ConeGeometry(0.045, 1.6, 5),
    600,
    -TANK_HEIGHT / 2 + 0.7,
    0.3,
    () => new THREE.Color().setHSL(0.35 + Math.random() * 0.05, 0.55, 0.3 + Math.random() * 0.15),
    [0.8, 1.5]
  );

  // Red accents
  totalPlants += makePlantLayer(
    new THREE.ConeGeometry(0.07, 0.7, 5),
    400,
    -TANK_HEIGHT / 2 + 0.3,
    0.2,
    () => new THREE.Color().setHSL(0.02 + Math.random() * 0.04, 0.7, 0.4 + Math.random() * 0.15),
    [0.7, 1.2]
  );

  metrics.plantCount = totalPlants;

  // Rocks
  const rockGeo = new THREE.DodecahedronGeometry(0.4, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 80);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < 80; i++) {
    dummy.position.set(
      (Math.random() - 0.5) * totalW * 0.9,
      -TANK_HEIGHT / 2 + 0.25 + Math.random() * 0.3,
      (Math.random() - 0.5) * TANK_DEPTH * 0.6
    );
    dummy.rotation.set(Math.random(), Math.random(), Math.random());
    dummy.scale.setScalar(0.4 + Math.random() * 1.1);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    rocks.setColorAt(i, col.setHSL(0.5, 0.05, 0.2 + Math.random() * 0.15));
  }
  rocks.instanceMatrix.needsUpdate = true;
  rocks.instanceColor.needsUpdate = true;
  rocks.computeBoundingSphere();
  tankGroup.add(rocks);
}

function makeFish(color, scale = 1) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.15 * scale, 12, 8),
    new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.35 })
  );
  body.scale.set(1.85, 0.62, 0.45);
  g.add(body);
  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.08 * scale, 0.22 * scale, 5),
    new THREE.MeshStandardMaterial({ color, roughness: 0.3 })
  );
  tail.rotation.z = -Math.PI / 2;
  tail.position.x = -0.26 * scale;
  g.add(tail);
  g.userData.phase = Math.random() * Math.PI * 2;
  g.userData.speed = 0.4 + Math.random() * 0.7;
  return g;
}

function createFish() {
  smallFish = makeFish(0xffb040, 1.1);
  tankGroup.add(smallFish);

  const homeX = (SEGMENTS * SEGMENT_WIDTH) / 2 - 3;
  for (let i = 0; i < 28; i++) {
    const f = makeFish(0xff5a38, 0.55 + Math.random() * 0.35);
    f.position.set(homeX + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.8);
    school.push(f);
    tankGroup.add(f);
  }
  metrics.fishCount = 1 + school.length;

  companion = makeFish(0x50c8ff, 0.9);
  companion.visible = false;
  tankGroup.add(companion);
}

function createParticles() {
  const count = 5000;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * totalW;
    pos[i * 3 + 1] = (Math.random() - 0.5) * TANK_HEIGHT * 0.7;
    pos[i * 3 + 2] = (Math.random() - 0.5) * TANK_DEPTH * 0.65;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  particles = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xb0f8f0, size: 0.016, transparent: true, opacity: 0.55, depthWrite: false
  }));
  tankGroup.add(particles);
}

function spawnFood(worldX) {
  for (let i = 0; i < 18; i++) {
    const p = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 4, 4),
      new THREE.MeshStandardMaterial({ color: 0xf0d080 })
    );
    p.position.set(worldX + (Math.random() - 0.5), TANK_HEIGHT / 2 - 0.1, (Math.random() - 0.5) * 1.4);
    p.userData.vy = -0.15 - Math.random() * 0.1;
    p.userData.life = 5;
    foodParticles.push(p);
    tankGroup.add(p);
  }
}

function applyLightMode() {
  const presets = [
    { key: 0xfff5e0, amb: 0xc0e8f0, exp: 1.9, fog: 0x0a2028 },
    { key: 0xffa860, amb: 0x885850, exp: 1.2, fog: 0x181410 },
    { key: 0x5090b0, amb: 0x203848, exp: 0.65, fog: 0x081018 },
  ];
  const p = presets[lightMode];
  keyLight.color.setHex(p.key);
  ambient.color.setHex(p.amb);
  renderer.toneMappingExposure = p.exp;
  scene.background.setHex(p.fog);
  scene.fog.color.setHex(p.fog);
}

function onWheel(e) { e.preventDefault(); targetScroll += e.deltaY * 0.008; clampScroll(); }
function onPointerDown(e) {
  if (e.target.closest && e.target.closest('button')) return;
  isDragging = true; lastPointerX = e.clientX;
  if (!viewMode) { spawnFood(scrollOffset); advanceProgress(0.006); }
}
function onPointerMove(e) {
  if (!isDragging) return;
  targetScroll -= (e.clientX - lastPointerX) * 0.01;
  lastPointerX = e.clientX;
  clampScroll();
}
function onPointerUp() { isDragging = false; }
function clampScroll() {
  const max = (SEGMENTS * SEGMENT_WIDTH) / 2 - 4;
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
  const json = { app: 'be-xanh-vo-han', type: 'evidence', fishProgress, lightMode, day, metrics, recordedAt: new Date().toISOString() };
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
  } catch (e) { captureSnapshot(); }
}

function stopRecording() {
  if (!isRecording || !mediaRecorder) return;
  mediaRecorder.stop();
  isRecording = false;
  document.getElementById('btn-record').textContent = 'Record';
  document.getElementById('btn-record').classList.remove('active');
}

function setupUI() {
  document.getElementById('btn-feed').onclick = () => { logEvent('feed'); spawnFood(scrollOffset); advanceProgress(0.018); };
  document.getElementById('btn-care').onclick = () => { logEvent('care'); advanceProgress(0.03); };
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
  companion.visible = fishProgress >= 0.22;

  if (fishProgress < 0.15) storyEl.textContent = 'Cá nhỏ còn xa. Chăm các đoạn gần để nó tiến dần.';
  else if (fishProgress < 0.4) storyEl.textContent = 'Nó bắt đầu bơi. Bạn đồng hành xuất hiện.';
  else if (fishProgress < 0.7) storyEl.textContent = 'Đường về rõ hơn. Ánh sáng phía trước ấm dần.';
  else if (fishProgress < 0.9) storyEl.textContent = 'Gần đến nhà. Đàn cá đang chờ.';
  else storyEl.textContent = 'Đoàn tụ. Bể trở nên yên và đầy.';
}

function updateFish(t) {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const x = THREE.MathUtils.lerp(-totalW / 2 + 2, totalW / 2 - 2.5, fishProgress);
  smallFish.position.set(x, Math.sin(t * 1.0) * 0.45, Math.sin(t * 0.65) * 0.5);
  smallFish.rotation.y = Math.sin(t * 0.45) * 0.28;

  if (companion.visible) {
    companion.position.set(x - 0.65 + Math.sin(t * 0.9) * 0.12, Math.sin(t * 1.2 + 1) * 0.3, smallFish.position.z + 0.4);
  }
  school.forEach(f => {
    f.position.y += Math.sin(t * f.userData.speed + f.userData.phase) * 0.005;
  });
}

function updateFood(dt) {
  for (let i = foodParticles.length - 1; i >= 0; i--) {
    const p = foodParticles[i];
    p.userData.life -= dt;
    p.position.y += p.userData.vy * dt;
    p.userData.vy -= 0.07 * dt;
    if (p.position.y < -TANK_HEIGHT / 2 + 0.05 || p.userData.life <= 0) {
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

  scrollOffset = THREE.MathUtils.lerp(scrollOffset, targetScroll, 0.055);
  tankGroup.position.x = -scrollOffset;

  updateFish(t);
  updateFood(dt);

  if (particles) {
    const arr = particles.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) arr[i + 1] += Math.sin(t * 0.22 + arr[i] * 0.04) * 0.0003;
    particles.geometry.attributes.position.needsUpdate = true;
  }

  renderer.render(scene, camera);
}

init();
