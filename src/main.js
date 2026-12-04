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

const STORAGE_KEY = 'be-xanh-infinite-v1';
const SEGMENTS = 14;
const SEGMENT_WIDTH = 7.5;
const TANK_DEPTH = 4.2;
const TANK_HEIGHT = 3.2;

let scene, camera, renderer, tankGroup, ambient, keyLight;
let scrollOffset = 0;
let targetScroll = 0;
let fishProgress = 0.08;
let day = 1;
let viewMode = false;
let lightMode = 0;
let clock = new THREE.Clock();
let particles;
let smallFish;
let school = [];
let companion = null;
let plants = [];
let foodParticles = [];
let isDragging = false;
let lastPointerX = 0;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (typeof data.fishProgress === 'number') fishProgress = THREE.MathUtils.clamp(data.fishProgress, 0, 1);
    if (typeof data.lightMode === 'number') lightMode = data.lightMode % 3;
  } catch (_) {}
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ fishProgress, lightMode, savedAt: Date.now() }));
  } catch (_) {}
}

function init() {
  loadState();

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a1214);
  scene.fog = new THREE.FogExp2(0x0a1214, 0.028);

  camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 120);
  camera.position.set(0, 0.9, 10.5);

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  ambient = new THREE.AmbientLight(0x88aacc, 0.35);
  scene.add(ambient);

  keyLight = new THREE.DirectionalLight(0xfff1d6, 1.4);
  keyLight.position.set(5, 9, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  scene.add(keyLight);

  const fill = new THREE.DirectionalLight(0x6eb8b2, 0.35);
  fill.position.set(-7, 2, -4);
  scene.add(fill);

  tankGroup = new THREE.Group();
  scene.add(tankGroup);

  createTankStructure();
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

function createTankStructure() {
  const totalW = SEGMENTS * SEGMENT_WIDTH;

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(totalW + 2, TANK_DEPTH + 1),
    new THREE.MeshStandardMaterial({ color: 0x152422, roughness: 0.92 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -TANK_HEIGHT / 2, 0);
  tankGroup.add(floor);

  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(totalW + 2, TANK_HEIGHT + 0.5),
    new THREE.MeshStandardMaterial({ color: 0x0d181a, roughness: 0.7 })
  );
  back.position.set(0, 0, -TANK_DEPTH / 2);
  tankGroup.add(back);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xb8e0f0, transparent: true, opacity: 0.08,
    roughness: 0.04, transmission: 0.92, thickness: 0.4,
    clearcoat: 0.8, clearcoatRoughness: 0.1
  });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(totalW + 2, TANK_HEIGHT + 0.5), glassMat);
  front.position.set(0, 0, TANK_DEPTH / 2 + 0.05);
  tankGroup.add(front);
}

function createEnvironment() {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const startX = -totalW / 2 + SEGMENT_WIDTH / 2;

  for (let i = 0; i < SEGMENTS; i++) {
    const cx = startX + i * SEGMENT_WIDTH;

    for (let s = 0; s < 2; s++) {
      const size = 0.25 + Math.random() * 0.45;
      const stone = new THREE.Mesh(
        new THREE.DodecahedronGeometry(size, 0),
        new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.45, 0.08, 0.22 + Math.random() * 0.1), roughness: 0.88 })
      );
      stone.position.set(
        cx + (Math.random() - 0.5) * (SEGMENT_WIDTH * 0.7),
        -TANK_HEIGHT / 2 + size * 0.55,
        (Math.random() - 0.5) * (TANK_DEPTH * 0.55)
      );
      stone.rotation.set(Math.random(), Math.random(), Math.random());
      tankGroup.add(stone);
    }

    const density = 3 + Math.floor(Math.random() * 3);
    for (let p = 0; p < density; p++) {
      const h = 0.55 + Math.random() * 1.1;
      const plant = new THREE.Mesh(
        new THREE.ConeGeometry(0.08 + Math.random() * 0.1, h, 5),
        new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.32 + Math.random() * 0.08, 0.45, 0.28 + Math.random() * 0.12), roughness: 0.75 })
      );
      plant.position.set(
        cx + (Math.random() - 0.5) * (SEGMENT_WIDTH * 0.75),
        -TANK_HEIGHT / 2 + h * 0.5,
        (Math.random() - 0.5) * (TANK_DEPTH * 0.6)
      );
      plant.userData.phase = Math.random() * Math.PI * 2;
      plants.push(plant);
      tankGroup.add(plant);
    }
  }
}

function makeFishMesh(color, scale = 1) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(0.09 * scale, 0.38 * scale, 7),
    new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.15 })
  );
  body.rotation.z = Math.PI / 2;
  group.add(body);

  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.06 * scale, 0.16 * scale, 4),
    new THREE.MeshStandardMaterial({ color, roughness: 0.5 })
  );
  tail.rotation.z = -Math.PI / 2;
  tail.position.x = -0.2 * scale;
  group.add(tail);

  group.userData.phase = Math.random() * Math.PI * 2;
  group.userData.speed = 0.6 + Math.random() * 0.5;
  return group;
}

function createFish() {
  smallFish = makeFishMesh(0xffc266, 0.95);
  tankGroup.add(smallFish);

  const homeX = (SEGMENTS * SEGMENT_WIDTH) / 2 - SEGMENT_WIDTH * 1.2;
  for (let i = 0; i < 9; i++) {
    const f = makeFishMesh(0xff7a3d, 0.85 + Math.random() * 0.25);
    f.position.set(
      homeX + (Math.random() - 0.5) * 2.8,
      (Math.random() - 0.5) * 1.4,
      (Math.random() - 0.5) * 1.6
    );
    school.push(f);
    tankGroup.add(f);
  }

  companion = makeFishMesh(0x8fd4ff, 0.8);
  companion.visible = false;
  tankGroup.add(companion);
}

function createParticles() {
  const count = 1100;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * totalW;
    pos[i * 3 + 1] = (Math.random() - 0.5) * TANK_HEIGHT * 0.9;
    pos[i * 3 + 2] = (Math.random() - 0.5) * TANK_DEPTH * 0.85;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0x7ec8c3, size: 0.035, transparent: true, opacity: 0.55, depthWrite: false });
  particles = new THREE.Points(geo, mat);
  tankGroup.add(particles);
}

function spawnFood(worldX) {
  for (let i = 0; i < 10; i++) {
    const p = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 6, 6),
      new THREE.MeshStandardMaterial({ color: 0xe8c070 })
    );
    p.position.set(
      worldX + (Math.random() - 0.5) * 0.8,
      TANK_HEIGHT / 2 - 0.3,
      (Math.random() - 0.5) * 1.2
    );
    p.userData.vy = -0.25 - Math.random() * 0.2;
    p.userData.life = 3.5 + Math.random() * 1.5;
    foodParticles.push(p);
    tankGroup.add(p);
  }
}

function applyLightMode() {
  const presets = [
    { key: 0xfff1d6, amb: 0x88aacc, exposure: 1.05, fog: 0x0a1214 },
    { key: 0xffa866, amb: 0x665544, exposure: 0.9, fog: 0x120e0c },
    { key: 0x557799, amb: 0x223344, exposure: 0.72, fog: 0x060a10 },
  ];
  const p = presets[lightMode];
  keyLight.color.setHex(p.key);
  ambient.color.setHex(p.amb);
  renderer.toneMappingExposure = p.exposure;
  scene.background.setHex(p.fog);
  scene.fog.color.setHex(p.fog);
}

function onWheel(e) {
  e.preventDefault();
  targetScroll += e.deltaY * 0.01;
  clampScroll();
}

function onPointerDown(e) {
  if (e.target.closest && e.target.closest('button')) return;
  isDragging = true;
  lastPointerX = e.clientX;
  if (!viewMode) {
    spawnFood(scrollOffset);
    advanceProgress(0.015);
  }
}

function onPointerMove(e) {
  if (!isDragging) return;
  const dx = e.clientX - lastPointerX;
  lastPointerX = e.clientX;
  targetScroll -= dx * 0.02;
  clampScroll();
}

function onPointerUp() {
  isDragging = false;
}

function clampScroll() {
  const max = (SEGMENTS * SEGMENT_WIDTH) / 2 - 4;
  targetScroll = THREE.MathUtils.clamp(targetScroll, -max, max);
}

function setupUI() {
  document.getElementById('btn-feed').onclick = () => {
    spawnFood(scrollOffset);
    advanceProgress(0.035);
  };
  document.getElementById('btn-care').onclick = () => advanceProgress(0.055);
  document.getElementById('btn-light').onclick = () => {
    lightMode = (lightMode + 1) % 3;
    applyLightMode();
    saveState();
  };
  document.getElementById('btn-view').onclick = () => {
    viewMode = !viewMode;
    uiEls.forEach((el) => el.classList.toggle('hidden', viewMode));
    document.getElementById('btn-view').classList.toggle('active', viewMode);
  };
}

function advanceProgress(amount) {
  const before = fishProgress;
  fishProgress = Math.min(1, fishProgress + amount);
  if (fishProgress !== before) {
    updateStory();
    saveState();
  }
}

function updateStory() {
  const pct = Math.round(fishProgress * 100);
  progressEl.style.width = pct + '%';
  progressText.textContent = pct + '%';
  day = 1 + Math.floor(fishProgress * 14);
  dayEl.textContent = `Ngày ${String(day).padStart(2, '0')}`;
  companion.visible = fishProgress >= 0.28;

  if (fishProgress < 0.22) storyEl.textContent = 'Cá nhỏ vẫn còn xa. Chăm các đoạn gần nó để nó dám tiến.';
  else if (fishProgress < 0.45) storyEl.textContent = 'Nó bắt đầu di chuyển. Một bạn đồng hành nhỏ xuất hiện bên cạnh.';
  else if (fishProgress < 0.72) storyEl.textContent = 'Đường về đã rõ hơn. Ánh sáng phía trước đang ấm dần.';
  else if (fishProgress < 0.95) storyEl.textContent = 'Gần đến nơi. Đàn cá đang chờ ở phía cuối bể.';
  else storyEl.textContent = 'Đoàn tụ. Các hạt lặng lại, bể trở nên yên và đầy.';
}

function updateFish(t) {
  const totalW = SEGMENTS * SEGMENT_WIDTH;
  const startX = -totalW / 2 + SEGMENT_WIDTH * 0.8;
  const endX = totalW / 2 - SEGMENT_WIDTH * 1.3;
  const x = THREE.MathUtils.lerp(startX, endX, fishProgress);

  smallFish.position.set(x, Math.sin(t * 1.3) * 0.35, Math.sin(t * 0.9) * 0.45);
  smallFish.rotation.y = Math.sin(t * 0.7) * 0.15;

  if (companion.visible) {
    companion.position.set(x - 0.55 + Math.sin(t * 1.1) * 0.15, Math.sin(t * 1.5 + 1) * 0.28, smallFish.position.z + 0.35);
  }

  school.forEach((f) => {
    const ph = f.userData.phase + t * f.userData.speed;
    f.position.y += Math.sin(ph) * 0.003;
  });
}

function updatePlants(t) {
  plants.forEach((p) => {
    p.rotation.z = Math.sin(t * 0.7 + p.userData.phase) * 0.06;
  });
}

function updateFood(dt) {
  for (let i = foodParticles.length - 1; i >= 0; i--) {
    const p = foodParticles[i];
    p.userData.life -= dt;
    p.position.y += p.userData.vy * dt;
    p.userData.vy -= 0.15 * dt;
    if (p.position.y < -TANK_HEIGHT / 2 + 0.15 || p.userData.life <= 0) {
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

  scrollOffset = THREE.MathUtils.lerp(scrollOffset, targetScroll, 0.09);
  tankGroup.position.x = -scrollOffset;

  updateFish(t);
  updatePlants(t);
  updateFood(dt);

  if (particles) {
    const positions = particles.geometry.attributes.position.array;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i + 1] += Math.sin(t * 0.4 + positions[i] * 0.1) * 0.0008;
    }
    particles.geometry.attributes.position.needsUpdate = true;
  }

  renderer.render(scene, camera);
}

init();
