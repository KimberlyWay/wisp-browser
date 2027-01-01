// Украшения с mywisp.uk: ёлки, сугробы, снежные шапки, гирлянда и снег. Ночной лес со звёздами — в night.js.
// Всё считается от зерна, поэтому при каждом открытии выглядит одинаково.
const Scene = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const DPR = Math.max(1, window.devicePixelRatio || 1);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rng = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

  function noise(seed) {
    const r = rng(seed), v = Array.from({ length: 64 }, r);
    return (x) => { const i = Math.floor(x); let f = x - i; f = f * f * (3 - 2 * f); return v[i & 63] * (1 - f) + v[(i + 1) & 63] * f; };
  }

  function sized(canvas, w, h, scale = DPR) {
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    const c = canvas.getContext('2d');
    c.setTransform(scale, 0, 0, scale, 0, 0);
    return c;
  }

  // ---------- лес ----------

  // Ярусы снизу вверх: юбка с хвойным краем, тень под верхним ярусом, на плечах снег или свет звёзд.
  function fir(c, x, base, h, r, o) {
    const n = clamp(Math.round(3.6 + h / 26), 5, 10), w = h * (0.215 + r() * 0.05), top = base - h, trunk = h * 0.016;
    c.fillStyle = o.dark; c.fillRect(x - trunk, base - h * 0.14, trunk * 2, h * 0.16);
    for (let i = n; i >= 1; i--) {
      const k = i / n, up = (i - 1) / n, tip = i === 1 ? h * 0.05 : 0;
      const yt = top + h * 0.93 * Math.pow(Math.max(0, up - 0.055 * (i > 1)), 1.06), yh = top + h * 0.93 * Math.pow(k, 1.06);
      const s = w * Math.pow(k, 0.88) * (0.9 + r() * 0.18), H = yh - yt;
      const L = [x - s * (0.94 + r() * 0.12), yh + H * 0.05], R = [x + s * (0.94 + r() * 0.12), yh + H * (r() - 0.5) * 0.12], rim = s * 0.045 + 0.35;
      const m = clamp(Math.round(s / 5.2), 3, 9), hem = [];
      for (let j = 1; j < m; j++) {
        const t = j / m, sag = Math.sin(t * Math.PI) * H * 0.2;
        hem.push([L[0] + (R[0] - L[0]) * (t - 0.32 / m), yh + sag + H * (0.02 + r() * 0.13)], [L[0] + (R[0] - L[0]) * (t + 0.12 / m), yh + sag - H * 0.13]);
      }
      c.beginPath(); c.moveTo(x, yt - tip);
      c.bezierCurveTo(x - s * 0.13, yt + H * 0.5, x - s * 0.5, yh - H * 0.2, L[0], L[1]);
      c.lineTo(L[0] + s * 0.17, yh + H * 0.02); hem.forEach((p) => c.lineTo(p[0], p[1])); c.lineTo(R[0] - s * 0.17, yh + H * 0.02); c.lineTo(R[0], R[1]);
      c.bezierCurveTo(x + s * 0.5, yh - H * 0.2, x + s * 0.13, yt + H * 0.5, x, yt - tip); c.closePath();
      const g = c.createLinearGradient(0, yt + H * 0.25, 0, yh + H * 0.2);
      g.addColorStop(0, o.shade); g.addColorStop(1, o.dark); c.fillStyle = g; c.fill();
      // слева, куда падает свет, гуще; справа узкой полосой в тени
      for (const [P, a, light, thick] of [[L, -1, 1, 1], [R, 1, 0.5, 0.62]]) {
        const th = H * o.thick * thick * (0.8 + r() * 0.4);
        const pt = (t) => {
          const u = 1 - t, X1 = x + a * s * 0.13, Y1 = yt + H * 0.5, X2 = x + a * s * 0.5, Y2 = yh - H * 0.2;
          return [u * u * u * x + 3 * u * u * t * X1 + 3 * u * t * t * X2 + t * t * t * P[0], u * u * u * yt + 3 * u * u * t * Y1 + 3 * u * t * t * Y2 + t * t * t * P[1]];
        };
        const t0 = i === 1 ? 0.12 : 0.36, N = Math.max(3, Math.round(s / 6));
        c.beginPath();
        for (let j = 0; j <= 8; j++) { const p = pt(t0 + (0.985 - t0) * j / 8); c[j ? 'lineTo' : 'moveTo'](p[0], p[1] - rim * 0.8); }
        for (let j = N; j >= 1; j--) {
          const v = pt(t0 + (0.985 - t0) * (j - 0.5) / N), z = pt(t0 + (0.985 - t0) * (j - 1) / N);
          const dp = th * Math.sin(Math.PI * clamp((j - 0.3) / (N + 0.2), 0.05, 0.95)) * (0.7 + r() * 0.6);
          c.quadraticCurveTo(v[0] - a * dp * 0.35, v[1] + dp * 1.5, z[0], z[1] + (j > 1 ? dp * 0.35 : 0));
        }
        c.closePath(); c.fillStyle = `rgba(${o.light},${(o.la * light * (0.82 + r() * 0.18)).toFixed(3)})`; c.fill();
      }
    }
  }

  function drift(seed, amp) {
    const r = rng(seed), p = [r() * 6, r() * 6, r() * 6];
    return (x) => { const t = x / 700; return (Math.sin(t * 5.1 + p[0]) * 0.55 + Math.sin(t * 11.3 + p[1]) * 0.3 + Math.sin(t * 23 + p[2]) * 0.15) * amp; };
  }

  // Ряд ёлок на холме. По краям они выше, в середине ниже.
  function row(c, W, H, o) {
    const r = rng(o.seed), f = drift(o.seed + 5, o.amp), base = H - o.y, list = [];
    for (let x = -14; x < W + 20;) {
      const e = Math.pow(Math.abs(x / W - 0.5) * 2, 2.1);
      const h = o.lo * (0.66 + r() * 0.34) + (o.hi - o.lo) * e * (0.7 + r() * 0.3);
      if (r() > o.gap * (1.25 - e)) list.push([x, h]);
      x += h * o.step * (0.62 + r() * 0.76) + 5;
    }
    list.sort((a, b) => b[1] - a[1]).forEach(([x, h]) => fir(c, x, base + f(x) + 5, h, r, o));
    const g = c.createLinearGradient(0, base - 14, 0, H);
    g.addColorStop(0, o.land); g.addColorStop(1, o.deep);
    const edge = (d) => { for (let x = 0; x <= W + 12; x += 12) c.lineTo(x, base + f(x) + d); };
    c.beginPath(); c.moveTo(0, H); edge(0); c.lineTo(W, H); c.closePath(); c.fillStyle = g; c.fill();
    if (o.rim) { c.beginPath(); edge(0.5); c.strokeStyle = o.rim; c.lineWidth = 1.2; c.stroke(); }
    return { base, f };
  }

  // Зимний лес в три ряда: дальний, средний и ближний в снегу.
  function forest(canvas) {
    const W = canvas.clientWidth, H = canvas.clientHeight, c = sized(canvas, W, H);
    const rows = [
      { seed: 11, y: 46, amp: 6, lo: 34, hi: 82, step: 0.27, gap: 0, thick: 0.3, dark: '#251a40', shade: '#1f1637', light: '140,120,190', la: 0.16, land: '#251a40', deep: '#1a1230' },
      { seed: 29, y: 30, amp: 6, lo: 30, hi: 96, step: 0.42, gap: 0.14, thick: 0.3, dark: '#1f1537', shade: '#170f2a', light: '178,160,224', la: 0.4, land: '#33274f', deep: '#171029' },
      { seed: 53, y: 12, amp: 5, lo: 26, hi: 104, step: 0.66, gap: 0.34, thick: 0.3, dark: '#1a122d', shade: '#110a1e', light: '214,202,246', la: 0.66, land: '#4a3a72', deep: '#1a1230', rim: 'rgba(214,200,248,.3)' },
    ];
    for (const o of rows) row(c, W, H, o);
  }

  // ---------- снежная шапка ----------

  // Попиксельно: снег лежит по скруглённому краю, сверху свет, снизу холодная тень, мелкое зерно.
  function cap(host, o) {
    const k = o.k || 1, w = Math.round(host.offsetWidth / k); // k: рисуем как на сайте и уменьшаем
    let cv = host.querySelector(':scope > .snowcap');
    if (!w || cv?.dataset.w === String(w)) return;
    cv?.remove();
    const S = Math.max(2, DPR), up = o.t + 5, dn = o.rad + o.drip + 8, cw = Math.round(w * S), ch = Math.round((up + dn) * S);
    cv = document.createElement('canvas');
    cv.className = 'snowcap'; cv.dataset.w = w; cv.width = cw; cv.height = ch;
    cv.style.cssText = `width:${host.offsetWidth}px;height:${(up + dn) * k}px;left:${-host.clientLeft}px;top:${(o.y - up) * k - host.clientTop}px;transform-origin:50% ${up * k}px`;
    const c = cv.getContext('2d'), n1 = noise(o.seed), n2 = noise(o.seed + 7), n3 = noise(o.seed + 19), T = [], B = [];
    for (let x = 0; x < cw; x++) {
      const X = x / S, q = Math.min(X, w - X), e = q - o.in0;
      if (e <= 0) { T.push(1e6); B.push(-1e6); continue; }
      const arc = q < o.rad ? o.rad - Math.sqrt(o.rad * o.rad - (o.rad - q) * (o.rad - q)) : 0;
      let sh = clamp(e / o.edge, 0, 1); sh = Math.sqrt(1 - (1 - sh) * (1 - sh));
      const th = o.t * sh * (0.42 + 0.58 * n1(X / 46 + 3)) + (n2(X / 11) - 0.5) * 1.5 * sh;
      const dr = o.drip * sh * Math.pow(n3(X / 13 + 5), 2.4) + 0.9 * sh;
      T.push((up + arc - th) * S); B.push((up + arc + dr) * S);
    }
    const grain = rng(o.seed + 31), fall = 7, win = 9, im = c.createImageData(cw, ch), D = im.data;
    let e0 = 0; while (T[e0] > 1e5 || T[cw - 1 - e0] > 1e5) e0++;
    for (let x = 0; x < cw; x++) {
      if (T[x] > 1e5) continue;
      const x0 = Math.max(e0, x - win * S), x1 = Math.min(cw - 1 - e0, x + win * S), slope = (T[x1] - T[x0]) / Math.max(1, x1 - x0), h = B[x] - T[x];
      for (let y = Math.max(0, Math.floor(T[x]) - 1); y < ch; y++) {
        const cov = Math.min(clamp(y + 1 - T[x], 0, 1), clamp(B[x] - y, 0, 1)), i = (y * cw + x) * 4;
        if (cov <= 0) { // мягкая тень снега на карточке
          const far = (y - B[x]) / S;
          if (far > fall) break;
          if (far >= 0) { D[i] = 8; D[i + 1] = 4; D[i + 2] = 20; D[i + 3] = 255 * o.sh * Math.pow(1 - far / fall, 2); }
          continue;
        }
        const v = clamp((y - T[x]) / Math.max(h, 1), 0, 1);
        let m = Math.pow(v, 1.35) * 0.86 + clamp(slope * 0.5, -0.1, 0.22) * (1 - v * 0.5) - 0.16 * clamp(1 - (y - T[x]) / (1.6 * S), 0, 1);
        m = clamp(m + (grain() - 0.5) * 0.075, 0, 1);
        for (let k = 0; k < 3; k++) D[i + k] = o.hi[k] + (o.lo[k] - o.hi[k]) * m;
        D[i + 3] = 255 * (y > T[x] + 1 ? cov + (1 - cov) * o.sh : cov);
      }
    }
    c.putImageData(im, 0, 0);
    host.append(cv);
  }

  // ---------- гирлянда ----------

  function garland(svg) {
    const W = svg.parentNode.offsetWidth, spans = 4, per = 4, inset = 24, step = (W - inset * 2) / spans;
    const colors = ['#e9a95a', '#b98af0', '#f1e8ff', '#d678b8'], bulb = 'M-2.2 3.5C-5 6-4.6 10.5 0 15 4.6 10.5 5 6 2.2 3.5Z';
    let html = '', k = 0;
    for (let i = 0; i < spans; i++) {
      const x0 = inset + i * step, sag = i % 2 ? 8 : 11;
      html += `<path d="M${x0} 0Q${x0 + step / 2} ${sag * 2} ${x0 + step} 0" fill="none" stroke="#5a4a7c" stroke-width="1.3"/>`;
      for (let j = 0; j < per; j++, k++) {
        const t = (j + 0.5) / per, color = colors[k % 4];
        html += `<g transform="translate(${x0 + step * t} ${4 * (1 - t) * t * sag}) scale(.74)" class="bulb"><g style="rotate:${(0.5 - t) * -16}deg"><g class="lit" style="animation-delay:${-((k * 5) % 7) * 0.6}s"><circle cy="9" r="9" fill="${color}" opacity=".16"/><path d="${bulb}" fill="${color}"/></g><path d="M-1.9 6.2C-2.5 7.6-2.2 9-1.3 10.3" fill="none" stroke="#fff" stroke-width=".9" stroke-linecap="round" opacity=".5"/><rect x="-2.4" y="-.6" width="4.8" height="4.6" rx="1.2" fill="#5a4a7c"/></g><rect class="hit" x="-11" y="-3" width="22" height="26" fill="none"/></g>`;
      }
    }
    svg.innerHTML = html;

    // Провели мышью: лампочка звенит и качается, соседние чуть-чуть. Мышь ловит неподвижная рамка .hit,
    // поэтому качание не вызывает новых звонов. Окошко открылось под неподвижной мышью — тишина.
    const bulbs = [...svg.querySelectorAll('.bulb')];
    let mouse = null;
    const swing = (bulb, a) => {
      if (!bulb || still) return;
      const lamp = bulb.firstChild, tilt = parseFloat(lamp.style.rotate);
      lamp.animate([0, a, -0.66 * a, 0.36 * a, -0.15 * a, 0].map((d) => ({ rotate: tilt + d + 'deg' })), { duration: 1500, easing: 'ease-in-out' });
    };
    svg.addEventListener('pointerover', (e) => {
      const i = bulbs.indexOf(e.target.parentNode);
      if (i < 0 || e.buttons || !mouse || (e.clientX === mouse.x && e.clientY === mouse.y)) return;
      swing(bulbs[i], 24); swing(bulbs[i - 1], 9); swing(bulbs[i + 1], 9);
      Sound.play('bulb', { k: i, x: e.clientX });
    });
    addEventListener('pointermove', (e) => { mouse = { x: e.clientX, y: e.clientY }; }, { passive: true, capture: true });
  }

  // ---------- живой снимок ----------

  // Физика один в один с mywisp.uk, расстояния уменьшены вместе со снимком. Сам по себе он не двигается:
  // только тянется за курсором, а отпущенный возвращается на место.
  const PHOTO = 134 / 246;
  function photo(button) {
    const print = button.querySelector('.print'), BASE = -3, REACH = 120 * PHOTO;
    const S = { x: 0, y: 0, a: BASE }, V = { x: 0, y: 0, a: 0 };
    let hold = null, pulled = false, last = 0, frame = 0, chord = 0, note = 0, rang = 0, freed = 0;
    const limit = (v, m) => clamp(v, -m, m);
    const put = () => { print.style.transform = `translate(${S.x.toFixed(1)}px,${S.y.toFixed(1)}px) rotate(${S.a.toFixed(2)}deg)`; };

    function loop(t) {
      const k = clamp(t - last, 0, 32) / 16;
      last = t;
      V.x += (-0.05 * S.x - 0.19 * V.x) * k; V.y += (-0.05 * S.y - 0.19 * V.y) * k; V.a += (-0.045 * (S.a - BASE) - 0.19 * V.a) * k;
      S.x += V.x * k; S.y += V.y * k; S.a += V.a * k;
      const rest = Math.abs(S.x) + Math.abs(S.y) + Math.abs(S.a - BASE) < 0.03 && Math.abs(V.x) + Math.abs(V.y) + Math.abs(V.a) < 0.03;
      if (rest) Object.assign(S, { x: 0, y: 0, a: BASE });
      put();
      frame = rest ? 0 : requestAnimationFrame(loop);
    }

    // Каждый рывок в новую сторону — следующая нота, отпустили — аккорд, как на сайте.
    function ring(e) {
      const at = { x: e.clientX, y: e.clientY }, far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), now = performance.now(), h = hold;
      h.max = Math.max(h.max, far(at, h));
      let len = far(at, h.from);
      if (len >= h.len) { h.len = len; h.top = at; }
      else if (far(at, h.top) > 14 * PHOTO) { h.from = h.top; h.top = at; h.len = len = far(at, h.from); h.rung = false; h.since = now; }
      if (h.rung || len < 30 * PHOTO) return;
      h.rung = true; rang = now;
      Sound.play('tug', { c: chord, k: note++, x: at.x, v: clamp(len / PHOTO / Math.max(20, now - h.since) * 0.9, 0.6, 1) });
    }

    button.addEventListener('pointerenter', () => button.classList.add('aim'));
    button.addEventListener('pointerleave', () => button.classList.remove('aim'));
    button.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      cancelAnimationFrame(frame); frame = 0;
      hold = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), snow: true, max: 0, len: 0, rung: false, since: performance.now() };
      hold.from = hold.top = { x: e.clientX, y: e.clientY };
      if (hold.t - rang > 1200) note = 0;
      pulled = false;
      Object.assign(V, { x: 0, y: 0, a: 0 });
      button.setPointerCapture(e.pointerId);
    });
    button.addEventListener('pointermove', (e) => {
      if (e.pointerId !== hold?.id) return;
      if (!e.buttons) return drop(e); // кнопку отпустили за краем окошка
      const dx = e.clientX - hold.x, dy = e.clientY - hold.y, d = Math.hypot(dx, dy) || 1;
      if (d > 5) pulled = true;
      if (!pulled) return;
      ring(e);
      if (hold.snow && d > 45 * PHOTO) { hold.snow = false; shed(print); }
      // чем дальше тянешь, тем сильнее держит лента
      const far = REACH * (1 - Math.exp(-d / (REACH * 1.1))), rx = dx / d * far, ry = dy / d * far, now = performance.now(), k = 16 / Math.max(1, now - hold.t);
      const next = { x: rx * 0.55, y: ry * 0.55, a: BASE - Math.atan2(rx, print.offsetHeight * 0.9) * 180 / Math.PI * 1.15 };
      for (const i of ['x', 'y', 'a']) { V[i] = (next[i] - S[i]) * k; S[i] = next[i]; }
      hold.t = now;
      put();
    });
    const drop = (e) => {
      if (e.pointerId !== hold?.id) return;
      const far = hold.max / PHOTO, now = performance.now();
      if (far > 25) {
        const soon = now - freed < 700;
        Sound.play('loose', { c: chord++, n: soon || far <= 70 ? 3 : 4, v: soon ? 0.8 : 1, x: e.clientX });
        freed = now; note = 0;
      } else if (pulled) Sound.play('tap', { c: chord, x: e.clientX });
      hold = null;
      setTimeout(() => { pulled = false; }, 60); // нажатие приходит сразу после отпускания, дальше снимок снова кнопка
      V.x = limit(V.x, 9 * PHOTO); V.y = limit(V.y, 9 * PHOTO); V.a = limit(V.a, 6);
      last = performance.now();
      frame = requestAnimationFrame(loop);
    };
    button.addEventListener('pointerup', drop);
    button.addEventListener('pointercancel', drop);
    button.addEventListener('lostpointercapture', drop);
    // потянули за снимок: это не нажатие
    button.addEventListener('click', (e) => {
      if (pulled) { pulled = false; e.stopImmediatePropagation(); return; }
      button.classList.remove('aim');
      Sound.play('tap', { c: chord });
    }, true);
  }

  // Подключились: от огонька расходится розово-фиолетовая волна. Сам снимок неподвижен.
  let wave = 0;
  function burst(button) {
    if (still) return;
    cancelAnimationFrame(wave);
    const t0 = performance.now(), W = 3.4;
    const step = (now) => {
      const s = Math.max(0, now - t0) / 1000, fade = Math.exp(-W * s);
      const done = s > 2.6;
      button.style.setProperty('--light', done ? 0 : (1 - (1 + W * s) * fade).toFixed(3));
      button.style.setProperty('--rim', done ? 0 : Math.min(1, W * W * s * fade * 1.15).toFixed(3));
      if (!done) wave = requestAnimationFrame(step);
    };
    wave = requestAnimationFrame(step);
  }

  // потянули сильнее: снег со снимка осыпается, потом его наметает снова
  function shed(print) {
    const c = print.querySelector(':scope > .snowcap');
    if (!c?.offsetWidth || c.dataset.off || still) return;
    c.dataset.off = 1;
    Sound.play('snow');
    const calm = () => c.getAnimations().forEach((a) => a.cancel());
    calm();
    c.animate([{ transform: 'none', opacity: 1 }, { transform: 'scaleY(.1) translateY(8px)', opacity: 0 }], { duration: 380, easing: 'ease-in', fill: 'forwards' });
    for (let i = 0; i < 26; i++) {
      const b = document.createElement('i'), z = (2 + Math.random() * 5) * PHOTO;
      b.className = 'crumb';
      b.style.cssText = `left:${Math.random() * print.offsetWidth}px;top:${(Math.random() * 8 - 8) * PHOTO}px;width:${z}px;height:${z}px`;
      print.append(b);
      b.animate([{ transform: 'none', opacity: 0.95 }, { transform: `translate(${(Math.random() * 50 - 25) * PHOTO}px,${(90 + Math.random() * 190) * PHOTO}px)`, opacity: 0 }], { duration: 800 + Math.random() * 800, delay: Math.random() * 180, easing: 'cubic-bezier(.45,.05,.8,.6)', fill: 'both' }).onfinish = () => b.remove();
    }
    setTimeout(() => {
      calm();
      c.animate([{ transform: 'scaleY(0)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 3600, easing: 'ease-out' });
      setTimeout(() => { delete c.dataset.off; }, 1500); // намело половину — можно стряхивать снова
    }, 1800);
  }

  // ---------- снег ----------

  let frame = 0;
  function snow(canvas, on) {
    cancelAnimationFrame(frame); frame = 0;
    if (!on) return;
    const W = canvas.clientWidth, H = canvas.clientHeight, c = sized(canvas, W, H);
    const flakes = Array.from({ length: 58 }, () => { const z = Math.random() ** 2; return { x: Math.random() * W, y: Math.random() * H, r: 0.5 + z * 1.6, v: 9 + z * 24, a: 0.22 + Math.random() * 0.45 }; });
    const stars = Array.from({ length: 5 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 4 + Math.random() * 3.5, v: 12 + Math.random() * 8, a: 0.16 + Math.random() * 0.14, w: Math.random() * 6, s: (Math.random() - 0.5) * 0.7 }));
    let last = performance.now();
    const step = (now) => {
      if (!still) frame = requestAnimationFrame(step);
      if (now > last && now - last < 14) return; // на экранах 144–300 Гц чаще 60 раз в секунду рисовать незачем
      const dt = Math.min(0.1, (now - last) / 1000); // скорость снега не зависит от частоты экрана
      last = now;
      c.clearRect(0, 0, W, H);
      for (const f of [...flakes, ...stars]) {
        f.y += f.v * dt; if (f.y > H + 9) f.y = -9;
        f.x = (f.x + Math.sin(f.y / 40) * 9 * dt + W) % W;
      }
      for (const f of flakes) { c.fillStyle = `rgba(233,226,255,${f.a})`; c.beginPath(); c.arc(f.x, f.y, f.r, 0, 7); c.fill(); }
      for (const f of stars) {
        f.w += f.s * dt;
        c.save(); c.translate(f.x, f.y); c.rotate(f.w); c.strokeStyle = `rgba(233,226,255,${f.a})`; c.lineWidth = 0.8; c.lineCap = 'round'; c.beginPath();
        for (let i = 0; i < 6; i++) {
          c.moveTo(0, 0); c.lineTo(0, -f.r);
          for (const q of [0.45, 0.72]) { const b = f.r * (0.95 - q) * 0.62; c.moveTo(-b, -f.r * q - b); c.lineTo(0, -f.r * q); c.lineTo(b, -f.r * q - b); }
          c.rotate(Math.PI / 3);
        }
        c.stroke(); c.restore();
      }
    };
    step(last);
  }

  return { forest, cap, garland, photo, burst, snow, PHOTO, rng, noise, sized, clamp, row, still };
})();
