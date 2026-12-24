// Photographs a sample page with the page scripts injected: node shot.js candles.html out.png [style]
const { chromium } = require('playwright');
const ext = require('path').join(__dirname, '../extension') + '/';
(async () => {
  const [page = 'candles.html', out = 'candles.png', style = 'normal'] = process.argv.slice(2);
  const files = JSON.parse(process.env.FILES || '["squiggle","controls","canvas","svg"]');
  const b = await chromium.launch({ args: ['--no-proxy-server'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 1720 } });
  await p.addInitScript(`globalThis.__squiggleStyle='${style}'`);
  for (const f of files) await p.addInitScript({ path: ext + f + '.js' });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  p.on('console', (m) => /SETUP|squiggle/i.test(m.text()) && console.log(m.text()));
  await p.goto('http://localhost:8123/' + page);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: out });
  await b.close();
})();
