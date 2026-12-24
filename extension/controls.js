// The original's controls, on charts: click to start or stop the colours moving,
// up and down arrows for speed (with Shift for bigger steps), space bar for the
// background. Keys are only taken after a click on a chart, while the pointer is
// still over it, so the page keeps its own shortcuts and scrolling until then.

(() => {
  const S = globalThis.__squiggle;
  if (!S || S.controls) return;

  const MARK = 'data-squiggle';
  const NS = 'http://www.w3.org/2000/svg';
  // The original's backgrounds, in its order. The chart's own comes before them.
  const GREYS = [255, 225, 200, 175, 150, 125, 100, 75, 50, 25, 0, 25, 50, 75, 100, 125, 150, 175, 200, 225];

  const charts = new Map(); // canvas or svg -> chart
  let on = !globalThis.__squiggleControlsOff;
  let hovered = null;
  let armed = null;

  function track(el, paint) {
    let chart = charts.get(el);
    if (!chart) {
      chart = { el, index: 0, speed: 1, moving: false, grey: -1, undo: [], next: 0, seen: true };
      charts.set(el, chart);
      sight.observe(el);
    }
    chart.paint = paint;
    return chart;
  }

  function untrack(el) {
    const chart = charts.get(el);
    if (!chart) return;
    chart.moving = false;
    ownBackground(chart);
    sight.unobserve(el);
    charts.delete(el);
    if (hovered === chart) hover(null);
  }

  // ---- Movement ----

  const sight = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const chart = charts.get(target);
      if (!chart) continue;
      if (target.isConnected) chart.seen = isIntersecting;
      else untrack(target);
    }
  });

  let ticking = false;
  let last = 0;
  function tick(now) {
    const frames = Math.min(6, (now - last) / (1000 / 60));
    last = now;
    ticking = false;
    for (const chart of charts.values()) {
      if (!chart.moving) continue;
      ticking = true;
      // The original adds its speed once per frame, at 60 frames a second.
      chart.index = (chart.index + chart.speed * frames) % 255;
      if (!chart.seen || now < chart.next) continue;
      const start = performance.now();
      chart.paint(chart.index);
      // Leave the page at least half of its time when a squiggle is slow to draw.
      const cost = performance.now() - start;
      chart.next = cost > 8 ? now + cost * 2 : 0;
    }
    if (ticking) requestAnimationFrame(tick);
  }

  function move(chart, moving) {
    chart.moving = moving;
    if (!moving || ticking) return;
    ticking = true;
    last = performance.now();
    requestAnimationFrame(tick);
  }

  // ---- Background ----
  // A colour filter turns the chart's background into the wanted grey and moves
  // every other colour with it: text goes dark on light greys and light on dark
  // ones, keeps its hue, and gains contrast where it would be hard to read.

  // The element that holds a whole chart, with its axes and labels.
  function frameOf(el) {
    const { width, height } = el.getBoundingClientRect();
    let frame = el;
    for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const box = n.getBoundingClientRect();
      if (box.width > width + 160 || box.height > height + 120) break;
      frame = n;
    }
    return frame;
  }

  const rgba = (css) => {
    const m = /^rgba?\(([^)]+)\)/.exec(css || '');
    if (!m) return null;
    const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [v[0], v[1], v[2], v[3] ?? 1];
  };
  const W = [0.2126, 0.7152, 0.0722];
  const light = (c) => c[0] * W[0] + c[1] * W[1] + c[2] * W[2];
  const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const contrast = (a, b) => {
    const [x, y] = [linear(a) + 0.05, linear(b) + 0.05];
    return x > y ? x / y : y / x;
  };

  function backgroundOf(el) {
    if (el instanceof HTMLCanvasElement) {
      try {
        const small = document.createElement('canvas');
        small.width = small.height = 24;
        const pen = small.getContext('2d', { willReadFrequently: true });
        pen.imageSmoothingEnabled = false;
        pen.drawImage(el, 0, 0, 24, 24);
        const { data } = pen.getImageData(0, 0, 24, 24);
        const seen = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const key = data[i + 3] < 250 ? 'clear' : `${data[i]},${data[i + 1]},${data[i + 2]}`;
          seen.set(key, (seen.get(key) || 0) + 1);
        }
        const [top] = [...seen].sort((a, b) => b[1] - a[1])[0];
        if (top !== 'clear') return top.split(',').map(Number);
      } catch {
        // A canvas holding another site's image can't be read.
      }
    }
    for (let n = el; n; n = n.parentElement || n.getRootNode().host) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0.5) return c.slice(0, 3);
    }
    return matchMedia('(prefers-color-scheme: dark)').matches &&
      getComputedStyle(document.documentElement).colorScheme.includes('dark') ? [18, 18, 18] : [255, 255, 255];
  }

  // Colours of the text around a chart, whether drawn on canvas or in the page.
  function textIn(frame) {
    const found = [];
    for (const c of [frame, ...frame.querySelectorAll('canvas')]) {
      const drawn = c instanceof HTMLCanvasElement && S.textOn?.(c);
      if (drawn) found.push(...drawn);
    }
    let left = 40;
    for (const t of frame.querySelectorAll('text, span, td, div, p')) {
      if (!left) break;
      if (![...t.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
      left--;
      const css = getComputedStyle(t);
      found.push(t.namespaceURI === NS ? css.fill : css.color);
    }
    return found.map(rgba).filter((c) => c && c[3] > 0.4).map(light);
  }

  function filterFor(grey, back, texts) {
    const from = light(back);
    const dark = grey >= 118; // dark text reads better from here up
    const flip = (from >= 118) === dark ? 1 : -1;
    // How far the text's lightness must end up from the grey for 4.5 to 1.
    let need = 0;
    const room = dark ? grey : 255 - grey;
    while (need < room && contrast(grey, dark ? grey - need : grey + need) < 4.6) need++;
    // The faintest real text decides. Nearly invisible colours are not text to keep.
    const gaps = texts.map((t) => (t - from) * (from >= 118 ? -1 : 1)).filter((d) => d > 45);
    const gap = gaps.length ? Math.min(...gaps) : 120;
    const gain = flip * Math.max(1, Math.min(3, need / gap));
    const rows = [0, 1, 2].map((c) => {
      const row = W.map((w, i) => (gain - 1) * w + (i === c ? 1 : 0));
      const shift = grey - (gain * from + (back[c] - from));
      return [...row, 0, shift / 255].map((v) => v.toFixed(4)).join(' ');
    });
    // Coloured price tags hold white text. Give them back their own colour if
    // that leaves what the text has become easier to read.
    const now = (l) => Math.max(0, Math.min(255, grey + gain * (l - from)));
    const keep = contrast(now(255), 125) > contrast(now(255), now(125));
    return { matrix: `${rows.join('  ')}  0 0 0 1 0`, keep };
  }

  // Layers of the original that show only where one channel outweighs another.
  const vivid = ['4 -4 0', '-4 4 0', '0 -4 4', '0 4 -4', '4 0 -4', '-4 0 4'];
  const region = 'filterUnits="userSpaceOnUse" x="-9999" y="-9999" width="29999" height="29999" color-interpolation-filters="sRGB"';
  function filters(id, { matrix, keep }) {
    return `<filter id="${id}" ${region}><feColorMatrix values="${matrix}"/></filter>
      <filter id="${id}-canvas" ${region}><feColorMatrix values="${matrix}" result="all"/>${keep
        ? `${vivid.map((v, i) => `<feColorMatrix in="SourceGraphic" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  ${v} 0 -0.8" result="v${i}"/>`).join('')}
           <feMerge result="mix"><feMergeNode in="all"/>${vivid.map((v, i) => `<feMergeNode in="v${i}"/>`).join('')}</feMerge>
           <feComposite in="mix" in2="SourceAlpha" operator="in"/>` : ''}</filter>`;
  }

  const set = (chart, el, name, value) => {
    if (!chart.undo.some(([e, n]) => e === el && n === name)) {
      chart.undo.push([el, name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]);
    }
    el.style.setProperty(name, value, 'important');
  };

  function ownBackground(chart) {
    for (const [el, name, value, priority] of chart.undo.reverse()) {
      if (value) el.style.setProperty(name, value, priority);
      else el.style.removeProperty(name);
    }
    chart.undo = [];
    chart.filter?.remove();
    chart.filter = null;
    chart.grey = -1;
  }

  let ids = 0;
  function background(chart, grey) {
    if (grey < 0) return ownBackground(chart);
    const { el } = chart;
    if (!chart.filter) {
      const frame = frameOf(el);
      chart.frame = frame;
      chart.back = backgroundOf(el);
      chart.texts = textIn(frame);
      const holder = document.createElementNS(NS, 'svg');
      holder.setAttribute(MARK, '');
      holder.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
      chart.id = `squiggle-grey-${ids++}`;
      const root = el.getRootNode();
      (root.body || root).append(holder);
      chart.filter = holder;
    }
    chart.grey = grey;
    chart.filter.innerHTML = filters(chart.id, filterFor(GREYS[grey], chart.back, chart.texts));
    dress(chart);
  }

  // Filters everything in the chart except the squiggle, which keeps its colours.
  function dress(chart) {
    if (chart.grey < 0) return;
    const { frame, back } = chart;
    const url = (node) => `url(#${chart.id}${node.localName === 'canvas' ? '-canvas' : ''})`;
    const grey = `rgb(${GREYS[chart.grey]} ${GREYS[chart.grey]} ${GREYS[chart.grey]})`;
    const visit = (node) => {
      if (node.hasAttribute(MARK) || /^(defs|style|script|clipPath|mask|title|desc|filter)$/.test(node.localName)) return;
      if (!node.querySelector(`[${MARK}], canvas`)) {
        set(chart, node, 'filter', url(node));
        return;
      }
      if (node.namespaceURI !== NS || node.localName === 'svg') {
        const c = rgba(getComputedStyle(node).backgroundColor);
        if (c && c[3] > 0) set(chart, node, 'background-color', grey);
      }
      for (const child of node.children) visit(child);
    };
    if (frame === chart.el && frame instanceof HTMLCanvasElement) {
      set(chart, frame, 'background-color', `rgb(${back.join(' ')})`);
      set(chart, frame, 'filter', url(frame));
      return;
    }
    set(chart, frame, 'background-color', grey);
    visit(frame);
  }

  // ---- The button ----
  // One button for the page. It shows in the corner of whichever chart the
  // pointer is over, and nothing is added to the chart itself.

  let host = null;
  let button;
  let note;
  let quiet = 0;

  function makeButton() {
    host = document.createElement('div');
    host.setAttribute(MARK, '');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;display:none';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .bar { font: 12px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
        position: absolute; right: 0; bottom: 0; display: flex; align-items: flex-end; justify-content: flex-end; }
      button { all: unset; box-sizing: border-box; width: 26px; height: 26px; border-radius: 7px; display: grid; place-items: center;
        cursor: pointer; pointer-events: auto; opacity: .55; background: rgb(20 20 20 / .72); transition: opacity 120ms ease; }
      button:hover, button:focus-visible { opacity: 1; }
      button:focus-visible { outline: 2px solid #fff; outline-offset: -4px; }
      p { margin: 0 6px 0 0; padding: 5px 9px; border-radius: 7px; white-space: pre; background: rgb(20 20 20 / .88); color: #f2f2f2;
        opacity: 0; transition: opacity 120ms ease; pointer-events: none; }
      .bar:has(button:hover) p, .bar:has(button:focus-visible) p, p.say { opacity: 1; }
      .off path { stroke: #9a9a9a; }
      @media (prefers-reduced-motion: reduce) { button, p { transition: none; } }
    </style><div class="bar"><p role="status"></p><button type="button">
      <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><defs><linearGradient id="g"><stop offset="0" stop-color="#f22"/>
      <stop offset=".35" stop-color="#fd0"/><stop offset=".65" stop-color="#2d4"/><stop offset="1" stop-color="#28f"/></linearGradient></defs>
      <path d="M2 9C4 1 6 1 8 7s4 6 8-3" fill="none" stroke="url(#g)" stroke-width="3" stroke-linecap="round"/></svg></button></div>`;
    button = root.querySelector('button');
    note = root.querySelector('p');
    button.addEventListener('click', () => {
      button.blur();
      turn(!on);
    });
    label();
    document.documentElement.append(host);
  }

  function label() {
    button.classList.toggle('off', !on);
    button.setAttribute('aria-pressed', on);
    button.setAttribute('aria-label', 'Squiggle controls');
    note.textContent = on
      ? 'Click the chart to move or stop\nThen ↑ ↓ for speed, Space for background\nClick here to turn these controls off'
      : 'Squiggle controls are off\nClick here to turn them on';
  }

  function say(text) {
    if (!host) return;
    clearTimeout(quiet);
    note.textContent = text;
    note.classList.add('say');
    quiet = setTimeout(() => {
      note.classList.remove('say');
      quiet = setTimeout(label, 150);
    }, 1100);
  }

  function turn(value) {
    on = value;
    armed = null;
    if (!on) {
      for (const chart of charts.values()) {
        chart.moving = false;
        ownBackground(chart);
      }
    }
    clearTimeout(quiet);
    note.classList.remove('say');
    label();
    // bridge.js saves this for other pages.
    window.dispatchEvent(new CustomEvent('squiggle-charts-controls', { detail: on }));
  }

  function hover(chart) {
    if (chart !== hovered) armed = null;
    hovered = chart;
    if (!chart) {
      if (host) host.style.display = 'none';
      return;
    }
    if (!host) makeButton();
    const box = chart.el.getBoundingClientRect();
    host.style.left = `${Math.min(box.right, innerWidth) - 8}px`;
    host.style.top = `${Math.min(box.bottom, innerHeight) - 8}px`;
    host.style.display = 'block';
  }

  // The chart at a point, if nothing else is in front of it there.
  function chartAt(event) {
    const target = event.composedPath()[0];
    if (!(target instanceof Element)) return null;
    let best = null;
    let least = Infinity;
    for (const chart of charts.values()) {
      const box = chart.el.getBoundingClientRect();
      if (box.width < 200 || box.height < 100) continue;
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) continue;
      if (box.width * box.height >= least || !frameOf(chart.el).contains(target)) continue;
      best = chart;
      least = box.width * box.height;
    }
    return best;
  }

  // ---- Pointer and keys ----

  let checked = 0;
  addEventListener('pointermove', (e) => {
    if (e.timeStamp - checked < 60 || e.buttons || !charts.size) return;
    checked = e.timeStamp;
    if (host && e.composedPath().includes(host)) return;
    hover(chartAt(e));
  }, { capture: true, passive: true });
  document.addEventListener('pointerleave', () => hover(null));
  addEventListener('scroll', () => hovered && hover(null), { capture: true, passive: true });

  // Only watches. The chart gets the click too. The chart is looked up on the way
  // down, because some charts cover themselves with another element while pressed.
  let down = null;
  addEventListener('pointerdown', (e) => {
    down = null;
    if (!on || !e.isPrimary || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (host && e.composedPath().includes(host)) return;
    const chart = chartAt(e);
    if (!chart) return;
    const control = e.composedPath()[0].closest('a, button, input, select, textarea, label, [role=button], [role=slider], [role=menuitem], [role=tab]');
    if (control && frameOf(chart.el).contains(control)) return;
    down = { chart, x: e.clientX, y: e.clientY, at: e.timeStamp };
  }, { capture: true, passive: true });
  addEventListener('pointerup', (e) => {
    const from = down;
    down = null;
    if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4 || e.timeStamp - from.at > 400) return;
    hover(from.chart);
    armed = from.chart;
    move(from.chart, !from.chart.moving);
  }, { capture: true, passive: true });

  const typing = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return !!el && (el.isContentEditable || /^(input|textarea|select)$/.test(el.localName));
  };

  const KEYS = {
    ' ': (chart) => {
      background(chart, chart.grey + 1 < GREYS.length ? chart.grey + 1 : -1);
      say(chart.grey < 0 ? 'Background: the chart’s own' : `Background: ${chart.grey + 1} of ${GREYS.length}`);
    },
    ArrowUp: (chart, big) => speed(chart, big ? 1 : 0.1),
    ArrowDown: (chart, big) => speed(chart, big ? -1 : -0.1)
  };

  // The original's limits.
  function speed(chart, by) {
    chart.speed = Math.max(0.1, Math.min(20, Math.round((chart.speed + by) * 10) / 10));
    say(`Speed: ${chart.speed.toFixed(1)}`);
  }

  const taken = new Set();
  addEventListener('keydown', (e) => {
    const act = KEYS[e.key];
    if (!act || !on || !armed || armed !== hovered || e.ctrlKey || e.metaKey || e.altKey || typing()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    taken.add(e.key);
    if (e.key !== ' ' || !e.repeat) act(armed, e.shiftKey);
  }, true);
  addEventListener('keyup', (e) => {
    if (!taken.delete(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  S.controls = { track, untrack, dress: (el) => charts.has(el) && dress(charts.get(el)) };
})();
