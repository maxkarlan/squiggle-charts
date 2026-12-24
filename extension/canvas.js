// Canvas charts (TradingView, Chart.js, uPlot and so on). Watches what a page
// draws and, when a stroke or a run of rectangles is a chart line or a set of
// candles, draws a squiggle in its place. Everything else goes straight through.

(() => {
  const S = globalThis.__squiggle;
  if (!S || S.canvas) return;
  S.canvas = true;

  const protos = [CanvasRenderingContext2D.prototype];
  if (globalThis.OffscreenCanvasRenderingContext2D) protos.push(OffscreenCanvasRenderingContext2D.prototype);
  const NativePath2D = globalThis.Path2D;

  const newPath = () => ({ subs: [], other: false, m: null });
  const paths = new WeakMap(); // Path2D -> path
  const contexts = new WeakMap(); // context -> record
  const contextOf = new WeakMap(); // canvas -> context

  function rec(ctx) {
    let r = contexts.get(ctx);
    if (!r) {
      r = {
        path: newPath(),
        rects: [], // held back until we know whether they are candles
        pending: false,
        candles: false, // a candle squiggle was drawn during this redraw
        filled: '', // the area just replaced, whose outline is still to come
        lines: 0, // squiggles drawn during this redraw
        misses: 0,
        missedAt: 0,
        ratio: 1,
        ratioAt: -Infinity
      };
      contexts.set(ctx, r);
      contextOf.set(ctx.canvas, ctx);
    }
    return r;
  }

  // Charts redraw in one go, so "this redraw" ends when the page's code yields.
  function endOfRedraw(ctx, r) {
    if (r.pending) return;
    r.pending = true;
    queueMicrotask(() => {
      r.pending = false;
      flush(ctx);
      r.candles = false;
      r.filled = '';
      r.lines = 0;
    });
  }

  // Canvas pixels per CSS pixel. Measuring can force layout, so not every time.
  function ratio(ctx, r) {
    const now = performance.now();
    if (now - r.ratioAt > 1000) {
      r.ratioAt = now;
      const shown = ctx.canvas.clientWidth;
      r.ratio = shown ? ctx.canvas.width / shown : globalThis.devicePixelRatio || 1;
    }
    return r.ratio || 1;
  }

  function draw(ctx, pts, k) {
    const t = S.thickness(ctx.canvas.height / k, pts[pts.length - 2] - pts[0]);
    S.paint(ctx, pts, t, k, S.hashFor(ctx.canvas, rec(ctx).lines++));
  }

  // ---- Lines and areas ----

  function inPixels(ctx, path) {
    const m = path.m || ctx.getTransform();
    if (m.isIdentity) return path.subs;
    return path.subs.map((s) => {
      const out = new Array(s.length);
      for (let i = 0; i < s.length; i += 2) {
        out[i] = m.a * s[i] + m.c * s[i + 1] + m.e;
        out[i + 1] = m.b * s[i] + m.d * s[i + 1] + m.f;
      }
      return out;
    });
  }

  const faint = (style) => {
    const m = typeof style === 'string' && /^rgba\(.*,\s*([\d.]+)\)$/.exec(style);
    return !!m && +m[1] < 0.15;
  };

  // True when a squiggle now stands in for what the page was about to draw.
  function replace(ctx, shape, filling) {
    const r = rec(ctx);
    const path = shape instanceof NativePath2D ? paths.get(shape) : r.path;
    // Lines drawn over candles are indicators. Leave them thin.
    if (!path || path.other || r.candles) return false;
    let size = 0;
    for (const s of path.subs) size += s.length;
    if (size < 10 || ctx.globalAlpha < 0.15 || ctx.globalCompositeOperation === 'destination-out') return false;
    if (!filling && (faint(ctx.strokeStyle) || ctx.getLineDash().length)) return false;

    const k = ratio(ctx, r);
    const found = S.findLine(inPixels(ctx, path), k);
    if (!found || (filling && !found.area)) return false;
    const { pts } = found;
    // An area and its outline are one line, so draw it once.
    const ends = [pts[0], pts[pts.length - 2]].map(Math.round).join();
    if (filling || r.filled !== ends) draw(ctx, pts, k);
    r.filled = filling ? ends : '';
    endOfRedraw(ctx, r);
    return true;
  }

  // ---- Candles ----

  function flush(ctx) {
    const r = contexts.get(ctx);
    if (!r || !r.rects.length) return;
    const rects = r.rects;
    r.rects = [];

    if (rects.length >= 10) {
      const k = ratio(ctx, r);
      const m = ctx.getTransform();
      const pts = !m.b && !m.c && m.a > 0 && m.d > 0 && S.findCandles(rects.map((q) => ({
        x: (m.a * Math.min(q.x, q.x + q.w) + m.e) / k,
        y: (m.d * Math.min(q.y, q.y + q.h) + m.f) / k,
        w: (m.a * Math.abs(q.w)) / k,
        h: (m.d * Math.abs(q.h)) / k,
        c: q.c
      })));
      if (pts) {
        r.misses = 0;
        r.candles = true;
        endOfRedraw(ctx, r);
        draw(ctx, pts, k);
        return;
      }
      r.misses++;
      r.missedAt = performance.now();
    }

    const { fillStyle, globalAlpha, globalCompositeOperation } = ctx;
    const { fillRect } = S.native(ctx);
    for (const q of rects) {
      ctx.fillStyle = q.c;
      ctx.globalAlpha = q.a;
      ctx.globalCompositeOperation = q.o;
      fillRect.call(ctx, q.x, q.y, q.w, q.h);
    }
    ctx.fillStyle = fillStyle;
    ctx.globalAlpha = globalAlpha;
    ctx.globalCompositeOperation = globalCompositeOperation;
  }

  // Animations that draw lots of rectangles and never a candle are left alone.
  function busy(r) {
    if (r.misses < 40) return false;
    if (performance.now() - r.missedAt > 1000) r.misses = 0;
    return r.misses >= 40;
  }

  function hold(ctx, x, y, w, h) {
    const r = rec(ctx);
    if (!(Math.abs(w) <= 120) || !Number.isFinite(x + y + h) || r.rects.length > 20000 || busy(r)) return false;
    const c = ctx.fillStyle;
    if (typeof c !== 'string' || ctx.shadowBlur) return false;
    r.rects.push({ x, y, w, h, c, a: ctx.globalAlpha, o: ctx.globalCompositeOperation });
    endOfRedraw(ctx, r);
    return true;
  }

  // ---- Hooks ----

  function follow(proto, get) {
    const wrap = (name, record) => {
      const original = proto[name];
      if (!original) return;
      proto[name] = function (...args) {
        record(get(this), args, this);
        return original.apply(this, args);
      };
    };
    const add = (path, x, y) => {
      if (path.subs.length) path.subs[path.subs.length - 1].push(+x, +y);
      else path.subs.push([+x, +y]);
    };
    wrap('moveTo', (path, a, self) => {
      if (!path.m && self.getTransform) path.m = self.getTransform();
      path.subs.push([+a[0], +a[1]]);
    });
    wrap('lineTo', (path, a) => add(path, a[0], a[1]));
    wrap('quadraticCurveTo', (path, a) => add(path, a[2], a[3]));
    wrap('bezierCurveTo', (path, a) => add(path, a[4], a[5]));
    for (const name of ['arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'addPath']) {
      wrap(name, (path) => { path.other = true; });
    }
  }

  for (const proto of protos) {
    follow(proto, (ctx) => rec(ctx).path);

    const { beginPath, fillRect, stroke, fill, drawImage } = proto;
    proto.beginPath = function () {
      rec(this).path = newPath();
      return beginPath.call(this);
    };
    proto.fillRect = function (x, y, w, h) {
      if (arguments.length === 4 && hold(this, +x, +y, +w, +h)) return;
      flush(this);
      return fillRect.apply(this, arguments);
    };
    proto.stroke = function (shape) {
      flush(this);
      if (!replace(this, shape, false)) return stroke.apply(this, arguments);
    };
    proto.fill = function (shape) {
      flush(this);
      if (!replace(this, shape, true)) return fill.apply(this, arguments);
    };
    proto.drawImage = function (image) {
      flush(this);
      if (contextOf.has(image)) flush(contextOf.get(image));
      return drawImage.apply(this, arguments);
    };

    // Held rectangles must land before anything that changes how, or on top of
    // what, they are drawn.
    for (const name of ['save', 'restore', 'scale', 'rotate', 'translate', 'transform', 'setTransform',
      'resetTransform', 'reset', 'clip', 'clearRect', 'strokeRect', 'fillText', 'strokeText', 'putImageData',
      'getImageData']) {
      const original = proto[name];
      if (!original) continue;
      proto[name] = function () {
        flush(this);
        return original.apply(this, arguments);
      };
    }
  }

  for (const name of ['toDataURL', 'toBlob']) {
    const original = HTMLCanvasElement.prototype[name];
    HTMLCanvasElement.prototype[name] = function () {
      if (contextOf.has(this)) flush(contextOf.get(this));
      return original.apply(this, arguments);
    };
  }

  follow(NativePath2D.prototype, (shape) => {
    let path = paths.get(shape);
    if (!path) paths.set(shape, (path = newPath()));
    return path;
  });
  globalThis.Path2D = new Proxy(NativePath2D, {
    construct(target, args, newTarget) {
      const made = Reflect.construct(target, args, newTarget);
      const [from] = args;
      if (typeof from === 'string') {
        const subs = S.parsePath(from);
        paths.set(made, { subs: subs || [], other: !subs, m: null });
      } else if (from && paths.has(from)) {
        const src = paths.get(from);
        paths.set(made, { subs: src.subs.map((s) => s.slice()), other: src.other, m: null });
      }
      return made;
    }
  });
})();
