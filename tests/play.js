// Works the controls on real chart libraries and checks what happens.
const { chromium } = require('playwright');
const ext = require('path').join(__dirname, '../extension') + '/';
const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const read = (p, png, fn) => p.evaluate(async ([src, fn]) => {
  const datas = [];
  for (const s of src) {
    const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
    const g = c.getContext('2d'); g.drawImage(i, 0, 0);
    datas.push(g.getImageData(0, 0, c.width, c.height).data);
  }
  return (0, eval)(fn)(...datas);
}, [png.map((x) => x.toString('base64')), fn.toString()]);
const differ = (p, a, b) => read(p, [a, b], (x, y) => { let n = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 6) n++; return n / (x.length / 4); });
// Contrast between the commonest colour and the one furthest from it.
const contrast = async (p, png) => {
  const lights = await read(p, [png], (d) => { const n = {}; for (let i = 0; i < d.length; i += 4) { const l = Math.round(d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722); n[l] = (n[l] || 0) + 1; } return Object.entries(n).map(([l, c]) => [+l, c]); });
  const back = linear(lights.sort((a, b) => b[1] - a[1])[0][0]) + 0.05;
  return Math.max(...lights.map(([l]) => { const x = linear(l) + 0.05; return x > back ? x / back : back / x; }));
};
// Where axis labels sit in each chart: x, y, width, height.
const LABELS = { '#lwccandlesMAvolume': [548, 150, 45, 25], '#chartjs': [0, 100, 26, 30], '#klinecharts': [555, 130, 38, 60], '#highstockarea': [20, 145, 70, 18], '#uplot': [10, 60, 30, 30] };
(async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server'] });
  let bad = 0;
  const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, extra); };
  const open = async (url, tall) => {
    const p = await b.newPage({ viewport: { width: 1280, height: tall ? 1720 : 700 } });
    await p.addInitScript(`globalThis.__squiggleStyle='normal'`);
    for (const f of ['squiggle', 'controls', 'canvas', 'svg']) await p.addInitScript({ path: ext + f + '.js' });
    p.on('pageerror', (e) => check('no page errors', false, e.message));
    await p.goto('http://localhost:8123/' + url);
    await p.waitForTimeout(1500);
    return p;
  };
  const hash = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel + ' canvas[data-squiggle],' + sel + ' [data-squiggle] canvas')].map((c) => c.toDataURL().length + c.toDataURL().slice(-400, -300)).join(), sel);
  await Promise.all([['index.html', '#lwccandlesMAvolume'], ['index.html', '#highstockarea'], ['index.html', '#chartjs'], ['index.html', '#uplot'], ['candles.html', '#echarts'], ['candles.html', '#klinecharts'], ['candles.html', '#apexcharts'], ['candles.html', '#plotly']].map(async ([url, sel]) => {
    const p = await open(url, true);
    const n = `${sel}:`;
    const box = await p.locator(sel).boundingBox();
    const at = [box.x + box.width * 0.45, box.y + box.height * 0.45];
    await p.evaluate(() => { window.keys = []; addEventListener('keydown', (e) => keys.push(e.key)); });
    await p.mouse.move(...at);
    await p.waitForTimeout(150);
    await p.keyboard.press('ArrowUp');
    check(n, (await p.evaluate(() => keys.length)) === 1, 'arrow key is left alone before a click');
    const still = await hash(p, sel);
    await p.waitForTimeout(200);
    check(n, still && still === (await hash(p, sel)), 'still before a click');
    await p.mouse.down(); await p.mouse.up();
    await p.waitForTimeout(400);
    check(n, still !== (await hash(p, sel)), 'moves after a click');
    await p.keyboard.press('ArrowUp'); await p.keyboard.press('Shift+ArrowDown');
    check(n, (await p.evaluate(() => keys.filter((k) => k !== 'Shift').length)) === 1, 'arrow keys are taken after a click');
    await p.mouse.down(); await p.mouse.up();
    await p.waitForTimeout(100);
    const stopped = await hash(p, sel);
    await p.waitForTimeout(250);
    check(n, stopped === (await hash(p, sel)), 'stops after another click');
    await p.waitForTimeout(1300);
    const own = await p.locator(sel).screenshot();
    for (const [presses, want] of [[1, 255], [5, 125], [5, 0]]) {
      for (let i = 0; i < presses; i++) await p.keyboard.press(' ');
      await p.waitForTimeout(1500);
      const shot = await p.locator(sel).screenshot({ path: `grey-${sel.slice(1)}-${want}.png` });
      const res = await p.evaluate(async (src) => {
        const i = new Image(); i.src = src; await i.decode();
        const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
        const g = c.getContext('2d'); g.drawImage(i, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data; const seen = {};
        for (let k = 0; k < d.length; k += 4) { const s = [d[k], d[k + 1], d[k + 2]].join(); seen[s] = (seen[s] || 0) + 1; }
        return Object.entries(seen).sort((x, y) => y[1] - x[1])[0][0];
      }, 'data:image/png;base64,' + shot.toString('base64'));
      check(n, Math.max(...res.split(',').map((v) => Math.abs(v - want))) <= 1, `background ${want} (got ${res})`);
    }
    for (let i = 0; i < 10; i++) await p.keyboard.press(' ');
    await p.waitForTimeout(1500);
    const after = await p.locator(sel).screenshot();
    check(n, (await differ(p, own, after)) < 0.0005, `own background comes back (${await differ(p, own, after)} of pixels differ)`);
    if (LABELS[sel]) {
      let worst = 99;
      for (let i = 0; i < 20; i++) {
        await p.keyboard.press(' ');
        await p.waitForTimeout(60);
        const [x, y, width, height] = LABELS[sel];
        worst = Math.min(worst, await contrast(p, await p.screenshot({ clip: { x: box.x + x, y: box.y + y, width, height } })));
      }
      check(n, worst >= 4.2, `axis text contrast on all 20 greys, worst ${worst.toFixed(1)}`);
      await p.keyboard.press(' ');
    }
    if (sel === '#lwccandlesMAvolume') {
      const now = await hash(p, sel);
      await p.mouse.move(box.x + 400, box.y + 205);
      await p.waitForTimeout(100);
      await p.mouse.down(); await p.mouse.up();
      await p.waitForTimeout(300);
      check(n, now !== (await hash(p, sel)), 'the button does not block a click beside it');
    }
    await p.mouse.move(5, 5);
    await p.waitForTimeout(100);
    await p.keyboard.press('ArrowUp');
    check(n, (await p.evaluate(() => keys.filter((k) => k !== 'Shift').length)) === 2, 'keys go back to the page when the pointer leaves');
    await p.close();
  }));
  await b.close();
  console.log(bad ? `${bad} FAILED` : 'all checks passed');
})();
