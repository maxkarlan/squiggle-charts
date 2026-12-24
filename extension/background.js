// The page scripts are registered here rather than in the manifest so that the
// chosen style and the switched-off sites are already settled when a page
// starts drawing. A changed setting applies on the next load of a page.

const STYLES = ['mix', 'normal', 'slinky', 'fuzzy', 'ribbed', 'bold', 'pipe', 'hyper'];

async function register() {
  const { on = true, style = 'mix', closes = false, controls = true, offSites = [] } =
    await chrome.storage.local.get(['on', 'style', 'closes', 'controls', 'offSites']);
  await chrome.scripting.unregisterContentScripts();
  if (!on) return;
  const everywhere = {
    matches: ['<all_urls>'],
    runAt: 'document_start',
    allFrames: true,
    // TradingView embeds, such as the one on DEX Screener, live in blob: frames.
    matchOriginAsFallback: true,
    persistAcrossSessions: true
  };
  if (offSites.length) everywhere.excludeMatches = offSites.map((host) => `*://${host}/*`);
  const js = [`styles/${STYLES.includes(style) ? style : 'mix'}.js`];
  if (closes) js.push('options/closes.js');
  if (!controls) js.push('options/controls-off.js');
  js.push('squiggle.js', 'controls.js', 'canvas.js', 'svg.js');
  await chrome.scripting.registerContentScripts([
    { ...everywhere, id: 'squiggle', js, world: 'MAIN' },
    { ...everywhere, id: 'bridge', js: ['bridge.js'] }
  ]);
}

// One at a time, so that quick changes can't register the same id twice.
let queue = Promise.resolve();
const update = () => (queue = queue.then(register).catch((e) => console.error('Squiggle Charts:', e)));

chrome.runtime.onInstalled.addListener(update);
chrome.runtime.onStartup.addListener(update);
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (typeof msg?.controls === 'boolean') {
    // From the button on a chart, by way of bridge.js.
    chrome.storage.local.set({ controls: msg.controls }).then(update);
    return;
  }
  if (msg !== 'settings-changed') return;
  update().then(() => reply(true));
  return true;
});
