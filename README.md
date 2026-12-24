# Squiggle Charts

A Chrome extension that redraws the line in price charts as one long Chromie-style squiggle. Runs on every site.

![Each squiggle type on a sample chart](preview.png)

*Chromie Squiggle* is by [Snowfro](https://www.snowfro.com/projects/chromie-squiggle) (Art Blocks #0). This is an unofficial fan project, not affiliated with or endorsed by Snowfro or Art Blocks.

![A moving squiggle on a candle chart, stepping through the background greys](controls.gif)

## Install

1. Download this repository (Code > Download ZIP) and unzip it, then open chrome://extensions and turn on Developer mode.
2. Load unpacked > select the `extension` folder.
3. Reload any chart tabs that were already open.

The toolbar popup has an on/off switch, a switch for the current site, and the types: Normal, Slinky, Fuzzy, Ribbed, Bold, Pipe and Hyper (HyperRainbow). Mix, the default, gives each chart its own 32-byte hash, so types and colours come up at the script's own odds. A chart keeps its squiggle when the page reloads.

## What it changes

- Line and area charts: the line becomes the squiggle and the shading under it goes away.
- Candlestick and bar charts: the candles become a squiggle that swings between their highs and lows and ends on the latest price. A switch in the popup makes it follow closing prices only.
- Volume bars, axes, crosshairs, tooltips and moving averages over candles are left alone, though the squiggle can cover a thin line where they cross.

The squiggle is smoothed, so small wiggles are lost. Read exact prices from the axis or tooltip.

## Controls

These are the original's controls, for charts at least 200 by 100 pixels:

- **Click a chart** to start or stop its colours moving.
- **Up and down arrows** change the speed, from 0.1 to 20. Hold Shift for bigger steps.
- **Space** steps the background through the original's 20 greys, then back to the chart's own. Text and lines get lighter or darker to stay readable.

The chart still gets every click. Keys are only taken after you click a chart, and only while the pointer stays on it, so scrolling and the site's own shortcuts work as usual. The small button in a chart's bottom right corner, shown while you point at the chart, turns the controls off or on for every site. The popup has the same switch.

## What it can't change

- Charts that are image files, which some coin lists use for their small 7-day charts.
- Charts drawn with WebGL or inside a web worker.
- Chart pictures a site saves or copies from its canvas: they leave out the squiggle.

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
- `canvas.js` wraps the canvas drawing calls, holds back what looks like candles until it is sure, and puts the squiggle on a layer just above the chart.
- `svg.js` hides SVG chart lines and lays the squiggle in their place.
- `controls.js` handles movement, speed, backgrounds and the corner button. `bridge.js` saves the button's setting.

It makes no network requests and stores only its settings.

## Tests

In `tests/`, run `npm install`, then `npm run serve` in one terminal and `node more.js` or `node run.js mix` in another. `play.js` works the controls on eight charts, and `styles.js` draws every type. `fidelity.js` also needs the original script as `orig/museum.js` and p5.js 1.0.0 as `orig/p5.js`, which are not included.
