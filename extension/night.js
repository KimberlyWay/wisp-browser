// Ночной лес с mywisp.uk: звёзды, звездопад и огонёк между ёлками. Стоит вместо новогоднего оформления.
// Падающую звезду можно поймать: она останется в небе.
const Night = (() => {
  const { rng, noise, sized, clamp, row, still } = Scene;
  const PAD = 14; // запас по бокам: слои леса сдвигаются за мышью
  const LAYERS = [
    { seed: 11, y: 46, amp: 6, lo: 34, hi: 82, step: 0.27, gap: 0, thick: 0.15, dark: '#251a40', shade: '#1f1637', light: '112,92,170', la: 0.15, land: '#211739', deep: '#1a1230', move: 3, mist: 0.12 },
    { seed: 29, y: 30, amp: 6, lo: 30, hi: 96, step: 0.42, gap: 0.14, thick: 0.15, dark: '#1f1537', shade: '#170f2a', light: '122,102,186', la: 0.3, land: '#271c41', deep: '#171029', move: 6, mist: 0.08, grass: 'rgba(132,112,196,.3)', blade: 0.55 },
    { seed: 53, y: 12, amp: 5, lo: 26, hi: 104, step: 0.66, gap: 0.34, thick: 0.15, dark: '#1a122d', shade: '#110a1e', light: '156,134,224', la: 0.56, land: '#2f2350', deep: '#160f28', rim: 'rgba(156,134,222,.16)', move: 11, grass: 'rgba(160,138,226,.42)', blade: 0.85 },
  ];

  let host, sky, c, W, H, trees, wisp, frame = 0, last = 0;

  // ---------- лес ----------

  // Трава по гребню холма: пучками, стебли разной высоты и наклона.
  function grass(g, width, { base, f }, o) {
    const r = rng(o.seed + 9), n = noise(o.seed + 12);
    g.lineCap = 'round';
    for (let x = 0; x < width; x += 1.6 + r() * 3.2) {
      const k = n(x / 34), h = (2 + 9 * k * k + r() * 3) * o.blade, lean = (r() - 0.45) * h * 0.9, y = base + f(x) + 1.5;
      if (r() > 0.35 + k * 0.6) continue;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + lean * 0.2, y - h * 0.6, x + lean, y - h);
      g.strokeStyle = r() > 0.72 ? o.grass : o.land; g.lineWidth = 0.6 + r() * 0.5; g.stroke();
    }
  }

  function plant(canvas, o) {
    const width = canvas.clientWidth, height = canvas.clientHeight, g = sized(canvas, width, height);
    const hill = row(g, width, height, o);
    if (o.grass) grass(g, width, hill, o);
    if (!o.mist) return;
    const haze = g.createLinearGradient(0, hill.base - 46, 0, hill.base + 12); // дымка между рядами
    haze.addColorStop(0, 'rgba(96,72,150,0)'); haze.addColorStop(1, `rgba(96,72,150,${o.mist})`);
    g.fillStyle = haze; g.fillRect(0, hill.base - 46, width, height);
  }

  // ---------- небо ----------

  function sprite(size, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    paint(canvas.getContext('2d'), size / 2);
    return canvas;
  }
  const glow = (stops) => (g, h) => {
    const fill = g.createRadialGradient(h, h, 0, h, h, h);
    for (const [at, color] of stops) fill.addColorStop(at, color);
    g.fillStyle = fill; g.fillRect(0, 0, h * 2, h * 2);
  };
  const DOT = sprite(32, glow([[0, '#fff'], [0.3, 'rgba(252,249,255,.95)'], [0.55, 'rgba(236,228,255,.3)'], [1, 'rgba(226,214,255,0)']]));
  const HALO = sprite(64, glow([[0, 'rgba(255,255,255,.85)'], [0.16, 'rgba(240,233,255,.36)'], [0.45, 'rgba(206,190,255,.1)'], [1, 'rgba(190,170,255,0)']]));
  const RAYS = sprite(96, (g, h) => { // тонкие лучи у самых ярких
    const fill = g.createLinearGradient(0, 0, h, 0);
    fill.addColorStop(0, 'rgba(255,255,255,.95)'); fill.addColorStop(0.3, 'rgba(240,233,255,.35)'); fill.addColorStop(1, 'rgba(226,214,255,0)');
    g.fillStyle = fill; g.translate(h, h);
    for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(0, -1.5); g.lineTo(h, 0); g.lineTo(0, 1.5); g.closePath(); g.fill(); }
  });
  const put = (image, x, y, r, alpha) => { c.globalAlpha = alpha; c.drawImage(image, x - r, y - r, r * 2, r * 2); };

  let stars = [], comets = [], dust = [];
  let text = [], solid = [], looked = -1e9;
  const inside = (zones, x, y) => zones.some((z) => x > z.left - 8 && x < z.right + 8 && y > z.top - 6 && y < z.bottom + 6);

  // За текстом звёзды гаснут, чтобы не читались как мусор между буквами. Карточки закрывают небо сами.
  function look(now) {
    if (now - looked < 250) return;
    looked = now;
    const range = document.createRange();
    const seen = (list) => list.filter((z) => z.width > 4 && z.height > 4);
    text = seen([...document.querySelectorAll('.tag, #where, #hint, #live, #add h1, #add p, #add-form, #settings h2, .foot')].map((node) => { range.selectNodeContents(node); return range.getBoundingClientRect(); }));
    solid = seen([...document.querySelectorAll('header, .photo, .card, .server, .offer')].map((node) => node.getBoundingClientRect()));
  }

  function star() {
    const q = Math.random() ** 3.4; // ярких мало, мелких много
    return { x: Math.random() * W, y: Math.random() * H, q, r: 1.5 + q * 2.1, a: 0.3 + q * 0.5 + Math.random() * 0.16, p: Math.random() * 6.28, w: 0.4 + Math.random() * 1.3, k: 1 };
  }

  function drawStar(s, now, dt) {
    s.k += ((inside(text, s.x, s.y) ? 0.05 : 1) - s.k) * (still ? 1 : Math.min(1, dt * 7));
    const twinkle = still ? 0.85 : 0.72 + 0.28 * Math.sin(now / 1000 * s.w + s.p);
    const a = s.a * twinkle * s.k;
    if (s.q > 0.5) {
      const g = (6 + s.q * 9) * (0.8 + 0.2 * twinkle);
      put(RAYS, s.x, s.y, g, a * (s.q - 0.2) * 0.9); put(HALO, s.x, s.y, g * 0.8, a * 0.5);
    }
    put(DOT, s.x, s.y, s.r, a);
  }

  // Все летят в одну сторону, как настоящий поток, и выбирают путь, где их видно.
  function fall() {
    const z = Math.random(), angle = 2.1 + (Math.random() - 0.5) * 0.12, dx = Math.cos(angle), dy = Math.sin(angle), len = (0.36 + Math.random() * 0.4) * H * (0.78 + z * 0.45);
    let best = null, low = 1e9;
    for (let i = 0; i < 16; i++) {
      const x = W * (0.03 + Math.random() * 1.17), y = Math.random() < 0.3 ? -24 : Math.random() * H * 0.5;
      let cost = Math.random() * 2.2;
      for (let j = 1; j < 9; j++) { const u = x + dx * len * j / 9, v = y + dy * len * j / 9; cost += u < 0 || u > W ? 0.8 : inside(text, u, v) || inside(solid, u, v) ? 1 : 0; }
      for (const m of comets) if (Math.abs((x - m.x0) * dy - (y - m.y0) * dx) < 50) cost += 2.5; // не по одному следу
      if (cost < low) { low = cost; best = [x, y]; }
    }
    comets.push({ x0: best[0], y0: best[1], x: best[0], y: best[1], dx, dy, len, tail: (120 + z * 190) * 0.68, life: 1.25 + (1 - z) * 0.85 + Math.random() * 0.35, t: 0, w: 0.75 + z * 1.05, a: 0.5 + z * 0.5, z, k: 1, e: 0 });
  }

  function drawComet(m, dt) {
    m.t += dt;
    const q = m.t / m.life;
    if (q >= 1) return false;
    const gone = m.len * (1 - (1 - q) ** 1.4), ease = clamp(q / 0.16, 0, 1) * clamp((1 - q) / 0.46, 0, 1);
    m.e = ease * ease * (3 - 2 * ease);
    m.x = m.x0 + m.dx * gone; m.y = m.y0 + m.dy * gone;
    m.k += ((inside(text, m.x, m.y) ? 0.14 : 1) - m.k) * Math.min(1, dt * 10);
    const a = m.e * m.a * m.k, tail = Math.min(gone + 6, m.tail) * (q > 0.55 ? 1 - (q - 0.55) * 0.9 : 1), tx = m.x - m.dx * tail, ty = m.y - m.dy * tail;
    if (a > 0.01) {
      const g = c.createLinearGradient(m.x, m.y, tx, ty);
      for (const [at, color, part] of [[0, '255,255,255', 1], [0.22, '240,234,255', 0.5], [0.6, '214,200,255', 0.14], [1, '200,182,255', 0]]) g.addColorStop(at, `rgba(${color},${(a * part).toFixed(3)})`);
      c.globalAlpha = 1; c.fillStyle = g;
      c.beginPath(); c.moveTo(tx, ty); c.lineTo(m.x - m.dy * m.w, m.y + m.dx * m.w); c.lineTo(m.x + m.dy * m.w, m.y - m.dx * m.w); c.closePath(); c.fill();
      put(HALO, m.x, m.y, 7 + m.w * 7, a * 0.75); put(DOT, m.x, m.y, m.w * 2.1, a);
    }
    if (dust.length < 90 && Math.random() < dt * (8 + 30 * m.z) * m.e) speck(m.x - m.dx * Math.random() * 26, m.y - m.dy * Math.random() * 26, m.dx * 26, m.dy * 26, 9, m.k);
    return true;
  }

  // Звёздная пыль остаётся за хвостом и тихо гаснет.
  function speck(x, y, vx, vy, v, k) {
    const a = Math.random() * 6.283, q = v * Math.random();
    dust.push({ x, y, vx: vx + Math.cos(a) * q, vy: vy + Math.sin(a) * q, t: 0, life: 0.55 + Math.random() * 1.1, r: 0.9 + Math.random() * 1.3, s: Math.random() * 6, k });
  }
  function drawDust(dt) {
    const drag = 0.2 ** dt;
    dust = dust.filter((p) => (p.t += dt) < p.life);
    for (const p of dust) {
      p.vx *= drag; p.vy = p.vy * drag + 10 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      put(DOT, p.x, p.y, p.r, (1 - p.t / p.life) * p.k * (0.6 + 0.4 * Math.sin(p.t * 15 + p.s)));
    }
  }

  // Обычно звёзды падают по одной, а раз в полминуты идёт короткий густой поток.
  let next = 0.5, rush = 4, rushIn = 24;
  function rain(dt) {
    next -= dt; rushIn -= dt;
    if (rushIn < 0) { rush = 7 + Math.round(Math.random() * 4); rushIn = 24 + Math.random() * 14; next = Math.min(next, 0.2); }
    if (next > 0 || comets.length > 24) return;
    fall();
    if (rush > 0) { rush--; next = 0.1 + Math.random() * 0.26; } else next = 1.15 * (0.35 + Math.random() * 1.3);
  }

  // ---------- огонёк ----------

  // Бродит между деревьями и прячется за ближними.
  function stray(now) {
    const s = now / 1000, x = (0.5 + 0.4 * Math.sin(s / 17) + 0.07 * Math.sin(s / 5.3 + 1)) * W, y = H - 44 - Math.sin(s / 3.7) * 8 - Math.sin(s / 1.9 + 2) * 4;
    wisp.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(.74)`;
    wisp.style.opacity = (0.78 + 0.14 * Math.sin(s * 2.1) + 0.08 * Math.sin(s * 5.7 + 1)).toFixed(3);
  }

  // ---------- мышь ----------

  let aim = 0, lean = 0;
  addEventListener('pointermove', (e) => { aim = 1 - e.clientX / innerWidth * 2; }, { passive: true });

  // Звёзды ловятся на свободном месте, нажатия по кнопкам и карточкам остаются нажатиями.
  addEventListener('pointerdown', (e) => {
    if (!frame || e.button || e.target.closest('a, button, input, select, label, header, .card, .server, .offer, #sheet, #missing, #update')) return;
    let best = null, near = 40;
    for (const m of comets) {
      if (m.e < 0.12 || m.k < 0.3) continue;
      const along = clamp((e.clientX - m.x) * m.dx + (e.clientY - m.y) * m.dy, -80, 34), far = Math.hypot(e.clientX - m.x - m.dx * along, e.clientY - m.y - m.dy * along);
      if (far < near) { near = far; best = m; }
    }
    if (!best) return;
    comets = comets.filter((m) => m !== best);
    for (let i = 0; i < 30; i++) speck(best.x, best.y, 0, 0, 120, 1);
    stars.push({ x: best.x, y: best.y, q: 1, r: 4, a: 1, p: 1.5, w: 1.2, k: 1 });
    Sound.play('loose', { c: 2, n: 4, x: best.x });
  }, { passive: true });

  // ---------- показ ----------

  function paint(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    look(now);
    c.clearRect(0, 0, W, H);
    for (const s of stars) drawStar(s, now, dt);
    if (still) return;
    rain(dt);
    comets = comets.filter((m) => drawComet(m, dt));
    drawDust(dt);
    stray(now);
    lean += (aim - lean) * Math.min(1, dt * 3.2);
    trees.forEach((canvas, i) => { canvas.style.transform = `translateX(${(lean * LAYERS[i].move).toFixed(2)}px)`; });
  }
  function loop(now) {
    frame = requestAnimationFrame(loop);
    if (now - last >= 14 || now < last) paint(now); // на экранах 144–300 Гц чаще 60 раз в секунду рисовать незачем
  }

  function show(node) {
    if (frame) return;
    if (!host) {
      host = node;
      host.innerHTML = '<canvas class="sky"></canvas><canvas class="trees"></canvas><canvas class="trees"></canvas><i class="wisp"></i><canvas class="trees"></canvas>';
      sky = host.querySelector('.sky'); wisp = host.querySelector('.wisp'); trees = [...host.querySelectorAll('.trees')];
      for (const canvas of trees) { canvas.style.left = -PAD + 'px'; canvas.style.width = `calc(100% + ${PAD * 2}px)`; }
      trees.forEach((canvas, i) => plant(canvas, LAYERS[i]));
      W = host.clientWidth; H = host.clientHeight; c = sized(sky, W, H);
      stars = Array.from({ length: 60 }, star);
    }
    last = performance.now();
    if (!still) { frame = requestAnimationFrame(loop); return; }
    looked = -1e9; // без анимации рисуем заново при каждой смене экрана
    stray(23000);
    paint(last);
  }
  function hide() { cancelAnimationFrame(frame); frame = 0; }

  return { show, hide };
})();
