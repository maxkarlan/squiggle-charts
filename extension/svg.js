// SVG charts (Highcharts, D3, Recharts and so on). Finds chart lines, areas and
// candles, hides them, and lays a small canvas holding the squiggle on the spot.

(() => {
  const S = globalThis.__squiggle;
  if (!S || S.svg) return;
  S.svg = true;

  const NS = 'http://www.w3.org/2000/svg';
  const MARK = 'data-squiggle';
  const charts = new WeakMap(); // svg -> Map(element -> { sig, holder, hidden })
  const dirty = new Set();
  let scheduled = false;

  const queue = (svg) => {
    dirty.add(svg);
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const batch = [...dirty];
      dirty.clear();
      for (const one of batch) {
        try {
          update(one);
        } catch (e) {
          console.debug('Squiggle Charts:', e);
        }
      }
    });
  };

  const resized = new ResizeObserver((entries) => entries.forEach((e) => queue(e.target)));

  // The outermost svg around a node.
  function outer(node) {
    let svg = null;
    for (let n = node; n; n = n.parentElement) if (n.localName === 'svg') svg = n;
    return svg;
  }

  const observer = new MutationObserver((records) => {
    for (const { type, target, addedNodes } of records) {
      if (target.closest?.(`[${MARK}]`)) continue;
      const svg = target.namespaceURI === NS ? outer(target) : null;
      if (svg) {
        if (type === 'attributes' || ![...addedNodes].every((n) => n.nodeType === 1 && n.hasAttribute(MARK)) || !addedNodes.length) queue(svg);
      } else {
        for (const n of addedNodes) {
          if (n.localName === 'svg') queue(n);
          else if (n.firstElementChild) n.querySelectorAll('svg').forEach((s) => queue(outer(s)));
        }
      }
    }
  });

  function watch(root) {
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['d', 'points', 'x', 'y', 'width', 'height', 'transform', 'viewBox']
    });
    root.querySelectorAll('svg').forEach((s) => queue(outer(s)));
  }

  // ---- Measuring ----

  const alphaOf = (paint) => {
    if (!paint || paint === 'none') return 0;
    const m = /^rgba\(.*,\s*([\d.]+)\)$/.exec(paint);
    return m ? +m[1] : 1;
  };

  function subpaths(el) {
    if (el.localName !== 'path') {
      const nums = (el.getAttribute('points') || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
      return [nums.slice(0, nums.length & ~1).map(Number)];
    }
    return S.parsePath(el.getAttribute('d') || '') || [];
  }

  // A shape's points in screen pixels.
  function onScreen(el, subs = subpaths(el)) {
    const m = el.getScreenCTM();
    if (!m || !(m.a * m.d - m.b * m.c)) return [];
    return subs.map((s) => {
      const out = new Array(s.length);
      for (let i = 0; i < s.length; i += 2) {
        out[i] = m.a * s[i] + m.c * s[i + 1] + m.e;
        out[i + 1] = m.b * s[i] + m.d * s[i + 1] + m.f;
      }
      return out;
    });
  }

  const hides = (el) => el.closest('defs, clipPath, mask, symbol, pattern, marker, [' + MARK + ']');

  function lineIn(el) {
    const subs = subpaths(el);
    let size = 0;
    for (const s of subs) size += s.length;
    if (size < 10 || hides(el)) return null;
    const found = S.findLine(onScreen(el, subs));
    if (!found) return null;
    const css = getComputedStyle(el);
    if (css.display === 'none' || css.visibility === 'hidden') return null;
    const stroked = alphaOf(css.stroke) * css.strokeOpacity >= 0.15 && parseFloat(css.strokeWidth) > 0;
    if (stroked) {
      // Short dashes mark a reference line. Long ones are a draw-in animation.
      const dash = parseFloat(css.strokeDasharray);
      return dash > 0 && dash <= 12 ? null : { pts: found.pts, stroked };
    }
    return found.area && alphaOf(css.fill) ? { pts: found.pts, stroked } : null;
  }

  // Candles come as shapes side by side in one group, or as one group each.
  function candlesIn(svg) {
    const found = [];
    const groups = new Map();
    const shapes = [...svg.querySelectorAll('rect, path')].filter((el) => !hides(el));
    if (shapes.length < 10 || shapes.length > 6000) return found;
    const put = (parent, el) => {
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(el);
    };
    for (const el of shapes) {
      const parent = el.parentNode;
      put(parent.localName === 'g' && parent.children.length <= 5 && parent.parentNode.children.length >= 10
        ? parent.parentNode : parent, el);
    }
    for (const [parent, members] of groups) {
      if (members.length < 10) continue;
      const rects = [];
      for (const el of members) {
        const box = el.getBoundingClientRect();
        if (box.width > 120) continue;
        let { y, height: h } = box;
        if (el.localName === 'path') {
          // One path holds body and wick. The body is what reaches the left edge.
          const p = onScreen(el).flat();
          let left = Infinity;
          for (let i = 0; i < p.length; i += 2) left = Math.min(left, p[i]);
          const ys = [];
          for (let i = 0; i < p.length; i += 2) if (p[i] - left < 0.5) ys.push(p[i + 1]);
          if (!ys.length) continue;
          y = Math.min(...ys);
          h = Math.max(...ys) - y;
        }
        const css = getComputedStyle(el);
        rects.push({ x: box.x, y, w: box.width, h, c: css.fill + css.stroke, el });
      }
      const pts = S.findCandles(rects);
      if (!pts) continue;
      const hidden = rects.map((r) => r.el);
      for (const el of svg.querySelectorAll('line, path')) {
        if (hidden.includes(el) || hides(el)) continue;
        const box = el.getBoundingClientRect();
        if (box.width > 3 || box.height > svg.getBoundingClientRect().height * 0.6) continue;
        const x = box.x + box.width / 2;
        for (let i = 0; i < pts.length; i += 2) {
          if (Math.abs(pts[i] - x) > 1) continue;
          if (box.top - 2 <= pts[i + 1] && box.bottom + 2 >= pts[i + 1]) hidden.push(el);
          break;
        }
      }
      found.push({ key: parent, after: members[members.length - 1], pts, hidden });
    }
    return found;
  }

  // ---- Drawing ----

  function place(after, pts, chartHeight, old, hash) {
    const t = S.thickness(chartHeight, pts[pts.length - 2] - pts[0]);
    let top = Infinity;
    let bottom = -Infinity;
    for (let i = 1; i < pts.length; i += 2) {
      top = Math.min(top, pts[i]);
      bottom = Math.max(bottom, pts[i]);
    }
    const pad = Math.ceil(t * 1.4) + 1;
    const x = pts[0] - pad;
    const y = top - pad;
    const w = Math.ceil(pts[pts.length - 2] - pts[0] + 2 * pad);
    const h = Math.ceil(bottom - top + 2 * pad);
    if (w > 8000 || h > 8000) return null;

    const canvas = document.createElement('canvas');
    const k = Math.max(1, globalThis.devicePixelRatio || 1);
    canvas.width = w * k;
    canvas.height = h * k;
    canvas.style.cssText = `display:block;width:${w}px;height:${h}px;margin:0;pointer-events:none`;
    S.paint(canvas.getContext('2d'), pts, t, k, hash, x, y);

    const frame = document.createElementNS(NS, 'foreignObject');
    frame.setAttribute('width', w);
    frame.setAttribute('height', h);
    frame.style.cssText = 'pointer-events:none;overflow:visible';
    frame.append(canvas);

    // Undo every transform above the squiggle so it is drawn in real pixels,
    // round and unstretched, while keeping the clipping the line had.
    const clip = after.getAttribute('clip-path');
    let holder = frame;
    let space = after.parentNode;
    if (clip) {
      holder = document.createElementNS(NS, 'g');
      holder.setAttribute('clip-path', clip);
      if (after.hasAttribute('transform')) holder.setAttribute('transform', after.getAttribute('transform'));
      holder.append(frame);
      space = after;
    }
    holder.setAttribute(MARK, '');
    const m = space.getScreenCTM().inverse().translate(x, y);
    frame.setAttribute('transform', `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`);
    if (old) old.remove();
    after.after(holder);
    return holder;
  }

  const hide = (el) => el.style.setProperty('opacity', '0', 'important');
  const drop = (entry) => {
    entry.holder?.remove();
    entry.hidden.forEach((el) => el.style.removeProperty('opacity'));
  };

  function update(svg) {
    if (!svg.isConnected) return;
    const box = svg.getBoundingClientRect();
    if (!box.width || !box.height) return resized.observe(svg);
    const before = charts.get(svg) || new Map();
    if (box.width < 60 || box.height < 12) {
      before.forEach(drop);
      charts.delete(svg);
      return;
    }

    const wanted = candlesIn(svg);
    const inCandles = new Set(wanted.flatMap((c) => c.hidden));
    const areas = [];
    const lines = [];
    for (const el of svg.querySelectorAll('path, polyline, polygon')) {
      if (inCandles.has(el)) continue;
      const line = lineIn(el);
      if (line) (line.stroked ? lines : areas).push({ key: el, after: el, pts: line.pts, hidden: [el] });
    }
    // Lines over candles are indicators. Leave them thin.
    if (!wanted.length) {
      wanted.push(...lines);
      for (const area of areas) {
        const p = area.pts;
        const outlined = lines.some(({ pts: q }) => Math.abs(q[0] - p[0]) < 3 &&
          Math.abs(q[q.length - 2] - p[p.length - 2]) < 3 && Math.abs(q[1] - p[1]) < 3);
        if (outlined) wanted.push({ ...area, pts: null });
        // A bare filled shape needs more detail to count: it may be a decorative wave.
        else if (p.length >= 24) wanted.push(area);
      }
    }

    const now = new Map();
    let line = -1;
    for (const { key, after, pts, hidden } of wanted) {
      if (pts) line++;
      const old = before.get(key);
      before.delete(key);
      const sig = pts ? pts.map((v, i) => Math.round((v - (i % 2 ? box.y : box.x)) * 2)).join() + '|' + Math.round(box.height) : '';
      let holder = old?.holder;
      if (pts && !(old && old.sig === sig && holder?.isConnected && holder.previousSibling === after)) {
        holder = place(after, pts, box.height, holder, S.hashFor(svg, line));
        if (!holder) continue;
      }
      hidden.forEach(hide);
      now.set(key, { sig, holder, hidden });
    }
    before.forEach(drop);
    if (now.size) {
      charts.set(svg, now);
      resized.observe(svg);
    } else {
      charts.delete(svg);
    }
  }

  // ---- Start ----

  const { attachShadow } = Element.prototype;
  Element.prototype.attachShadow = function (init) {
    const root = attachShadow.call(this, init);
    watch(root);
    return root;
  };
  watch(document);
})();
