// The page scripts are registered here rather than in the manifest so that the
// chosen style and the switched-off sites are already settled when a page
// starts drawing. A changed setting applies on the next load of a page.

const ID = 'squiggle';
const STYLES = ['mix', 'normal', 'slinky', 'fuzzy', 'ribbed', 'bold', 'pipe', 'hyper'];

async function register() {
  const { on = true, style = 'mix', offSites = [] } = await chrome.storage.local.get(['on', 'style', 'offSites']);
  const old = await chrome.scripting.getRegisteredContentScripts({ ids: [ID] });
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: [ID] });
  if (!on) return;
  const script = {
    id: ID,
    js: [`styles/${STYLES.includes(style) ? style : 'mix'}.js`, 'squiggle.js', 'canvas.js', 'svg.js'],
    matches: ['<all_urls>'],
    runAt: 'document_start',
    world: 'MAIN',
    allFrames: true,
    // TradingView embeds, such as the one on DEX Screener, live in blob: frames.
    matchOriginAsFallback: true,
    persistAcrossSessions: true
  };
  if (offSites.length) script.excludeMatches = offSites.map((host) => `*://${host}/*`);
  await chrome.scripting.registerContentScripts([script]);
}

// One at a time, so that quick changes can't register the same id twice.
let queue = Promise.resolve();
const update = () => (queue = queue.then(register).catch((e) => console.error('Squiggle Charts:', e)));

chrome.runtime.onInstalled.addListener(update);
chrome.runtime.onStartup.addListener(update);
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg !== 'settings-changed') return;
  update().then(() => reply(true));
  return true;
});
