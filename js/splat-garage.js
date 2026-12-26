// New Windsor Auto Repair Center — 3D Gaussian-Splat Garage Blueprint & Diagnostic Spark Field
// Two-layer Normal + AdditiveBlending Three.js splat atmosphere.
// Pulses safety-orange & tungsten sparks outward whenever a car noise plays.
// Honors prefers-reduced-motion and the synced Pause motion toggle; zero head tracking.

(async function initGarageSplat() {
  try {
    const THREE = await import('https://esm.sh/three@0.170.0');

    const canvas = document.createElement('canvas');
    canvas.id = 'splat-bg';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);

    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.z = 16;

    function makeSplatTexture(innerA, midA, edgeA) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0.0, `rgba(255,255,255,${innerA})`);
      grad.addColorStop(0.35, `rgba(255,255,255,${midA})`);
      grad.addColorStop(0.75, `rgba(255,255,255,${edgeA})`);
      grad.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    }

    const isMobile = window.innerWidth < 768;

    // Layer 1: Blueprint dust & overhead shop drop-light bokeh (NormalBlending)
    const dustCount = isMobile ? 160 : 380;
    const dustPos = new Float32Array(dustCount * 3);
    const dustCol = new Float32Array(dustCount * 3);
    const dustBase = new Float32Array(dustCount * 3);
    const dustPalette = [
      new THREE.Color('#16324f'),
      new THREE.Color('#2c5275'),
      new THREE.Color('#5a758a'),
      new THREE.Color('#d49a1a')
    ];
    for (let i = 0; i < dustCount; i++) {
      const x = (Math.random() - 0.5) * 32;
      const y = (Math.random() - 0.5) * 20;
      const z = (Math.random() - 0.5) * 14 - 2;
      dustPos[i * 3] = dustBase[i * 3] = x;
      dustPos[i * 3 + 1] = dustBase[i * 3 + 1] = y;
      dustPos[i * 3 + 2] = dustBase[i * 3 + 2] = z;
      const col = dustPalette[i % dustPalette.length];
      dustCol[i * 3] = col.r;
      dustCol[i * 3 + 1] = col.g;
      dustCol[i * 3 + 2] = col.b;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(dustCol, 3));
    const dustMat = new THREE.PointsMaterial({
      size: isMobile ? 0.95 : 1.2,
      map: makeSplatTexture(0.55, 0.28, 0.06),
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.NormalBlending
    });
    const dustCloud = new THREE.Points(dustGeo, dustMat);
    scene.add(dustCloud);

    // Layer 2: Safety-orange & tungsten diagnostic sparks (AdditiveBlending)
    const sparkCount = isMobile ? 110 : 260;
    const sparkPos = new Float32Array(sparkCount * 3);
    const sparkCol = new Float32Array(sparkCount * 3);
    const sparkAngle = new Float32Array(sparkCount);
    const sparkRadius = new Float32Array(sparkCount);
    const sparkSpeed = new Float32Array(sparkCount);
    const sparkPalette = [
      new THREE.Color('#ff6b1a'),
      new THREE.Color('#ff8c42'),
      new THREE.Color('#f2c14e')
    ];
    for (let i = 0; i < sparkCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2.5 + Math.random() * 12;
      sparkAngle[i] = a;
      sparkRadius[i] = r;
      sparkSpeed[i] = 0.08 + Math.random() * 0.16;
      sparkPos[i * 3] = Math.cos(a) * r;
      sparkPos[i * 3 + 1] = Math.sin(a) * r * 0.65;
      sparkPos[i * 3 + 2] = (Math.random() - 0.5) * 9;
      const col = sparkPalette[i % sparkPalette.length];
      sparkCol[i * 3] = col.r;
      sparkCol[i * 3 + 1] = col.g;
      sparkCol[i * 3 + 2] = col.b;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
    const sparkMat = new THREE.PointsMaterial({
      size: isMobile ? 0.52 : 0.68,
      map: makeSplatTexture(0.92, 0.42, 0.05),
      vertexColors: true,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const sparkCloud = new THREE.Points(sparkGeo, sparkMat);
    scene.add(sparkCloud);

    let paused = Boolean(window.__nwautoMotionPaused);
    let burst = 0;
    let ptrX = 0, ptrY = 0;
    let rafId = 0;

    window.addEventListener('nwauto:noise', () => {
      if (!paused) burst = 1.0;
    });

    window.addEventListener('pointermove', e => {
      if (isMobile || paused) return;
      ptrX = (e.clientX / window.innerWidth - 0.5) * 1.4;
      ptrY = (e.clientY / window.innerHeight - 0.5) * 0.9;
    }, { passive: true });

    function onResize() {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      if (paused) renderer.render(scene, camera);
    }
    window.addEventListener('resize', onResize, { passive: true });

    const clock = new THREE.Clock();
    function tick() {
      if (paused) return;
      rafId = requestAnimationFrame(tick);
      const t = clock.getElapsedTime();
      burst *= 0.955;
      if (burst < 0.005) burst = 0;

      const dArr = dustGeo.attributes.position.array;
      for (let i = 0; i < dustCount; i++) {
        const idx = i * 3;
        dArr[idx] = dustBase[idx] + Math.sin(t * 0.22 + i) * 0.35;
        dArr[idx + 1] = dustBase[idx + 1] + Math.cos(t * 0.18 + i * 0.7) * 0.3;
      }
      dustGeo.attributes.position.needsUpdate = true;

      const sArr = sparkGeo.attributes.position.array;
      const radialBoost = 1 + burst * 0.28;
      for (let i = 0; i < sparkCount; i++) {
        const idx = i * 3;
        const a = sparkAngle[i] + t * sparkSpeed[i] * (1 + burst * 1.6);
        const r = sparkRadius[i] * radialBoost;
        sArr[idx] = Math.cos(a) * r;
        sArr[idx + 1] = Math.sin(a) * r * 0.65;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkMat.opacity = 0.45 + burst * 0.42;
      sparkMat.size = (isMobile ? 0.52 : 0.68) * (1 + burst * 0.35);

      camera.position.x += (ptrX - camera.position.x) * 0.04;
      camera.position.y += (-ptrY - camera.position.y) * 0.04;
      camera.lookAt(0, 0, 0);

      renderer.render(scene, camera);
    }

    window.addEventListener('nwauto:motion', e => {
      paused = Boolean(e.detail && e.detail.paused);
      if (paused) {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        renderer.render(scene, camera);
      } else {
        clock.getDelta();
        tick();
      }
    });

    renderer.render(scene, camera);
    if (!paused) tick();
  } catch (_) {
    // Graceful no-op if WebGL is unavailable
  }
})();
