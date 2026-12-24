// Page scripts can't reach the extension's settings. This passes on one thing:
// that the button on a chart turned the squiggle controls on or off.
window.addEventListener('squiggle-charts-controls', (e) => {
  if (typeof e.detail === 'boolean') chrome.runtime.sendMessage({ controls: e.detail }).catch(() => {});
});
