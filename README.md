# Squiggle Charts

A Chrome extension that redraws the line in price charts as one long Chromie-style squiggle. Runs on every site.

![Each squiggle type on a sample chart](preview.png)

*Chromie Squiggle* is by [Snowfro](https://www.snowfro.com/projects/chromie-squiggle) (Art Blocks #0). This is an unofficial fan project, not affiliated with or endorsed by Snowfro or Art Blocks.

## Install

1. Download this repository (Code > Download ZIP) and unzip it, then open chrome://extensions and turn on Developer mode.
2. Load unpacked > select the `extension` folder.
3. Reload any chart tabs that were already open.

The toolbar popup has an on/off switch, a switch for the current site, and the types: Normal, Slinky, Fuzzy, Ribbed, Bold, Pipe and Hyper (HyperRainbow). Mix, the default, gives each chart its own 32-byte hash, so types and colours come up at the script's own odds. A chart keeps its squiggle when the page reloads.

## What it changes

- Line and area charts: the line becomes the squiggle and the shading under it goes away.
- Candlestick charts: the candles become a squiggle through the closing prices. Moving averages on top stay thin.
- Volume bars, axes, crosshairs and tooltips are left alone.

The squiggle is smoothed, so small wiggles are lost. Read exact prices from the axis or tooltip.

## What it can't change

- Charts that are image files, which some coin lists use for their small 7-day charts.
- Charts drawn with WebGL or inside a web worker.
- Candles drawn on a canvas one path at a time (ECharts does this).

## How close it is to the original

The drawing is rebuilt from Snowfro's Chromie Squiggle script (Art Blocks #0): the same hash bytes, thresholds, disc sizes, colours and drawing order. `tests/fidelity.js` runs the original under p5.js 1.0.0 beside this version, with the same hashes and heights. No colour channel of any pixel differs by more than 4 out of 255.

On a chart, these things differ from the original:

- The heights come from prices, not from the hash, and the line is as long as the chart.
- Discs are spaced by length of line, at the original's average density, because most charts swing less than a squiggle does.
- Slinky and Pipe have their solid discs further apart, so the coils show on a gentle line.
- Fuzzy is centred on the price. Discs too close together to tell apart are skipped to keep panning smooth.

The original script and artwork are Snowfro's, and no open licence for the script was found. The drawing part of `squiggle.js` is derived from it, so no licence is granted here.

## How it works

- `background.js` registers the page scripts with the chosen style, leaving out switched-off sites.
- `squiggle.js` decides what counts as a chart line or candles, and draws the squiggle in place of it.
- `canvas.js` wraps the canvas drawing calls and swaps in the squiggle.
- `svg.js` hides SVG chart lines and lays the squiggle in their place.

It makes no network requests and stores only its settings.

## Tests

In `tests/`, run `npm install`, then `npm run serve` in one terminal and `node more.js` or `node run.js mix` in another. `styles.js` draws every type. `fidelity.js` also needs the original script as `orig/museum.js` and p5.js 1.0.0 as `orig/p5.js`, which are not included.
