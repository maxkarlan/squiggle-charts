// Shared by the canvas and SVG halves: decides whether a shape is a chart line,
// and draws the squiggle that takes its place.
// Points are flat arrays, [x0, y0, x1, y1, ...], in CSS pixels unless noted.

(() => {
  if (globalThis.__squiggle) return;

  const MIN_POINTS = 5;
  const MIN_SPAN = 60;

  // Finds the chart line in a path. `subs` is a list of subpaths, `scale` is
  // how many path units make one CSS pixel. Returns { pts, area } or null.
  function findLine(subs, scale = 1) {
    const used = subs.filter((s) => s.length >= 4);
    if (!used.length) return null;
    const p = used.length === 1 ? used[0] : [].concat(...used);
    const n = p.length / 2;
    // Grid lines and tick marks are many two-point subpaths.
    if (n < MIN_POINTS || (used.length > 1 && n / used.length < 3)) return null;

    const eps = 0.01 * scale;
    let dir = 0;
    let k = 1;
    for (; k < n; k++) {
      const dx = p[2 * k] - p[2 * k - 2];
      if (Math.abs(dx) <= eps) continue;
      if (!dir) dir = Math.sign(dx);
      else if (Math.sign(dx) !== dir) break;
    }
    if (!dir) return null;

    // Whatever comes after the left-to-right run must be an area's flat base.
    let area = false;
    let from = 0;
    let to = k;
    if (k < n) {
      const base = p[2 * k + 1];
      let last = n;
      if (Math.abs(p[2 * n - 2] - p[0]) <= eps && Math.abs(p[2 * n - 1] - p[1]) <= eps) last--;
      for (let i = k; i < last; i++) if (Math.abs(p[2 * i + 1] - base) > scale) return null;
      area = true;
      while (to > 2 && Math.abs(p[2 * to - 2] - p[2 * to - 4]) <= eps && Math.abs(p[2 * to - 1] - base) <= scale) to--;
    } else if (Math.abs(p[2] - p[0]) <= eps && Math.abs(p[2 * n - 2] - p[2 * n - 4]) <= eps &&
               Math.abs(p[1] - p[2 * n - 1]) <= scale) {
      area = true;
      from = 1;
      to = n - 1;
    }
    if (to - from < MIN_POINTS) return null;

    let pts = p.slice(2 * from, 2 * to);
    if (scale !== 1) pts = pts.map((v) => v / scale);
    if (dir < 0) {
      const r = [];
      for (let i = pts.length - 2; i >= 0; i -= 2) r.push(pts[i], pts[i + 1]);
      pts = r;
    }
    return isChartLike(pts) ? { pts, area } : null;
  }

  function isChartLike(pts) {
    const n = pts.length / 2;
    if (!(pts[2 * n - 2] - pts[0] >= MIN_SPAN)) return false;
    let lo = Infinity;
    let hi = -Infinity;
    const levels = new Set();
    for (let i = 1; i < pts.length; i += 2) {
      const y = pts[i];
      if (!Number.isFinite(y) || !Number.isFinite(pts[i - 1])) return false;
      if (y < lo) lo = y;
      if (y > hi) hi = y;
      if (levels.size < 4) levels.add(Math.round(y * 2));
    }
    return hi - lo >= 3 && levels.size >= 4;
  }

  // Reads candlesticks out of a pile of boxes { x, y, w, h, c } listed in the
  // order they were drawn. Returns { pts, candles, used }: the line through the
  // closing prices, each candle's { x, top, bottom, up }, and which boxes made
  // them. Returns null when the boxes are something else, such as volume bars.
  function findCandles(boxes) {
    if (boxes.length < 10) return null;
    const all = boxes.map((b, i) => i);
    const floating = withoutBars(boxes, all);
    // Neighbouring candles can touch, and so can the four strips of one candle's
    // border. Try the strictest grouping first.
    const joins = [
      () => false,
      (gap, w, colW) => gap < 0.01 && Math.min(w, colW) < Math.max(w, colW) * 0.6,
      (gap) => gap < 0.01
    ];
    for (const set of floating.length < all.length ? [floating, all] : [all]) {
      for (const join of joins) {
        const found = readCandles(boxes, set, join);
        if (found) return found;
      }
    }
    return null;
  }

  // Drops volume bars, which all stand on the lowest line, and grid lines, which
  // all start and end together.
  function withoutBars(boxes, ids) {
    const count = new Map();
    const add = (key) => count.set(key, (count.get(key) || 0) + 1);
    const bottom = (b) => Math.round(b.y + b.h);
    let floor = -Infinity;
    for (const i of ids) floor = Math.max(floor, bottom(boxes[i]));
    for (const i of ids) add(`${Math.round(boxes[i].y)},${bottom(boxes[i])}`);
    const onFloor = ids.filter((i) => floor - bottom(boxes[i]) <= 1).length >= 8;
    return ids.filter((i) => {
      const b = boxes[i];
      if (onFloor && floor - bottom(b) <= 1) return false;
      return !(b.h > 40 && count.get(`${Math.round(b.y)},${bottom(b)}`) >= 4);
    });
  }

  function readCandles(rects, ids, joins) {
    if (ids.length < 10) return null;
    const cols = [];
    const order = ids.slice().sort((a, b) => rects[a].x - rects[b].x || a - b);
    for (const i of order) {
      const r = rects[i];
      const col = cols[cols.length - 1];
      if (col && (r.x < col.right - 0.01 || joins(r.x - col.right, r.w, col.right - col.x))) {
        col.right = Math.max(col.right, r.x + r.w);
        col.ids.push(i);
      } else {
        cols.push({ x: r.x, right: r.x + r.w, ids: [i] });
      }
    }
    const n = cols.length;
    if (n < 10 || ids.length / n > 14) return null;
    if (cols[n - 1].right - cols[0].x < MIN_SPAN) return null;

    // Bodies are drawn after wicks and are the widest part of a candle.
    const body = cols.map((col) => {
      const wide = (col.right - col.x) / 2;
      let best = -1;
      let high = Infinity;
      let low = -Infinity;
      for (const i of col.ids) {
        const r = rects[i];
        if (r.w >= wide && i > best) best = i;
        high = Math.min(high, r.high ?? r.y);
        low = Math.max(low, r.low ?? r.y + r.h);
      }
      const r = rects[best < 0 ? col.ids[0] : best];
      return { x: (col.x + col.right) / 2, top: r.y, bottom: r.y + r.h, c: r.c, high, low };
    });

    const gaps = body.slice(1).map((b, i) => b.x - body[i].x);
    const mid = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
    if (gaps.filter((g) => Math.abs(g - mid) <= mid * 0.5 + 1).length < gaps.length * 0.7) return null;

    // Bars on a shared base are a histogram. Candles float.
    const commonest = (edge) => {
      const seen = new Map();
      let most = 0;
      for (const b of body) {
        const key = Math.round(b[edge]);
        const count = (seen.get(key) || 0) + 1;
        seen.set(key, count);
        if (count > most) most = count;
      }
      return most / n;
    };
    if (commonest('top') > 0.5 || commonest('bottom') > 0.5) return null;

    let lo = Infinity;
    let hi = -Infinity;
    for (const b of body) {
      lo = Math.min(lo, b.top);
      hi = Math.max(hi, b.bottom);
    }
    if (hi - lo < 3) return null;

    // Which colour means "up" differs by site. A candle opens about where the
    // one before closed, so the reading with the smaller jumps is the right one.
    const first = body[0].c;
    const read = (firstIsUp) => {
      let jumps = 0;
      const pts = [];
      const candles = [];
      let close = null;
      for (const b of body) {
        const up = (b.c === first) === firstIsUp;
        if (close !== null) jumps += Math.abs((up ? b.bottom : b.top) - close);
        close = up ? b.top : b.bottom;
        pts.push(b.x, close);
        candles.push({ x: b.x, top: b.high, bottom: b.low, up });
      }
      return { pts, candles, jumps };
    };
    const a = read(true);
    const b = read(false);
    const best = a.jumps <= b.jumps ? a : b;
    if (best.jumps / (n - 1) > (hi - lo) * 0.25) return null;
    return isChartLike(best.pts) ? { pts: best.pts, candles: best.candles, used: new Set(ids) } : null;
  }

  // ---- The Chromie Squiggle ----
  // The drawing below follows Snowfro's Chromie Squiggle script (Art Blocks #0):
  // the same traits read from the same bytes of a 32-byte hash, the same discs,
  // sizes, colours and order. Only the heights differ: they come from the chart.
  // `H` stands for the height of the original artwork, whose line is H/13 thick.

  const DISC = 13;
  const TYPES = {
    normal: { slinky: false, pipe: false, bold: false, ribbed: false, hyper: false },
    slinky: { slinky: true, pipe: false, bold: false, ribbed: false, hyper: false },
    fuzzy: { slinky: false, pipe: true, bold: false, ribbed: false, hyper: false },
    ribbed: { slinky: false, pipe: false, bold: false, ribbed: true, hyper: false },
    bold: { slinky: false, pipe: false, bold: true, ribbed: false, hyper: false },
    pipe: { slinky: true, pipe: true, bold: false, ribbed: false, hyper: false },
    hyper: { slinky: false, pipe: false, bold: false, ribbed: false, hyper: true }
  };

  // 32 bytes from any text, always the same for the same text.
  function bytesFor(text) {
    let a = 2166136261;
    for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    const out = [];
    for (let i = 0; i < 32; i++) {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      out.push(((t ^ (t >>> 14)) >>> 0) & 255);
    }
    return out;
  }

  // Moves the bytes that decide the type to the right side of their thresholds.
  function forceType(bytes, type) {
    const want = TYPES[type];
    if (!want) return bytes;
    const out = bytes.slice();
    const set = (i, limit, below) => {
      if (out[i] < limit !== below) out[i] = below ? out[i] % limit : limit + (out[i] % (256 - limit));
    };
    set(31, 35, want.slinky);
    set(22, 32, want.pipe);
    set(23, 15, want.bold);
    set(24, 30, want.ribbed);
    set(28, 3, want.hyper);
    return out;
  }

  const map = (v, a, b, c, d) => c + ((v - a) / (b - a)) * (d - c);

  function traitsOf(bytes) {
    const slinky = bytes[31] < 35;
    const pipe = bytes[22] < 32;
    return {
      slinky,
      pipe,
      bold: bytes[23] < 15,
      ribbed: bytes[24] < 30,
      fuzzy: pipe && !slinky,
      start: bytes[29],
      reverse: bytes[30] < 128,
      spread: bytes[28] < 3 ? 0.5 : map(bytes[28], 0, 255, 5, 50),
      segments: map(bytes[26], 0, 255, 12, 20),
      every: Math.floor(map(bytes[24], 0, 230, 3, 20)),
      grey: bytes[25],
      seed: parseInt(bytes.slice(0, 7).map((v) => v.toString(16).padStart(2, '0')).join(''), 16),
      steps: slinky ? 50 : pipe ? 1000 : 200
    };
  }

  const spline = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t +
    (3 * b - a - 3 * c + d) * t * t * t);

  // Evenly spaced heights along a chart line, each the most telling one nearby.
  function heights(pts, gap) {
    const n = pts.length / 2;
    const x0 = pts[0];
    const count = Math.max(3, Math.round((pts[2 * n - 2] - x0) / gap));
    const dx = (pts[2 * n - 2] - x0) / count;
    const ys = [];
    let near = 0; // first point in reach of this height
    let far = 0; // first point in reach of its neighbours
    for (let k = 0; k <= count; k++) {
      const x = x0 + k * dx;
      while (far < n - 1 && pts[2 * far] < x - 1.5 * dx) far++;
      while (near < n - 1 && pts[2 * near] < x - 0.5 * dx) near++;
      let sum = 0;
      let seen = 0;
      for (let i = far; i < n && pts[2 * i] <= x + 1.5 * dx; i++) {
        sum += pts[2 * i + 1];
        seen++;
      }
      let y = null;
      let most = -1;
      for (let i = near; i < n && pts[2 * i] <= x + 0.5 * dx; i++) {
        const off = Math.abs(pts[2 * i + 1] - sum / seen);
        if (off > most) {
          most = off;
          y = pts[2 * i + 1];
        }
      }
      if (y === null) {
        const i = pts[2 * near] >= x && near > 0 ? near : Math.min(n - 1, near + 1);
        const f = (x - pts[2 * i - 2]) / Math.max(1e-6, pts[2 * i] - pts[2 * i - 2]);
        y = pts[2 * i - 1] + (pts[2 * i + 1] - pts[2 * i - 1]) * Math.min(1, Math.max(0, f));
      }
      ys.push(y);
    }
    ys[0] = pts[1];
    ys[count] = pts[2 * n - 1];
    // The curve starts at the second height and stops at the last but one.
    return { x0: x0 - dx, dx, ys: [2 * ys[0] - ys[1], ...ys, 2 * ys[count] - ys[count - 1]] };
  }

  // Heights that swing between the highs and lows of candles, in the order each
  // was reached: a rising candle is taken to dip first, a falling one to rise.
  function swings(candles, close, gap) {
    const n = candles.length;
    const space = (candles[n - 1].x - candles[0].x) / (n - 1);
    const each = Math.max(1, Math.ceil((2 * gap) / space - 0.1)); // candles per swing
    const dx = (each * space) / 2;
    const ys = [];
    for (let i = 0; i < n; i += each) {
      const group = candles.slice(i, i + each);
      let hi = 0;
      let lo = 0;
      group.forEach((c, j) => {
        if (c.top < group[hi].top) hi = j;
        if (c.bottom > group[lo].bottom) lo = j;
      });
      const pair = [group[hi].top, group[lo].bottom];
      ys.push(...(hi < lo || (hi === lo && !group[hi].up) ? pair : pair.reverse()));
    }
    // Finish on the latest price.
    ys[ys.length - 1] = close;
    const last = ys.length - 1;
    return {
      x0: candles[0].x - space / 2 - dx / 2,
      dx,
      ys: [2 * ys[0] - ys[1], ...ys, 2 * ys[last] - ys[last - 1]]
    };
  }

  // Lists the discs through `ys`, in drawing order. In `fit` mode the discs are
  // as dense per length of line as they are on average in the original, whose
  // heights swing much more than most charts, and discs too close together to
  // tell apart are skipped. Without it, every disc of the original is listed.
  // Each disc is { shape, fill, stroke, turn, c, alpha }, where `turn` is its
  // place on the colour wheel, or null when `c` is its fixed colour.
  function discs({ x0, dx, ys }, H, tr, fit) {
    const list = [];
    const disc = (x, y, size) => {
      // Four curves rather than an arc, as p5.js draws its circles.
      const shape = new Shape();
      const r = size / 2;
      const b = r * 0.5522847498;
      moveTo.call(shape, x - r, y);
      bezierCurveTo.call(shape, x - r, y - b, x - b, y - r, x, y - r);
      bezierCurveTo.call(shape, x + b, y - r, x + r, y - b, x + r, y);
      bezierCurveTo.call(shape, x + r, y + b, x + b, y + r, x, y + r);
      bezierCurveTo.call(shape, x - b, y + r, x - r, y + b, x - r, y);
      closePath.call(shape);
      return shape;
    };
    const add = (x, y, size, fill, stroke, turn, c, alpha = 1) => {
      list.push({ shape: disc(x, y, size), fill, stroke, turn, c, alpha });
    };
    const grey = `rgb(${tr.grey} ${tr.grey} ${tr.grey})`;
    const usual = 0.2 * H; // average length of one segment of an original

    let count = 0;
    for (let j = 0; j + 3 < ys.length; j++) {
      let steps = tr.steps;
      let stride = 1;
      if (fit) {
        const length = Math.hypot(dx, ys[j + 2] - ys[j + 1]);
        steps = Math.max(6, Math.round((tr.steps * length) / usual));
        if (tr.fuzzy) stride = 4;
        else if (!tr.slinky && (tr.bold || !tr.ribbed)) stride = Math.max(1, Math.floor(steps / length));
      }
      let seed = tr.seed;
      const rnd = () => {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        return ((seed < 0 ? ~seed + 1 : seed) % 1000) / 1000;
      };
      const alpha = 1 - (1 - 20 / 255) ** stride;
      for (let i = 0; i <= steps; i += stride) {
        const t = i / steps;
        const x = x0 + dx * (j + 1 + t);
        const y = spline(ys[j], ys[j + 1], ys[j + 2], ys[j + 3], t);
        const turn = (count + i) / tr.spread + tr.start;
        const end = i === 0 || i === steps - 1;
        if (tr.fuzzy) {
          const ox = (rnd() * H) / 10;
          const oy = (rnd() * H) / 10;
          if (Math.hypot(ox, oy) >= H / 11.5) continue;
          // The original's fuzz falls below and right of its curve. On a chart, centre it.
          const shift = fit ? 0.042 * H : 0;
          add(x + ox - shift, y + oy - shift, map(rnd(), 0, 1, H / 160, H / 16), true, false, turn, null, alpha);
        } else if (tr.slinky) {
          if (tr.pipe) add(x, y, H / 7, end, true, null, '#000');
          add(x, y, H / DISC, end, true, turn, null);
        } else {
          add(x, y, tr.bold ? H / 5 : H / DISC, true, false, turn, null);
          if (tr.ribbed && !tr.bold && (i % tr.every === 0 || end)) add(x, y, H / 12, true, false, null, grey);
        }
      }
      count += steps + 1;
    }
    return list;
  }

  // Draws listed discs. `index` is how far the colours have moved, as in the
  // original, where a moving squiggle adds its speed to it on every frame.
  function drawDiscs(ctx, list, H, tr, index = 0) {
    const { stroke, fill } = native(ctx);
    ctx.lineWidth = H / 1200;
    for (const d of list) {
      let c = d.c;
      if (d.turn !== null) {
        const turn = (d.turn + index) % 255;
        const hue = (((tr.reverse ? 255 - turn : turn) / 255) * 360).toFixed(1);
        c = d.alpha === 1 ? `hsl(${hue} 100% 50%)` : `hsl(${hue} 100% 50% / ${d.alpha})`;
      }
      if (d.fill) {
        ctx.fillStyle = c;
        fill.call(ctx, d.shape);
      }
      if (d.stroke) {
        ctx.strokeStyle = c;
        stroke.call(ctx, d.shape);
      }
    }
  }

  // Line thickness for a chart, in CSS pixels.
  const thickness = (chartHeight, span) => Math.max(2.5, Math.min(16, chartHeight * 0.045, span * 0.045));

  // Works out the squiggle for a line { pts, candles }, ready to draw.
  function build({ pts, candles }, thick, bytes) {
    const tr = traitsOf(bytes);
    const H = thick * DISC;
    // Same spacing as the original, except that Slinky and Pipe need room
    // between their solid discs for the coils to show on a gentle line.
    const gap = ((0.75 * H) / tr.segments) * (tr.slinky ? 2.6 : 1);
    const along = candles && !globalThis.__squiggleCloses
      ? swings(candles, pts[pts.length - 1], gap)
      : heights(pts, gap);
    return { list: discs(along, H, tr, true), H, tr };
  }

  // Draws a built squiggle. `k` is canvas pixels per CSS pixel, and (ox, oy) is
  // the CSS position of the canvas's top left corner.
  function render(ctx, { list, H, tr }, k, index = 0, ox = 0, oy = 0) {
    const o = native(ctx);
    o.save.call(ctx);
    o.setTransform.call(ctx, k, 0, 0, k, -ox * k, -oy * k);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = 'transparent';
    o.setLineDash.call(ctx, []);
    drawDiscs(ctx, list, H, tr, index);
    o.restore.call(ctx);
  }

  // Every chart gets a hash of its own, the same one each time a page loads.
  const names = new WeakMap();
  let charts = 0;
  let page = location.hostname + location.pathname;
  try {
    page = top.location.hostname + top.location.pathname;
  } catch {
    page = document.referrer || page;
  }
  function hashFor(chart, line) {
    if (!names.has(chart)) names.set(chart, charts++);
    return forceType(bytesFor(`${page}#${names.get(chart)}.${line}`), globalThis.__squiggleStyle);
  }

  // The same shape again, from the calls that made it.
  const make = Object.getOwnPropertyDescriptors(Path2D.prototype);
  function replay(calls) {
    const shape = new Shape();
    for (const [name, args] of calls) make[name].value.apply(shape, args);
    return shape;
  }

  // The browser's own methods, kept before canvas.js wraps them.
  const own = (Type) => {
    const kept = {};
    if (Type) for (const m of ['save', 'restore', 'setTransform', 'setLineDash', 'stroke', 'fill', 'fillRect',
      'strokeRect', 'clearRect', 'beginPath', 'rect', 'clip']) kept[m] = Type.prototype[m];
    return kept;
  };
  const Shape = globalThis.Path2D;
  const Offscreen = globalThis.OffscreenCanvasRenderingContext2D;
  const onscreen = own(globalThis.CanvasRenderingContext2D);
  const offscreen = own(Offscreen);
  const native = (ctx) => (Offscreen && ctx instanceof Offscreen ? offscreen : onscreen);
  const { moveTo, lineTo, bezierCurveTo, closePath } = Shape.prototype;

  // A shape with straight edges from subpaths. A subpath marked `closed` is closed.
  function outline(subs) {
    const shape = new Shape();
    for (const s of subs) {
      moveTo.call(shape, s[0], s[1]);
      for (let i = 2; i < s.length; i += 2) lineTo.call(shape, s[i], s[i + 1]);
      if (s.closed) closePath.call(shape);
    }
    return shape;
  }

  // Reads the corner points out of SVG path data. Curves count as their ends.
  function parsePath(d) {
    const subs = [];
    let sub = null;
    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;
    const size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
    for (const [, letter, rest] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
      const cmd = letter.toUpperCase();
      const rel = letter !== cmd;
      if (cmd === 'Z') {
        x = startX;
        y = startY;
        sub = null;
        continue;
      }
      // Arc flags may be run together ("0 01"), so arcs are not read. No chart line uses them.
      if (cmd === 'A') return null;
      const nums = (rest.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);
      const step = size[cmd];
      for (let i = 0; i + step <= nums.length; i += step) {
        if (cmd === 'H') x = (rel ? x : 0) + nums[i];
        else if (cmd === 'V') y = (rel ? y : 0) + nums[i];
        else {
          x = (rel ? x : 0) + nums[i + step - 2];
          y = (rel ? y : 0) + nums[i + step - 1];
        }
        if (cmd === 'M' && i === 0) {
          startX = x;
          startY = y;
          subs.push((sub = [x, y]));
        } else {
          if (!sub) subs.push((sub = [startX, startY]));
          sub.push(x, y);
        }
      }
    }
    return subs;
  }

  Object.defineProperty(globalThis, '__squiggle', {
    value: {
      findLine, findCandles, thickness, build, render, discs, drawDiscs, traitsOf, hashFor, bytesFor, forceType, native,
      outline, replay, parsePath
    }
  });
})();
