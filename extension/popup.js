const STYLES = ['mix', 'normal', 'slinky', 'fuzzy', 'ribbed', 'bold', 'pipe', 'hyper'];
const $ = (id) => document.getElementById(id);
const S = globalThis.__squiggle;

(async () => {
  const saved = { on: true, style: 'mix', closes: false, controls: true, offSites: [],
    ...(await chrome.storage.local.get(['on', 'style', 'closes', 'controls', 'offSites'])) };
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url && /^https?:/.test(tab.url) ? new URL(tab.url) : null;

  async function save(change) {
    Object.assign(saved, change);
    document.body.classList.toggle('off', !saved.on);
    await chrome.storage.local.set(change);
    await chrome.runtime.sendMessage('settings-changed');
    if (url) chrome.tabs.reload(tab.id);
  }

  document.body.classList.toggle('off', !saved.on);
  $('on').checked = saved.on;
  $('on').onchange = (e) => save({ on: e.target.checked });

  $('controls').checked = saved.controls;
  $('controls').onchange = (e) => save({ controls: e.target.checked });
  $('swings').checked = !saved.closes;
  $('swings').onchange = (e) => save({ closes: !e.target.checked });

  if (url) {
    const host = url.hostname;
    $('site-row').hidden = false;
    $('site-name').textContent = `On ${host}`;
    $('site').checked = !saved.offSites.includes(host);
    $('site').onchange = (e) => {
      const others = saved.offSites.filter((h) => h !== host);
      save({ offSites: e.target.checked ? others : [...others, host] });
    };
  }

  // A jumpy line, so that each type shows what it does.
  const wave = [];
  [18, 8, 14, 30, 24, 10, 7, 27, 32, 12, 19, 9, 29, 23, 13, 17].forEach((y, i) => wave.push(10 + i * 9.6, y));
  for (const style of STYLES) {
    const row = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = style[0].toUpperCase() + style.slice(1);
    const canvas = document.createElement('canvas');
    canvas.width = 170 * devicePixelRatio;
    canvas.height = 40 * devicePixelRatio;
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'style', checked: style === saved.style });
    radio.onchange = () => save({ style });
    row.append(name, canvas, radio);
    $('styles').append(row);
    if (style === 'mix') {
      canvas.replaceWith(Object.assign(document.createElement('small'), { textContent: 'Each chart gets its own, at the original odds' }));
      continue;
    }
    const bytes = S.bytesFor('popup');
    [bytes[28], bytes[29], bytes[30]] = [12, 0, 200]; // red first, quick to change colour
    S.render(canvas.getContext('2d'), S.build({ pts: wave }, 5.5, S.forceType(bytes, style)), devicePixelRatio);
  }
})();
