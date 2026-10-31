# Rolimons Catalog Custom Filters

![check](https://github.com/[prior-owner]/rolimons-extension/actions/workflows/check.yml/badge.svg)

Chrome (Manifest V3) extension for [rolimons.com](https://www.rolimons.com)
that adds real filtering to the catalog, remembers filter setups, flags price
drops, and exports the filtered item IDs straight into the Rolimons desktop app.

## Features

- **Custom filters** on `/catalog` — Upmark %, Total Copies, Hoarded %, Sellers, Owners
  (each with min/max), alongside the site's own filters
- **Saved filter setups** — name a setup (server, channel, message, attachments, interval)
  and reload it later; delete from the same dropdown
- **Drop detection** — hides listings whose price and RAP have collapsed below the
  previous value tier; editable tiers wholesale from a pasted `Values.txt`
- **Initial tiers** - bundled `Values.txt` is a fixed copy from Trade Bot's
  `data/Values.txt`. It fills empty tier settings once, preserves existing lists,
  and never syncs later Trade Bot edits or replaces later extension edits.
- **Export** the filtered item IDs — copy, download, or **App Export** directly into the
  Rolimons App's snipe list through a native messaging host

## Screenshots

| Export popup | Catalog filters |
|---|---|
| ![Popup](docs/popup.png) | ![Catalog filters](docs/catalog-filters.png) |

Saved setups (delete lives in the same dropdown) and Drop Detection:

![Saved setups](docs/saved-setups.png)

![Drop detection](docs/drop-detection.png)

![demo](docs/demo.gif)

## Install (unpacked)

1. Open `chrome://extensions` and enable **Developer mode**
2. **Load unpacked** → select this folder
3. Copy the extension ID Chrome assigns
4. Run `install_host.bat` and paste the ID (registers the native messaging host)
5. Reload the extension

## Files

| file | purpose |
|---|---|
| `manifest.json` | extension manifest |
| `content.js` | ISOLATED-world content script: filters, saved configs, column UI |
| `bridge.js` | relays popup requests into the page's MAIN world |
| `popup.html` / `popup.js` / `popup.css` | export popup (Copy, Download, App Export) and settings |
| `profile.js` | applies saved setups on profile pages |
| `deals_uncap.js` | MAIN-world hook that lifts the deals-page item cap |
| `filter_grid.html` | filter grid markup |
| `rolimons_sync_host.py` + `install_host.bat` / `run_host.bat` | native messaging host (App Export) |

## Notes

- **App Export** requires the Rolimons App; everything else works standalone.
- No telemetry, no external servers: all state is local (extension storage +
  the app's own `config.json`).

## License

MIT — see [LICENSE](LICENSE).
