# Rolimons Catalog Custom Filters

A Chrome Manifest V3 extension for catalog filtering, saved setups,
price-drop criteria and export to the Rolimons desktop app.

![Export popup with example IDs](docs/screenshots/popup.png)

## Features

- Additional catalog criteria for upmark, copies, hoarding, sellers and owners.
- Saved filter setups and configurable drop-detection tiers/tolerances.
- Copy/download of filtered item IDs.
- **Stage** an export through native messaging; the desktop app applies it
  later. Staging does not immediately replace the active tracked-item list.

## Install unpacked

1. Open `chrome://extensions` and enable Developer mode.
2. Load this folder using **Load unpacked**.
3. Copy the extension ID assigned by Chrome.
4. Run `install_host.bat` and provide your own extension ID if desktop staging
   is needed. Keep the extension and desktop app in the sibling layout below.
5. Reload the extension and the catalog page.

```text
workspace/
  Rolimons Ecosystem/   # qinaustin-star/rolimons-app
  Rolimons Extension/   # this repository
```

The native host uses Python from the installed host launcher. Basic catalog
filtering and copy/download do not require the desktop app or native host.
No account configuration or generated host registration is included here.

## Checks

```text
node --test test/ux_proposals.test.js
```

See [screenshots](docs/screenshots.md), [validation](docs/validation.md) and
[architecture](docs/architecture.md). Screenshots render the actual popup
using mocked browser APIs and example IDs. Authenticated/live-site behavior
was not established by those screenshots.

This extension is separate from the Trade Bot credential-sync extension.
It is not affiliated with Roblox or Rolimons.

[Ecosystem](https://github.com/qinaustin-star/trading-ecosystem)
· [Attribution](docs/attribution.md) · [Security](SECURITY.md)
· [MIT license](LICENSE)
