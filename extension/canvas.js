// Canvas charts (TradingView, Chart.js, uPlot and so on). Watches what a page
// draws and, when a stroke or a run of rectangles is a chart line or a set of
// candles, puts a squiggle in its place. Everything else goes straight through.
// The squiggle sits on a layer of its own just above the chart's canvas, so that
// it can move without the page having to redraw its chart.

(() => {
  const S = globalThis.__squiggle;
  if (!S || S.canvas) return;
  S.canvas = true;

  const protos = [CanvasRenderingContext2D.prototype];
  if (globalThis.OffscreenCanvasRenderingContext2D) protos.push(OffscreenCanvasRenderingContext2D.prototype);
  const NativePath2D = globalThis.Path2D;

  const newPath = () => ({ subs: [], other: false, curved: false, m: null, calls: [] });
  const paths = new WeakMap(); // Path2D -> path
  const contexts = new WeakMap(); // context -> record
  const contextOf = new WeakMap(); // canvas -> context
  const MARK = 'data-squiggle';

  function rec(ctx) {
    let r = contexts.get(ctx);
    if (!r) {
      r = {
        path: newPath(),
        held: [], // marks held back until we know whether they are candles
        boxes: 0,
        pending: false,
        cleared: false, // the page wiped the canvas during this redraw
        candles: false, // a candle squiggle was drawn during this redraw
        filled: '', // the area just replaced, whose outline is still to come
        lines: 0, // squiggles found during this redraw
        drawn: [], // those that go on the layer
        layer: null,
        clip: null, // [left, top, right, bottom] in canvas pixels
        clipped: false, // the page clipped since its last save()
        stack: [],
        text: new Set(),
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
      flush(ctx);
      if (r.drawn.length || (r.cleared && r.layer)) showLayer(ctx, r);
      r.pending = false;
      r.cleared = false;
      r.candles = false;
      r.filled = '';
      r.lines = 0;
      r.drawn = [];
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

  // ---- The squiggle's layer ----

  function draw(ctx, line, k) {
    const r = rec(ctx);
    const { pts } = line;
    const t = S.thickness(ctx.canvas.height / k, pts[pts.length - 2] - pts[0]);
    const built = S.build(line, t, S.hashFor(ctx.canvas, r.lines++));
    // A canvas that isn't on the page is copied from, so the squiggle must be in it.
    if (ctx.canvas.isConnected && ctx.canvas.clientWidth) {
      r.drawn.push({ built, k, clip: r.clip });
      endOfRedraw(ctx, r);
    } else {
      S.render(ctx, built, k);
    }
  }

  function showLayer(ctx, r) {
    const { canvas } = ctx;
    if (!r.layer) {
      const over = document.createElement('canvas');
      over.setAttribute(MARK, '');
      over.setAttribute('aria-hidden', 'true');
      const pen = over.getContext('2d');
      const place = () => {
        if (!canvas.isConnected) {
          over.remove();
          return;
        }
        if (canvas.nextSibling !== over) canvas.after(over);
        const css = getComputedStyle(canvas);
        over.style.cssText = `position:absolute;margin:0;padding:0;border:0;max-width:none;max-height:none;pointer-events:none;
          left:${canvas.offsetLeft + canvas.clientLeft}px;top:${canvas.offsetTop + canvas.clientTop}px;
          width:${canvas.clientWidth}px;height:${canvas.clientHeight}px;z-index:${css.zIndex};
          transform:${css.transform};visibility:${css.visibility};display:${canvas.clientWidth ? 'block' : 'none'}`;
      };
      const paint = (index) => {
        const o = S.native(pen);
        o.clearRect.call(pen, 0, 0, over.width, over.height);
        for (const { built, k, clip } of r.layer.drawn) {
          o.save.call(pen);
          if (clip) {
            o.beginPath.call(pen);
            o.rect.call(pen, clip[0], clip[1], clip[2] - clip[0], clip[3] - clip[1]);
            o.clip.call(pen);
          }
          S.render(pen, built, k, index);
          o.restore.call(pen);
        }
      };
      r.layer = { over, drawn: [], place, paint };
      new ResizeObserver(place).observe(canvas);
    }
    const { layer } = r;
    layer.drawn = r.drawn;
    const moved = layer.over.width !== canvas.width || layer.over.height !== canvas.height;
    if (moved) {
      layer.over.width = canvas.width;
      layer.over.height = canvas.height;
    }
    if (moved || layer.over.previousSibling !== canvas) layer.place();
    const chart = layer.drawn.length ? S.controls?.track(canvas, layer.paint) : S.controls?.untrack(canvas);
    layer.paint(chart ? chart.index : 0);
  }

  // ---- Lines and areas ----

  // Subpaths in canvas pixels.
  function inPixels(subs, m) {
    if (m.isIdentity) return subs;
    return subs.map((s) => {
      const out = new Array(s.length);
      for (let i = 0; i < s.length; i += 2) {
        out[i] = m.a * s[i] + m.c * s[i + 1] + m.e;
        out[i + 1] = m.b * s[i] + m.d * s[i + 1] + m.f;
      }
      return out;
    });
  }

  const pathOf = (ctx, shape) => (shape instanceof NativePath2D ? paths.get(shape) : rec(ctx).path);

  const faint = (style) => {
    const m = typeof style === 'string' && /^rgba\(.*,\s*([\d.]+)\)$/.exec(style);
    return !!m && +m[1] < 0.15;
  };

  // True when a squiggle now stands in for what the page was about to draw.
  function replace(ctx, shape, filling) {
    const r = rec(ctx);
    const path = pathOf(ctx, shape);
    // Lines drawn over candles are indicators. Leave them thin.
    if (!path || path.other || r.candles) return false;
    let size = 0;
    for (const s of path.subs) size += s.length;
    if (size < 10 || ctx.globalAlpha < 0.15 || ctx.globalCompositeOperation === 'destination-out') return false;
    if (!filling && (faint(ctx.strokeStyle) || ctx.getLineDash().length)) return false;

    const k = ratio(ctx, r);
    const found = S.findLine(inPixels(path.subs, path.m || ctx.getTransform()), k);
    if (!found || (filling && !found.area)) return false;
    // Held marks may turn out to be candles, which makes this an indicator.
    flush(ctx);
    if (r.candles) return false;
    const { pts } = found;
    // An area and its outline are one line, so draw it once.
    const ends = [pts[0], pts[pts.length - 2]].map(Math.round).join();
    if (filling || r.filled !== ends) draw(ctx, { pts }, k);
    r.filled = filling ? ends : '';
    endOfRedraw(ctx, r);
    return true;
  }

  // ---- Candles ----
  // Sites draw candles in many ways: rectangles, small paths, one at a time or
  // all at once. Hold back every small mark until the page does something else,
  // then draw either a squiggle or the marks exactly as they were asked for.

  const WIDEST = 120; // CSS pixels

  function hold(ctx, kind, subs, m, shape) {
    const r = rec(ctx);
    if (r.boxes > 20000 || busy(r) || m.b || m.c || ctx.shadowBlur) return false;
    const stroked = kind.startsWith('stroke');
    const paint = stroked ? ctx.strokeStyle : ctx.fillStyle;
    if (typeof paint !== 'string') return false;
    const k = ratio(ctx, r);
    const boxes = [];
    for (const s of subs) {
      if (s.length < 4) continue;
      if (s.length > 28) return false;
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      for (let i = 0; i < s.length; i += 2) {
        left = Math.min(left, s[i]);
        right = Math.max(right, s[i]);
        top = Math.min(top, s[i + 1]);
        bottom = Math.max(bottom, s[i + 1]);
      }
      const box = {
        x: (Math.min(m.a * left, m.a * right) + m.e) / k,
        y: (Math.min(m.d * top, m.d * bottom) + m.f) / k,
        w: Math.abs(m.a * (right - left)) / k,
        h: Math.abs(m.d * (bottom - top)) / k,
        c: paint
      };
      if (!(box.w <= WIDEST) || !Number.isFinite(box.x + box.y + box.h)) return false;
      boxes.push(box);
    }
    if (!boxes.length) return false;
    const mark = { kind, m, shape, boxes, paint, alpha: ctx.globalAlpha, mode: ctx.globalCompositeOperation };
    if (stroked) {
      mark.pen = [ctx.lineWidth, ctx.lineCap, ctx.lineJoin, ctx.miterLimit, ctx.lineDashOffset];
      mark.dash = ctx.getLineDash();
    }
    r.held.push(mark);
    r.boxes += boxes.length;
    endOfRedraw(ctx, r);
    return true;
  }

  function holdRect(ctx, kind, x, y, w, h) {
    return hold(ctx, kind, [[x, y, x + w, y + h]], ctx.getTransform(), [x, y, w, h]);
  }

  function holdPath(ctx, kind, args) {
    if (args.length > 1 || (args.length && !(args[0] instanceof NativePath2D))) return false;
    const path = pathOf(ctx, args[0]);
    if (!path || path.other || !path.subs.length || path.subs[0].length > 28 || (path.curved && !path.calls)) return false;
    const now = ctx.getTransform();
    const { m } = path;
    if (m && (m.a !== now.a || m.d !== now.d || m.e !== now.e || m.f !== now.f)) return false;
    return hold(ctx, kind, path.subs, now, path.calls ? S.replay(path.calls) : S.outline(path.subs));
  }

  function release(ctx, marks) {
    const o = S.native(ctx);
    o.save.call(ctx);
    for (const q of marks) {
      o.setTransform.call(ctx, q.m);
      ctx.globalAlpha = q.alpha;
      ctx.globalCompositeOperation = q.mode;
      if (q.pen) {
        ctx.strokeStyle = q.paint;
        [ctx.lineWidth, ctx.lineCap, ctx.lineJoin, ctx.miterLimit, ctx.lineDashOffset] = q.pen;
        o.setLineDash.call(ctx, q.dash);
      } else {
        ctx.fillStyle = q.paint;
      }
      if (q.kind.endsWith('Rect')) o[q.kind].call(ctx, ...q.shape);
      else o[q.kind].call(ctx, q.shape);
    }
    o.restore.call(ctx);
  }

  function flush(ctx) {
    const r = contexts.get(ctx);
    if (!r || !r.held.length) return;
    let marks = r.held;
    const count = r.boxes;
    r.held = [];
    r.boxes = 0;
    let found = null;
    if (count >= 10 && !r.candles) {
      found = S.findCandles(marks.flatMap((q) => q.boxes));
      if (found) {
        let i = 0;
        marks = marks.filter((q) => q.boxes.filter(() => !found.used.has(i++)).length);
        r.misses = 0;
        r.candles = true;
        endOfRedraw(ctx, r);
      } else {
        r.misses++;
        r.missedAt = performance.now();
      }
    }
    if (marks.length) release(ctx, marks);
    if (found) draw(ctx, found, ratio(ctx, r));
  }

  // Animations that draw lots of small marks and never a candle are left alone.
  function busy(r) {
    if (r.misses < 40) return false;
    if (performance.now() - r.missedAt > 1000) r.misses = 0;
    return r.misses >= 40;
  }

  // ---- Clipping and clearing ----

  function clipTo(ctx, shape) {
    const r = rec(ctx);
    r.clipped = true;
    const path = pathOf(ctx, shape);
    if (!path || path.other || !path.subs.length) return;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of inPixels(path.subs, path.m || ctx.getTransform())) {
      for (let i = 0; i < s.length; i += 2) {
        box[0] = Math.min(box[0], s[i]);
        box[1] = Math.min(box[1], s[i + 1]);
        box[2] = Math.max(box[2], s[i]);
        box[3] = Math.max(box[3], s[i + 1]);
      }
    }
    const c = r.clip || [-Infinity, -Infinity, Infinity, Infinity];
    r.clip = [Math.max(c[0], box[0]), Math.max(c[1], box[1]), Math.min(c[2], box[2]), Math.min(c[3], box[3])];
  }

  function noteClear(ctx, w, h) {
    const m = ctx.getTransform();
    if (Math.abs(w * m.a) < ctx.canvas.width * 0.9 || Math.abs(h * m.d) < ctx.canvas.height * 0.7) return;
    const r = rec(ctx);
    r.cleared = true;
    endOfRedraw(ctx, r);
  }

  // Remembers the colours of a canvas's text, so that it can be kept readable.
  function noteText(ctx) {
    const c = ctx.fillStyle;
    if (typeof c !== 'string') return;
    const { text } = rec(ctx);
    text.delete(c);
    text.add(c);
    if (text.size > 6) text.delete(text.values().next().value);
  }
  S.textOn = (canvas) => {
    const ctx = contextOf.get(canvas);
    return ctx ? [...rec(ctx).text].map((c) => c.replace(/^#(..)(..)(..)$/, (_, r, g, b) =>
      `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`)) : [];
  };

  function wiped(ctx) {
    const r = rec(ctx);
    Object.assign(r, { path: newPath(), held: [], boxes: 0, stack: [], clip: null, clipped: false, cleared: true, ratioAt: -Infinity });
    r.drawn = [];
    endOfRedraw(ctx, r);
  }

  // ---- Hooks ----

  function follow(proto, get) {
    const wrap = (name, record) => {
      const original = proto[name];
      if (!original) return;
      proto[name] = function (...args) {
        const path = get(this);
        record(path, args, this);
        // Small paths are kept call by call, so that they can be drawn later.
        if (path.calls && path.calls.push([name, args]) > 40) path.calls = null;
        return original.apply(this, args);
      };
    };
    const add = (path, x, y) => {
      const last = path.subs[path.subs.length - 1];
      if (last && last.closed) path.subs.push([last[0], last[1], +x, +y]);
      else if (last) last.push(+x, +y);
      else path.subs.push([+x, +y]);
    };
    const start = (path, self) => {
      if (!path.m && self.getTransform) path.m = self.getTransform();
    };
    const box = (path, a, self) => {
      start(path, self);
      const [x, y, w, h] = [+a[0], +a[1], +a[2], +a[3]];
      const sub = [x, y, x + w, y, x + w, y + h, x, y + h];
      sub.closed = true;
      path.subs.push(sub);
    };
    wrap('moveTo', (path, a, self) => {
      start(path, self);
      path.subs.push([+a[0], +a[1]]);
    });
    wrap('lineTo', (path, a) => add(path, a[0], a[1]));
    wrap('quadraticCurveTo', (path, a) => {
      path.curved = true;
      add(path, a[2], a[3]);
    });
    wrap('bezierCurveTo', (path, a) => {
      path.curved = true;
      add(path, a[4], a[5]);
    });
    wrap('closePath', (path) => {
      if (path.subs.length) path.subs[path.subs.length - 1].closed = true;
    });
    wrap('rect', box);
    wrap('roundRect', (path, a, self) => {
      path.curved = true;
      box(path, a, self);
    });
    for (const name of ['arc', 'arcTo', 'ellipse', 'addPath']) wrap(name, (path) => { path.other = true; });
  }

  for (const proto of protos) {
    follow(proto, (ctx) => rec(ctx).path);

    const { beginPath, drawImage, save, restore, clip, reset } = proto;
    proto.beginPath = function () {
      rec(this).path = newPath();
      return beginPath.call(this);
    };
    for (const name of ['fillRect', 'strokeRect']) {
      const original = proto[name];
      proto[name] = function (x, y, w, h) {
        if (arguments.length === 4 && holdRect(this, name, +x, +y, +w, +h)) return;
        flush(this);
        if (name === 'fillRect') noteClear(this, w, h);
        return original.apply(this, arguments);
      };
    }
    for (const name of ['fill', 'stroke']) {
      const original = proto[name];
      proto[name] = function (...args) {
        if (replace(this, args[0], name === 'fill') || holdPath(this, name, args)) return;
        flush(this);
        return original.apply(this, args);
      };
    }
    proto.drawImage = function (image) {
      flush(this);
      if (contextOf.has(image)) flush(contextOf.get(image));
      return drawImage.apply(this, arguments);
    };

    // Held marks remember their own transform and style, but not the clipping.
    proto.save = function () {
      const r = rec(this);
      r.stack.push([r.clip, r.clipped]);
      r.clipped = false;
      return save.call(this);
    };
    proto.restore = function () {
      const r = rec(this);
      if (r.clipped) flush(this);
      if (r.stack.length) [r.clip, r.clipped] = r.stack.pop();
      return restore.call(this);
    };
    proto.clip = function (shape) {
      flush(this);
      clipTo(this, shape);
      return clip.apply(this, arguments);
    };
    if (reset) {
      proto.reset = function () {
        wiped(this);
        return reset.call(this);
      };
    }

    for (const name of ['clearRect', 'fillText', 'strokeText', 'putImageData', 'getImageData']) {
      const original = proto[name];
      proto[name] = function (x, y, w, h) {
        flush(this);
        if (name === 'clearRect') noteClear(this, w, h);
        if (name === 'fillText') noteText(this);
        return original.apply(this, arguments);
      };
    }
  }

  // Setting a canvas's size wipes it.
  for (const name of ['width', 'height']) {
    const { get, set, ...rest } = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, name);
    Object.defineProperty(HTMLCanvasElement.prototype, name, {
      ...rest,
      get,
      set(value) {
        set.call(this, value);
        if (contextOf.has(this)) wiped(contextOf.get(this));
      }
    });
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
        paths.set(made, { subs: subs || [], other: !subs, curved: true, m: null, calls: null });
      } else if (from && paths.has(from)) {
        const src = paths.get(from);
        paths.set(made, { ...src, subs: src.subs.map((s) => Object.assign(s.slice(), { closed: s.closed })), m: null, calls: src.calls && [...src.calls] });
      }
      return made;
    }
  });
})();
