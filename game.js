// game.js —— 分子工坊
// 玩法：用原子积木把目标分子拼出来。原子位置来自真实结构数据，
//       玩家拖原子到对应位置即可吸附成键；全部就位即过关。
// 3D 保证：内置分子的 3D 坐标由 tools/build_data.js 预先算好
//       （PubChem 3D 优先，没有则用 OpenChemLib 生成）。
//       在线搜索到的分子若 PubChem 无 3D，会在浏览器里力场松弛成立体，
//       因此游戏里任何情况下都不会出现平面结构。
// 操作：拖拽/点选放置；Q/E 缩放，WASD 平移，滚轮缩放；
//       手机双指捏合缩放，左下摇杆平移，右下上下键缩放。

(function () {
  'use strict';

  // ============================================================
  // 1. 元素数据（CPK 配色 + 范德华半径 + 共价半径）
  // ============================================================
  const ELEMENTS = {
    H:  { color: 0xf1f5f9, vdw: 1.20, cov: 0.31, name: '氢', valence: 1 },
    C:  { color: 0x6b7280, vdw: 1.70, cov: 0.76, name: '碳', valence: 4 },
    N:  { color: 0x4f7cff, vdw: 1.55, cov: 0.71, name: '氮', valence: 3 },
    O:  { color: 0xff4444, vdw: 1.52, cov: 0.66, name: '氧', valence: 2 },
    S:  { color: 0xffd23f, vdw: 1.80, cov: 1.05, name: '硫', valence: 2 },
    P:  { color: 0xff8c1a, vdw: 1.80, cov: 1.07, name: '磷', valence: 3 },
    F:  { color: 0x9be15d, vdw: 1.47, cov: 0.57, name: '氟', valence: 1 },
    Cl: { color: 0x3ddc84, vdw: 1.75, cov: 1.02, name: '氯', valence: 1 },
    Br: { color: 0xc0392b, vdw: 1.85, cov: 1.20, name: '溴', valence: 1 },
    I:  { color: 0x9b59b6, vdw: 1.98, cov: 1.39, name: '碘', valence: 1 },
    Na: { color: 0xab5cf2, vdw: 2.27, cov: 1.66, name: '钠', valence: 1 },
    K:  { color: 0x8f40d4, vdw: 2.75, cov: 2.03, name: '钾', valence: 1 },
    Ca: { color: 0x3dff00, vdw: 2.31, cov: 1.76, name: '钙', valence: 2 },
    Mg: { color: 0x8aff00, vdw: 1.73, cov: 1.41, name: '镁', valence: 2 },
    Zn: { color: 0x7d80b0, vdw: 1.39, cov: 1.22, name: '锌', valence: 2 },
    Fe: { color: 0xe06633, vdw: 2.04, cov: 1.32, name: '铁', valence: 2 },
    Cu: { color: 0xc88033, vdw: 1.40, cov: 1.32, name: '铜', valence: 2 },
    Si: { color: 0xf0c8a0, vdw: 2.10, cov: 1.11, name: '硅', valence: 4 },
    B:  { color: 0xffb5b5, vdw: 1.92, cov: 0.84, name: '硼', valence: 3 },
    Se: { color: 0xffa100, vdw: 1.90, cov: 1.20, name: '硒', valence: 2 }
  };
  const FALLBACK = { color: 0x9ca3af, vdw: 1.80, cov: 1.20, name: '未知', valence: 0 };
  const el = (s) => ELEMENTS[s] || FALLBACK;

  // 原子显示半径：范德华半径压缩到「球棍模型」的比例，留出可见的键
  const R_SCALE = 0.21;
  const atomRadius = (s) => el(s).vdw * R_SCALE;
  const bondLength = (a, b) => el(a).cov + el(b).cov;

  // ============================================================
  // 2. 全局状态
  // ============================================================
  const state = {
    molecules: [],       // 可玩分子列表
    index: 0,            // 当前分子下标
    mode: 'build',       // build | explore
    mol: null,           // 当前分子数据
    slots: [],           // 拼装槽位
    filledCount: 0,
    activeEl: null,      // 点选模式下选中的元素
    drag: null,          // 拖拽中的原子
    root: null,          // 分子所在的组
    slotGroup: null,
    bondGroup: null,
    atomGroup: null,
    finished: false
  };

  // ============================================================
  // 3. Three.js 初始化
  // ============================================================
  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 3000);

  scene.add(new THREE.HemisphereLight(0x88aaff, 0x0a0a18, 1.0));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
  keyLight.position.set(6, 10, 8);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x66aaff, 0.55);
  rimLight.position.set(-8, -5, -7);
  scene.add(rimLight);

  // 共享几何体，避免重复创建
  const SPHERE_GEO = new THREE.SphereGeometry(1, 24, 16);
  const SPHERE_GEO_LOW = new THREE.SphereGeometry(1, 12, 8);
  const CYL_GEO = new THREE.CylinderGeometry(1, 1, 1, 12, 1, false);

  const matCache = new Map();
  function atomMaterial(color, opts) {
    const key = color + '|' + JSON.stringify(opts || {});
    if (!matCache.has(key)) {
      matCache.set(key, new THREE.MeshStandardMaterial(Object.assign({
        color, roughness: 0.34, metalness: 0.12
      }, opts || {})));
    }
    return matCache.get(key);
  }

  // 相机轨道参数
  const orbit = { theta: 0.75, phi: 1.15, dist: 14, target: new THREE.Vector3() };

  function applyCamera() {
    const { theta, phi, dist, target } = orbit;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    camera.position.set(
      target.x + dist * sp * Math.cos(theta),
      target.y + dist * cp,
      target.z + dist * sp * Math.sin(theta)
    );
    camera.lookAt(target);
  }

  // 平滑拉远/推近（过关时让分子不被卡片挡住）
  let distTween = null;
  function tweenDist(target, ms) {
    if (distTween) cancelAnimationFrame(distTween);
    const from = orbit.dist, t0 = performance.now();
    (function step() {
      const t = Math.min(1, (performance.now() - t0) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      orbit.dist = from + (target - from) * e;
      applyCamera();
      if (t < 1) distTween = requestAnimationFrame(step);
      else distTween = null;
    })();
  }

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  let lastFrame = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const t = typeof now === 'number' ? now : performance.now();
    const dt = Math.min(0.06, Math.max(0, (t - lastFrame) / 1000));
    lastFrame = t;
    applyControls(dt);
    if (state.root && !state.drag && state.mode === 'build' && state.finished) {
      state.root.rotation.y += 0.006;   // 完成后缓缓自转
    }
    renderer.render(scene, camera);
  }

  // ============================================================
  // 3.5 设置（视角灵敏度，存 localStorage）
  // ============================================================
  const SETTINGS_KEY = 'chem-mol-settings';
  const DEFAULT_SETTINGS = { rot: 1, zoom: 1, pan: 1 };
  const settings = Object.assign({}, DEFAULT_SETTINGS);

  // 这里不用 clamp：它定义在后面，此时还在暂时性死区
  const clampSetting = (v) => Math.max(0.2, Math.min(3, v));

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw) || {};
      Object.keys(DEFAULT_SETTINGS).forEach((k) => {
        const v = Number(obj[k]);
        if (Number.isFinite(v)) settings[k] = clampSetting(v);
      });
    } catch (err) { /* file:// 或隐私模式下 localStorage 可能不可用，用默认值即可 */ }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (err) { }
  }

  // ============================================================
  // 3.6 进度（玩到哪个分子、拼完了哪些），存 localStorage
  // ============================================================
  const PROGRESS_KEY = 'chem-mol-progress';
  const progress = { current: null, done: {} };

  function loadProgress() {
    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw) || {};
      if (obj.current != null) progress.current = obj.current;
      if (obj.done && typeof obj.done === 'object') {
        Object.keys(obj.done).forEach((k) => { if (obj.done[k]) progress.done[k] = 1; });
      }
    } catch (err) { /* 存不了就当没有进度，不影响游玩 */ }
  }

  function saveProgress() {
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch (err) { }
  }

  // 抽屉的关闭函数：桌面端没有抽屉，这里是个空操作
  let closeDrawer = () => { };

  // ============================================================
  // 4. 相机交互（旋转 / 缩放 / 平移 / 双指捏合 / 键盘 / 摇杆）
  // ============================================================
  const pointers = new Map();
  let orbitState = null;
  let pinchStart = 0;

  // 键盘按住的键（WASD 平移、Q/E 缩放）
  const keys = new Set();
  const CONTROL_KEYS = 'wasdqe';
  // 手机摇杆输出（-1~1）与缩放按钮的按住方向
  const joy = { x: 0, y: 0 };
  let zoomHold = 0;

  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const k = e.key.toLowerCase();
    if (CONTROL_KEYS.includes(k)) {
      keys.add(k);
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => { keys.clear(); zoomHold = 0; });

  // 沿相机自身的右/上方向平移视点
  function panBy(dx, dy) {
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    orbit.target.addScaledVector(right, dx).addScaledVector(up, dy);
    applyCamera();
  }

  // 每帧根据按键 / 摇杆状态更新相机
  function applyControls(dt) {
    let zoom = zoomHold;
    if (keys.has('q')) zoom += 1;
    if (keys.has('e')) zoom -= 1;
    if (zoom) {
      orbit.dist = clamp(orbit.dist * Math.exp(-zoom * 1.7 * dt * settings.zoom), 3, 900);
      applyCamera();
    }

    let px = joy.x, py = joy.y;
    if (keys.has('a')) px -= 1;
    if (keys.has('d')) px += 1;
    if (keys.has('w')) py += 1;
    if (keys.has('s')) py -= 1;
    if (px || py) {
      const len = Math.hypot(px, py);
      if (len > 1) { px /= len; py /= len; }
      const speed = orbit.dist * 1.1 * dt * settings.pan;
      panBy(px * speed, py * speed);
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    // 点选模式下，点空位直接放置原子
    if (state.activeEl && state.mode === 'build' && tryPlaceByTap(e)) {
      e.preventDefault();
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      orbitState = { x: e.clientX, y: e.clientY, theta: orbit.theta, phi: orbit.phi };
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinchStart = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      orbitState = null;
    }
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件可能没有可捕获指针 */ }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStart > 0) {
        orbit.dist = clamp(orbit.dist * Math.pow(pinchStart / d, settings.zoom), 3, 900);
        pinchStart = d;
        applyCamera();
      }
      return;
    }
    if (!orbitState) return;
    const dx = e.clientX - orbitState.x;
    const dy = e.clientY - orbitState.y;
    orbit.theta = orbitState.theta - dx * 0.007 * settings.rot;
    orbit.phi = clamp(orbitState.phi - dy * 0.007 * settings.rot, 0.12, Math.PI - 0.12);
    applyCamera();
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = 0;
    if (pointers.size === 0) orbitState = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    orbit.dist = clamp(orbit.dist * Math.exp(e.deltaY * 0.0012 * settings.zoom), 3, 900);
    applyCamera();
  }, { passive: false });

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ============================================================
  // 5. 分子渲染
  // ============================================================
  function clearRoot() {
    if (state.root) {
      scene.remove(state.root);
      state.root.traverse((o) => {
        if (o.isMesh && o.geometry && o.geometry !== SPHERE_GEO &&
            o.geometry !== SPHERE_GEO_LOW && o.geometry !== CYL_GEO) {
          o.geometry.dispose();
        }
      });
    }
    state.root = null;
    state.slotGroup = null;
    state.bondGroup = null;
    state.atomGroup = null;
  }

  // 原子数很多的分子自动降面数，保证帧率
  let lowPoly = false;

  function makeSphere(sym, radiusScale, opacity) {
    const m = new THREE.Mesh(
      lowPoly ? SPHERE_GEO_LOW : SPHERE_GEO,
      atomMaterial(el(sym).color, opacity != null
        ? { transparent: true, opacity, depthWrite: false }
        : {})
    );
    m.scale.setScalar(atomRadius(sym) * (radiusScale || 1));
    return m;
  }

  // 半根键（从原子中心到中点），双色拼接更像真实结构图
  function makeHalfBond(from, to, radius, color) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 1e-6) return null;
    const mesh = new THREE.Mesh(CYL_GEO, atomMaterial(color, { roughness: 0.5, metalness: 0.05 }));
    mesh.scale.set(radius, len, radius);
    mesh.position.copy(from).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return mesh;
  }

  function darken(hex, f) {
    const c = new THREE.Color(hex);
    c.multiplyScalar(f);
    return c.getHex();
  }

  // 一根键（含单/双/三/芳香）
  function makeBond(pA, pB, symA, symB, order, group) {
    const dir = new THREE.Vector3().subVectors(pB, pA).normalize();
    // 计算偏移方向：垂直于键，尽量朝屏幕外
    let perp = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
    if (perp.lengthSq() < 1e-4) perp.crossVectors(dir, new THREE.Vector3(1, 0, 0));
    perp.normalize();

    const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
    const n = order >= 3 ? 3 : (order === 2 || order === 4 ? 2 : 1);
    const off = n === 1 ? 0 : 0.105;
    const radius = 0.072;

    for (let k = 0; k < n; k++) {
      const shift = n === 1 ? 0 : (k - (n - 1) / 2) * off * 2;
      const a = pA.clone().addScaledVector(perp, shift);
      const b = pB.clone().addScaledVector(perp, shift);
      const m = mid.clone().addScaledVector(perp, shift);
      const h1 = makeHalfBond(a, m, radius, darken(el(symA).color, 0.62));
      const h2 = makeHalfBond(m, b, radius, darken(el(symB).color, 0.62));
      if (h1) group.add(h1);
      if (h2) group.add(h2);
    }
  }

  function fitCamera(mol) {
    if (distTween) { cancelAnimationFrame(distTween); distTween = null; }
    // 以质心为中心，按包围球自动拉远
    const c = new THREE.Vector3();
    mol.atoms.forEach((a) => c.add(new THREE.Vector3(a.x, a.y, a.z)));
    c.multiplyScalar(1 / Math.max(1, mol.atoms.length));
    let r = 0;
    mol.atoms.forEach((a) => {
      r = Math.max(r, new THREE.Vector3(a.x, a.y, a.z).distanceTo(c));
    });
    orbit.target.copy(c);
    // 按包围球算相机距离，留 1.35 倍余量。
    // 关键：竖屏时水平视角比垂直窄得多，只按 fov 算会把宽分子左右切掉，
    // 所以取水平/垂直两个视角里较小的那个（球是旋转不变的，不用管朝向）。
    const vFov = (camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.2, camera.aspect || 1));
    const fovMin = Math.min(vFov, hFov);
    orbit.dist = clamp(((r + 0.8) / Math.sin(fovMin / 2)) * 1.35, 3, 900);
    orbit.theta = 0.75;
    orbit.phi = 1.15;
    applyCamera();
  }

  // ============================================================
  // 6. 加载分子
  // ============================================================
  function loadMolecule(index) {
    state.index = index;
    const mol = state.molecules[index];
    state.mol = mol;
    state.finished = false;
    state.filledCount = 0;
    state.activeEl = null;
    state.drag = null;
    hideWin();

    // 原子数多的分子默认进查看模式，避免硬拼 500 个原子
    const autoMode = mol.atoms.length > 40 ? 'explore' : 'build';
    state.mode = autoMode;
    lowPoly = mol.atoms.length > 120;

    clearRoot();
    state.root = new THREE.Group();
    scene.add(state.root);
    state.slotGroup = new THREE.Group();
    state.bondGroup = new THREE.Group();
    state.atomGroup = new THREE.Group();
    state.root.add(state.slotGroup, state.bondGroup, state.atomGroup);

    fitCamera(mol);
    buildScene();
    refreshHeader();
    refreshLevelList();
    refreshPalette();
    refreshButtons();
    refreshLegend();

    // 记住当前分子，下次打开直接接着玩
    // 带开发 hash 时不写，免得自动化测试覆盖真实进度
    if (mol.cid != null && !location.hash) {
      progress.current = mol.cid;
      saveProgress();
    }
  }

  function buildScene() {
    const mol = state.mol;
    state.slots = mol.atoms.map((a, i) => ({
      i,
      el: a.el,
      pos: new THREE.Vector3(a.x, a.y, a.z),
      filled: false,
      marker: null,
      mesh: null
    }));

    if (state.mode === 'explore') {
      // 查看模式：全部原子直接呈现
      state.slots.forEach((s) => {
        const m = makeSphere(s.el, 1);
        m.position.copy(s.pos);
        state.atomGroup.add(m);
        s.mesh = m;
        s.filled = true;
      });
      drawAllBonds();
      state.filledCount = state.slots.length;
    } else {
      // 拼装模式：只放半透明的空位标记
      const lowPoly = mol.atoms.length > 60;
      state.slots.forEach((s) => {
        const mk = new THREE.Mesh(
          lowPoly ? SPHERE_GEO_LOW : SPHERE_GEO,
          atomMaterial(el(s.el).color, {
            transparent: true, opacity: 0.30, depthWrite: false,
            emissive: el(s.el).color, emissiveIntensity: 0.6, roughness: 0.9
          })
        );
        mk.scale.setScalar(atomRadius(s.el));
        mk.position.copy(s.pos);
        mk.userData.slotIndex = s.i;
        state.slotGroup.add(mk);
        s.marker = mk;
      });
    }
    updateProgress();
  }

  function drawAllBonds() {
    state.bondGroup.clear();
    const mol = state.mol;
    mol.bonds.forEach((b) => {
      const A = mol.atoms[b.a], B = mol.atoms[b.b];
      makeBond(
        new THREE.Vector3(A.x, A.y, A.z),
        new THREE.Vector3(B.x, B.y, B.z),
        A.el, B.el, b.order, state.bondGroup
      );
    });
  }

  // 放置一个原子到槽位
  function placeAtom(slot, animateIn) {
    if (slot.filled) return;
    const m = makeSphere(slot.el, 1);
    m.position.copy(slot.pos);
    if (animateIn) m.scale.setScalar(atomRadius(slot.el) * 0.3);
    state.atomGroup.add(m);
    slot.mesh = m;
    slot.filled = true;
    if (slot.marker) {
      state.slotGroup.remove(slot.marker);
      slot.marker = null;
    }
    state.filledCount++;

    // 连上已经就位的邻居
    state.mol.bonds.forEach((b) => {
      if (b.a === slot.i && state.slots[b.b].filled) {
        connectBond(slot.i, b.b, b.order);
      } else if (b.b === slot.i && state.slots[b.a].filled) {
        connectBond(b.a, slot.i, b.order);
      }
    });

    if (animateIn) {
      const target = atomRadius(slot.el);
      const start = performance.now();
      (function grow() {
        const t = Math.min(1, (performance.now() - start) / 180);
        m.scale.setScalar(target * (0.3 + 0.7 * t));
        if (t < 1) requestAnimationFrame(grow);
        else m.scale.setScalar(target);
      })();
    }

    updateProgress();
    refreshPalette();
    checkWin();
  }

  function connectBond(i, j, order) {
    const A = state.slots[i], B = state.slots[j];
    makeBond(A.pos, B.pos, A.el, B.el, order, state.bondGroup);
  }

  function checkWin() {
    if (state.mode !== 'build') return;
    if (state.filledCount >= state.slots.length && !state.finished) {
      state.finished = true;
      showWin();
    }
  }

  // ============================================================
  // 7. 拖拽 / 点选放置
  // ============================================================
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  // 指针坐标 -> NDC。
  // 必须用画布的实际位置和尺寸，不能用 window.innerWidth/innerHeight：
  // 手机上地址栏收起/展开会让 innerHeight 与画布高度不一致，
  // 有滚动条时 innerWidth 也会比画布宽，两种情况都会让球偏离指针。
  function pointerNdc(clientX, clientY, out) {
    const r = canvas.getBoundingClientRect();
    out.x = ((clientX - r.left) / r.width) * 2 - 1;
    out.y = -((clientY - r.top) / r.height) * 2 + 1;
    return out;
  }

  function setNdc(e) {
    pointerNdc(e.clientX, e.clientY, ndc);
    raycaster.setFromCamera(ndc, camera);
  }

  // 世界坐标 -> 屏幕像素坐标（与 pointerNdc 用同一套画布尺寸，保证可逆）
  function worldToScreen(pos) {
    const r = canvas.getBoundingClientRect();
    const v = pos.clone().project(camera);
    return {
      x: r.left + (v.x * 0.5 + 0.5) * r.width,
      y: r.top + (-v.y * 0.5 + 0.5) * r.height,
      behind: v.z > 1
    };
  }

  // 屏幕坐标 -> 指针射线上、与分子同一深度的点
  // 这样拖拽时球心始终落在指针正下方，不会因透视产生偏移
  function pointerToRay(e) {
    setNdc(e);
    const depth = camera.position.distanceTo(orbit.target);
    return camera.position.clone().addScaledVector(raycaster.ray.direction, depth);
  }

  // 屏幕空间找最近的同类空位：按「指针离空位在屏幕上的像素距离」判定，
  // 比世界坐标距离更符合直觉，且不受深度影响
  function findNearestSlotScreen(x, y, sym, maxPx) {
    let best = null, bestD = maxPx || 64;
    state.slots.forEach((s) => {
      if (s.filled || s.el !== sym) return;
      const p = worldToScreen(s.pos);
      if (p.behind) return;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { bestD = d; best = s; }
    });
    return best;
  }

  function findNearestSlot(pos, sym, maxDist) {
    let best = null, bestD = Infinity;
    state.slots.forEach((s) => {
      if (s.filled || s.el !== sym) return;
      const d = s.pos.distanceTo(pos);
      if (d < bestD) { bestD = d; best = s; }
    });
    if (best && bestD <= (maxDist || 1.9)) return best;
    return null;
  }

  function tryPlaceByTap(e) {
    setNdc(e);
    const hits = raycaster.intersectObjects(state.slotGroup.children, false);
    for (const h of hits) {
      const s = state.slots[h.object.userData.slotIndex];
      if (s && !s.filled && s.el === state.activeEl) {
        placeAtom(s, true);
        return true;
      }
    }
    return false;
  }

  // 从原子盘开始拖拽
  function startDrag(chip, sym, e) {
    if (state.mode !== 'build') return;
    const ghost = makeSphere(sym, 0.9, 0.85);
    // 材质是共享缓存的，克隆一份再改，避免影响同元素的其他球
    ghost.material = ghost.material.clone();
    // 关键：关闭深度测试，球永远画在原子之上。
    // 否则球被前面的原子挡住，看起来就像「没跟着鼠标」
    ghost.material.depthTest = false;
    ghost.material.transparent = true;
    ghost.renderOrder = 999;

    state.drag = {
      sym,
      chip,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      hover: null,
      ghost
    };
    state.drag.ghost.position.copy(pointerToRay(e));
    state.root.add(state.drag.ghost);
    chip.classList.add('dragging');
  }

  // 高亮即将吸附的空位（只改高亮的那一个，材质单独克隆）
  function setSlotHighlight(slot, on) {
    if (!slot || !slot.marker) return;
    const m = slot.marker;
    if (on) {
      if (!m.userData.baseMat) m.userData.baseMat = m.material;
      if (!m.userData.hiMat) m.userData.hiMat = m.userData.baseMat.clone();
      m.userData.hiMat.emissiveIntensity = 1.9;
      m.userData.hiMat.opacity = 0.66;
      m.material = m.userData.hiMat;
      m.scale.setScalar(atomRadius(slot.el) * 1.16);
    } else {
      if (m.userData.baseMat) m.material = m.userData.baseMat;
      m.scale.setScalar(atomRadius(slot.el));
    }
  }

  function moveDrag(e) {
    const d = state.drag;
    if (!d) return;
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) d.moved = true;
    d.ghost.position.copy(pointerToRay(e));   // 球心严格跟随指针

    // 提示「松手会落在哪个空位」，球本身不动，仍然贴着指针
    const hit = findNearestSlotScreen(e.clientX, e.clientY, d.sym, 64);
    if (hit !== d.hover) {
      setSlotHighlight(d.hover, false);
      setSlotHighlight(hit, true);
      d.hover = hit;
    }
  }

  function endDrag(e) {
    const d = state.drag;
    if (!d) return;
    state.drag = null;
    d.chip.classList.remove('dragging');
    setSlotHighlight(d.hover, false);
    if (d.ghost) {
      state.root.remove(d.ghost);
      if (d.ghost.material) d.ghost.material.dispose();
    }

    if (!d.moved) {
      // 没拖动 -> 视为点选该元素
      state.activeEl = state.activeEl === d.sym ? null : d.sym;
      refreshPalette();
      return;
    }
    const slot = findNearestSlotScreen(e.clientX, e.clientY, d.sym, 64);
    if (slot) {
      placeAtom(slot, true);
    } else {
      toast('没有吸附成功：把原子拖到同色的空位上');
    }
  }

  window.addEventListener('pointermove', moveDrag);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // ============================================================
  // 8. UI 刷新
  // ============================================================
  const $ = (id) => document.getElementById(id);

  function refreshHeader() {
    const mol = state.mol;
    $('molName').textContent = mol.name;
    $('molFormula').textContent = mol.formula || '—';
    const src = $('molSource');
    if (mol.source === '3d') {
      src.textContent = '真实 3D 构象';
      src.className = 'badge good';
    } else if (mol.source === '3d-gen') {
      src.textContent = '本地生成 3D';
      src.className = 'badge good';
    } else {
      src.textContent = '近似 3D（力场）';
      src.className = 'badge warn';
    }
  }

  function updateProgress() {
    const total = state.slots.length || 0;
    const done = state.filledCount;
    $('progressText').textContent = done + ' / ' + total;
    $('progressFill').style.width = total ? (done / total * 100) + '%' : '0%';
  }

  function refreshLevelList() {
    const box = $('levelList');
    if (!box) return;
    box.innerHTML = '';
    state.molecules.forEach((m, i) => {
      const d = document.createElement('div');
      d.className = 'lvl' + (i === state.index ? ' active' : '');
      const isReal3d = m.source === '3d' || m.source === '3d-gen';
      const tag = isReal3d
        ? '<span class="tag3d">3D</span>'
        : '<span class="tag2d">近似</span>';
      const done = progress.done[String(m.cid)] ? '<span class="done">✓</span>' : '';
      d.innerHTML =
        `<span class="lvlName">${m.name}</span>` +
        `<span class="meta">${m.atoms.length}原子 ${tag} ${done}</span>`;
      d.onclick = () => {
        loadMolecule(i);
        closeDrawer();
      };
      box.appendChild(d);
    });
  }

  // 图例：只列当前分子里真实出现的元素
  function refreshLegend() {
    const box = $('legend');
    if (!box) return;
    box.innerHTML = '';
    const mol = state.mol;
    if (!mol) return;
    const counts = new Map();
    mol.atoms.forEach((a) => counts.set(a.el, (counts.get(a.el) || 0) + 1));
    counts.forEach((n, sym) => {
      const info = el(sym);
      const row = document.createElement('div');
      row.className = 'li';
      const sw = document.createElement('span');
      sw.className = 'sw';
      sw.style.background = '#' + info.color.toString(16).padStart(6, '0');
      const label = document.createElement('span');
      label.textContent = sym + ' ' + info.name;
      const num = document.createElement('span');
      num.style.opacity = '.55';
      num.textContent = '×' + n;
      row.appendChild(sw);
      row.appendChild(label);
      row.appendChild(num);
      box.appendChild(row);
    });
  }

  function refreshPalette() {
    const box = $('palette');
    box.innerHTML = '';
    if (state.mode !== 'build') {
      const zoomHint = document.body.classList.contains('touch') ? '双指缩放' : '滚轮缩放';
      box.innerHTML = `<span style="font-size:12px;color:#94a3b8;padding:6px 10px">查看模式：拖动旋转，${zoomHint}</span>`;
      return;
    }
    // 统计每种元素还差多少
    const need = {};
    state.slots.forEach((s) => {
      if (!s.filled) need[s.el] = (need[s.el] || 0) + 1;
    });
    const keys = Object.keys(need).sort((a, b) => need[b] - need[a]);
    if (!keys.length) {
      box.innerHTML = '<span style="font-size:12px;color:#34d399;padding:6px 10px">全部就位 ✓</span>';
      return;
    }
    keys.forEach((sym) => {
      const chip = document.createElement('div');
      chip.className = 'atomChip' + (state.activeEl === sym ? ' dragging' : '');
      const color = '#' + el(sym).color.toString(16).padStart(6, '0');
      chip.innerHTML = `<span class="sym" style="background:${color}">${sym}</span>
                        <span class="cnt">×${need[sym]}</span>`;
      chip.title = el(sym).name;
      chip.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        startDrag(chip, sym, e);
      });
      box.appendChild(chip);
    });
  }

  function refreshButtons() {
    $('btnMode').textContent = state.mode === 'build' ? '切换到查看模式' : '切换到拼装模式';
  }

  // 按当前模式重建场景（切换模式 / 松弛后复用）
  function rebuildScene() {
    state.finished = false;
    state.filledCount = 0;
    state.activeEl = null;
    hideWin();
    clearRoot();
    state.root = new THREE.Group();
    scene.add(state.root);
    state.slotGroup = new THREE.Group();
    state.bondGroup = new THREE.Group();
    state.atomGroup = new THREE.Group();
    state.root.add(state.slotGroup, state.bondGroup, state.atomGroup);
    buildScene();
    refreshPalette();
    refreshButtons();
  }

  function toast(msg, ms) {
    const t = $('toast');
    t.innerHTML = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), ms || 1800);
  }

  function showWin() {
    const mol = state.mol;
    $('winFormula').textContent = mol.formula + '  ·  ' + mol.atoms.length + ' 个原子  ·  ' + mol.bonds.length + ' 根键';
    $('winHint').textContent = mol.hint || '';
    $('winCard').classList.add('show');
    tweenDist(orbit.dist * 1.18, 420);   // 轻微拉远，给卡片留出呼吸感

    // 记录完成，列表里打勾
    if (mol.cid != null) {
      progress.done[String(mol.cid)] = 1;
      saveProgress();
      refreshLevelList();
    }
  }
  function hideWin() { $('winCard').classList.remove('show'); }

  // ============================================================
  // 9. 按钮事件
  // ============================================================
  // ---- 主界面与设置 ----
  function initMenuAndSettings(autoOpen) {
    const menu = $('menu');
    const panel = $('settings');

    // 主界面上显示进度，并把「开始」改成「继续」
    function paintMenuProgress() {
      const total = state.molecules.length;
      const doneCount = state.molecules.filter((m) => progress.done[String(m.cid)]).length;
      const tip = $('menuProgress');
      if (tip) {
        tip.textContent = doneCount > 0
          ? '已完成 ' + doneCount + ' / ' + total + ' 个分子'
          : total + ' 个分子等你拼';
      }
      $('btnStart').textContent = doneCount > 0 ? '继续游戏' : '开始游戏';
    }

    const openMenu = () => {
      menu.classList.add('show');
      panel.classList.remove('show');
      paintMenuProgress();
    };
    const closeMenu = () => menu.classList.remove('show');
    const openSettings = () => { closeMenu(); panel.classList.add('show'); };
    const closeSettings = () => panel.classList.remove('show');

    $('btnStart').onclick = closeMenu;
    $('btnMenuSettings').onclick = openSettings;
    $('btnSettingsClose').onclick = closeSettings;
    $('btnMenu').onclick = () => {
      if (menu.classList.contains('show')) closeMenu();
      else openMenu();
    };

    // 三个灵敏度滑块
    const bindSlider = (rangeId, valId, key) => {
      const range = $(rangeId);
      const label = $(valId);
      const paint = () => {
        range.value = settings[key];
        label.textContent = settings[key].toFixed(1) + '×';
      };
      paint();
      range.addEventListener('input', () => {
        const v = Number(range.value);
        if (Number.isFinite(v)) settings[key] = clampSetting(v);
        label.textContent = settings[key].toFixed(1) + '×';
        saveSettings();
      });
      return paint;
    };
    const paints = [
      bindSlider('rotRange', 'rotVal', 'rot'),
      bindSlider('zoomRange', 'zoomVal', 'zoom'),
      bindSlider('panRange', 'panVal', 'pan')
    ];

    $('btnSettingsReset').onclick = () => {
      Object.assign(settings, DEFAULT_SETTINGS);
      paints.forEach((p) => p());
      saveSettings();
      toast('已恢复默认灵敏度', 1400);
    };

    // Esc：先关设置，再关抽屉，再关主界面，都没开就打开主界面
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (panel.classList.contains('show')) closeSettings();
      else if ($('levelPanel').classList.contains('open')) closeDrawer();
      else if (menu.classList.contains('show')) closeMenu();
      else openMenu();
    });

    // ---- 手机端：分子列表抽屉 ----
    const drawer = $('levelPanel');
    const mask = $('drawerMask');
    closeDrawer = () => {
      drawer.classList.remove('open');
      mask.classList.remove('show');
    };
    $('btnLevels').onclick = () => {
      if (drawer.classList.contains('open')) { closeDrawer(); return; }
      drawer.classList.add('open');
      mask.classList.add('show');
    };
    $('btnLevelsClose').onclick = closeDrawer;
    mask.onclick = closeDrawer;

    // 手机端没有右上角搜索框，抽屉里给一个
    const drawerInput = $('drawerSearch');
    $('drawerSearchBtn').onclick = () => searchMolecule(drawerInput.value);
    drawerInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') searchMolecule(drawerInput.value);
    });

    // 启动时先停在主界面；带开发 hash（如 #explore=14）时直接进游戏
    if (autoOpen) openMenu();
  }

  $('btnReset').onclick = () => loadMolecule(state.index);

  // 视角跑偏后一键回到默认视角
  function resetView() {
    if (!state.mol) return;
    fitCamera(state.mol);
    orbit.theta = 0.75;
    orbit.phi = 1.15;
    applyCamera();
  }
  $('btnRecenter').onclick = resetView;
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key.toLowerCase() === 'r') resetView();
  });

  $('btnMode').onclick = () => {
    state.mode = state.mode === 'build' ? 'explore' : 'build';
    rebuildScene();
    if (state.mode === 'explore') toast('查看模式：拖动旋转，滚轮缩放');
  };

  $('btnHint').onclick = () => {
    if (state.mode !== 'build') return;
    const s = state.slots.find((x) => !x.filled);
    if (!s) return;
    state.activeEl = s.el;
    refreshPalette();
    // 脉冲高亮
    const mk = s.marker;
    if (mk) {
      const t0 = performance.now();
      (function pulse() {
        const t = (performance.now() - t0) / 900;
        if (t >= 1) { mk.material.opacity = 0.17; return; }
        mk.material.opacity = 0.17 + 0.5 * Math.sin(t * Math.PI);
        requestAnimationFrame(pulse);
      })();
    }
    toast(`这一位需要 <b>${el(s.el).name}（${s.el}）</b>`);
  };

  $('btnNext').onclick = () => {
    const next = (state.index + 1) % state.molecules.length;
    loadMolecule(next);
  };
  $('btnReplay').onclick = () => loadMolecule(state.index);

  // 把只有 2D 坐标的分子就地松弛成 3D（用于在线搜索到的、PubChem 没算 3D 的分子）
  function relaxMolTo3D(mol) {
    if (!mol || mol.atoms.length > 600) return false;
    const P = relax3D(mol);
    mol.atoms = mol.atoms.map((a, i) => ({ el: a.el, x: P[i].x, y: P[i].y, z: P[i].z }));
    mol.source = '3d-relax';
    return true;
  }

  // ---- 触屏：左下摇杆平移 + 右下上下键缩放 ----
  function initTouchControls() {
    const isTouch = (window.matchMedia && matchMedia('(pointer: coarse)').matches) ||
      ('ontouchstart' in window) ||
      /[?&]touch=1/.test(location.search);
    if (isTouch) document.body.classList.add('touch');

    const pad = document.getElementById('joy');
    const knob = document.getElementById('joyKnob');
    if (pad && knob) {
      let active = false, cx = 0, cy = 0, R = 34;
      const reset = () => {
        active = false;
        joy.x = 0; joy.y = 0;
        knob.style.transform = 'translate(-50%,-50%)';
      };
      const update = (e) => {
        const dx = e.clientX - cx, dy = e.clientY - cy;
        const len = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, len / R);
        joy.x = (dx / len) * k;
        joy.y = -(dy / len) * k;
        knob.style.transform =
          'translate(calc(-50% + ' + (joy.x * R) + 'px), calc(-50% + ' + (-joy.y * R) + 'px))';
      };
      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const r = pad.getBoundingClientRect();
        cx = r.left + r.width / 2;
        cy = r.top + r.height / 2;
        R = r.width / 2 - 14;
        active = true;
        try { pad.setPointerCapture(e.pointerId); } catch (err) { }
        update(e);
      });
      pad.addEventListener('pointermove', (e) => { if (active) update(e); });
      pad.addEventListener('pointerup', reset);
      pad.addEventListener('pointercancel', reset);
    }

    const bindHold = (id, val) => {
      const b = document.getElementById(id);
      if (!b) return;
      const down = (e) => {
        e.preventDefault();
        zoomHold = val;
        try { b.setPointerCapture(e.pointerId); } catch (err) { }
      };
      const up = () => { zoomHold = 0; };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', up);
    };
    bindHold('zoomIn', 1);
    bindHold('zoomOut', -1);
  }
  initTouchControls();

  // 力场松弛：键长约束 + 非键排斥
  function relax3D(mol) {
    const n = mol.atoms.length;
    const P = mol.atoms.map((a) => ({
      x: a.x, y: a.y, z: (Math.random() - 0.5) * 0.5
    }));
    const bonds = mol.bonds.map((b) => ({
      a: b.a, b: b.b, L: bondLength(mol.atoms[b.a].el, mol.atoms[b.b].el)
    }));
    const nbr = Array.from({ length: n }, () => new Set());
    mol.bonds.forEach((b) => { nbr[b.a].add(b.b); nbr[b.b].add(b.a); });

    const iter = 260;
    for (let it = 0; it < iter; it++) {
      // 1) 键长约束
      for (let k = 0; k < bonds.length; k++) {
        const { a, b, L } = bonds[k];
        let dx = P[b].x - P[a].x, dy = P[b].y - P[a].y, dz = P[b].z - P[a].z;
        let d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const diff = ((d - L) / d) * 0.5 * 0.85;
        dx *= diff; dy *= diff; dz *= diff;
        P[a].x += dx; P[a].y += dy; P[a].z += dz;
        P[b].x -= dx; P[b].y -= dy; P[b].z -= dz;
      }
      // 2) 非键排斥（每 3 轮做一次，网格加速）
      if (it % 3 === 0) {
        const cell = 2.4, grid = new Map();
        for (let i = 0; i < n; i++) {
          const gx = Math.floor(P[i].x / cell), gy = Math.floor(P[i].y / cell), gz = Math.floor(P[i].z / cell);
          const key = gx + ',' + gy + ',' + gz;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(i);
        }
        for (let i = 0; i < n; i++) {
          const gx = Math.floor(P[i].x / cell), gy = Math.floor(P[i].y / cell), gz = Math.floor(P[i].z / cell);
          for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
            const arr = grid.get((gx + ox) + ',' + (gy + oy) + ',' + (gz + oz));
            if (!arr) continue;
            for (const j of arr) {
              if (j <= i) continue;
              if (nbr[i].has(j)) continue;
              let dx = P[j].x - P[i].x, dy = P[j].y - P[i].y, dz = P[j].z - P[i].z;
              let d2 = dx * dx + dy * dy + dz * dz;
              const minD = 2.05;
              if (d2 > 1e-8 && d2 < minD * minD) {
                const d = Math.sqrt(d2);
                const push = ((minD - d) / d) * 0.22;
                dx *= push; dy *= push; dz *= push;
                P[i].x -= dx; P[i].y -= dy; P[i].z -= dz;
                P[j].x += dx; P[j].y += dy; P[j].z += dz;
              }
            }
          }
        }
      }
    }
    return P;
  }

  // ============================================================
  // 10. PubChem 在线查询（解决「自定义分子」）
  // ============================================================
  const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';

  function parseSDF(text) {
    const lines = text.split(/\r?\n/);
    const counts = lines[3] || '';
    const na = parseInt(counts.slice(0, 3), 10);
    const nb = parseInt(counts.slice(3, 6), 10);
    if (!na) throw new Error('结构解析失败');
    const atoms = [], bonds = [];
    for (let i = 0; i < na; i++) {
      const L = lines[4 + i];
      atoms.push({
        el: L.slice(31, 34).trim(),
        x: parseFloat(L.slice(0, 10)),
        y: parseFloat(L.slice(10, 20)),
        z: parseFloat(L.slice(20, 30))
      });
    }
    for (let i = 0; i < nb; i++) {
      const L = lines[4 + na + i];
      if (!L) break;
      bonds.push({
        a: parseInt(L.slice(0, 3), 10) - 1,
        b: parseInt(L.slice(3, 6), 10) - 1,
        order: parseInt(L.slice(6, 9), 10) || 1
      });
    }
    return { atoms, bonds };
  }

  async function searchMolecule(query) {
    const q = query.trim();
    if (!q) return;
    const btn = $('searchBtn');
    btn.disabled = true;
    btn.textContent = '查询中';
    try {
      const cidRes = await fetch(`${PUG}/compound/name/${encodeURIComponent(q)}/cids/JSON`);
      if (!cidRes.ok) throw new Error('找不到这个分子，试试英文名或 CAS 号');
      const cid = (await cidRes.json()).IdentifierList.CID[0];

      const propRes = await fetch(`${PUG}/compound/cid/${cid}/property/MolecularFormula,MolecularWeight/JSON`);
      let formula = '';
      if (propRes.ok) {
        const p = (await propRes.json()).PropertyTable.Properties[0];
        formula = p.MolecularFormula || '';
      }

      let source = '3d';
      let res = await fetch(`${PUG}/compound/cid/${cid}/record/SDF?record_type=3d`);
      if (!res.ok) {
        // PubChem 没有 3D（重原子 > 50）：取 2D 后在本地松弛成立体，
        // 保证游戏里永远不出现平面结构
        res = await fetch(`${PUG}/compound/cid/${cid}/record/SDF?record_type=2d`);
        source = '2d';
      }
      if (!res.ok) throw new Error('这个分子没有可用的结构数据');

      const { atoms, bonds } = parseSDF(await res.text());
      const mol = {
        cid, name: q, hint: '', formula,
        source, atomCount: atoms.length, bondCount: bonds.length,
        atoms, bonds
      };
      if (source === '2d') {
        btn.textContent = '生成 3D';
        const ok = relaxMolTo3D(mol);
        if (!ok) throw new Error('分子过大，无法在本地生成 3D');
      }
      state.molecules.push(mol);
      loadMolecule(state.molecules.length - 1);
      closeDrawer();
      toast(`已加载 ${q}（${atoms.length} 原子，` +
        `${source === '3d' ? '真实 3D 构象' : 'PubChem 无 3D，已本地生成近似 3D'}）`, 2600);
    } catch (err) {
      toast('查询失败：' + err.message, 2600);
    } finally {
      btn.disabled = false;
      btn.textContent = '查询';
    }
  }

  $('searchBtn').onclick = () => searchMolecule($('searchInput').value);
  $('searchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchMolecule($('searchInput').value);
  });

  // ============================================================
  // 11. 启动
  // ============================================================
  // 开发自检入口（正常游玩不会触发）：
  //   #explore=14   以查看模式打开第 15 个分子
  //   #autoplay     自动填满当前分子的所有原子（验证成键与过关）
  //   #mol=13       直接打开第 14 个分子
  function applyDevHash() {
    const h = location.hash.replace(/^#/, '');
    if (!h) return;
    let m = /^explore=(\d+)$/.exec(h);
    if (m) {
      loadMolecule(Math.min(Number(m[1]), state.molecules.length - 1));
      state.mode = 'explore';
      rebuildScene();
      return;
    }
    m = /^mol=(\d+)$/.exec(h);
    if (m) {
      loadMolecule(Math.min(Number(m[1]), state.molecules.length - 1));
      return;
    }
    if (h === 'autoplay') {
      state.slots.forEach((s) => { if (!s.filled) placeAtom(s, false); });
    }
  }

  function boot() {
    resize();
    applyCamera();
    animate();
    loadSettings();
    loadProgress();

    const data = window.CHEM_DATA;
    if (!data || !data.molecules || !data.molecules.length) {
      toast('没有找到分子数据，请先运行 <b>node tools/build_data.js</b>', 6000);
      return;
    }
    state.molecules = data.molecules.slice();

    // 恢复上次玩到的分子（按 cid 找，数据重新生成后索引变了也能对上）
    let startIndex = 0;
    if (progress.current != null) {
      const i = state.molecules.findIndex((m) => String(m.cid) === String(progress.current));
      if (i >= 0) startIndex = i;
    }
    loadMolecule(startIndex);
    // 带开发 hash 时直接进游戏，不弹主界面，方便自动化测试和截图
    initMenuAndSettings(!location.hash);
    applyDevHash();
  }

  // 供自动化测试用的调试接口（正常游玩不会用到）
  window.__mol = {
    state,
    camera,
    settings,
    progress,
    loadMolecule,
    relaxMolTo3D,
    getOrbit: () => ({ dist: orbit.dist, theta: orbit.theta, phi: orbit.phi, target: orbit.target.clone() }),
    menuOpen: () => document.getElementById('menu').classList.contains('show'),
    settingsOpen: () => document.getElementById('settings').classList.contains('show'),
    slotScreenPos(i) {
      return worldToScreen(state.slots[i].pos);
    },
    chipRect(sym) {
      const chips = [...document.querySelectorAll('.atomChip')];
      const c = chips.find((n) => n.querySelector('.sym') && n.querySelector('.sym').textContent === sym);
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
  };

  boot();
})();
