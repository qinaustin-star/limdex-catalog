# Catalog Extension for Rolimons

[![Checks](https://img.shields.io/badge/Checks-GitHub_Actions-2088FF)](https://github.com/qinaustin-star/rolimons-extension/actions)
![Chrome](https://img.shields.io/badge/Chrome-Manifest_V3-4285F4) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A Chrome extension for catalog filters, saved setups, drop-detection criteria
and export to the Rolimons desktop app.

[Download extension](https://github.com/qinaustin-star/rolimons-extension/releases/latest) · [Trading Ecosystem](https://github.com/qinaustin-star/trading-ecosystem)

![Export popup](docs/screenshots/popup.png)

*Example data. [More screenshots](docs/screenshots.md).*

## Features

- Filter by upmark, copies, hoarding, sellers and owners.
- Save setups and configure drop-detection tiers/tolerances.
- Copy or download filtered item IDs.
- Stage IDs/filter settings in the desktop app through native messaging.

## Install

1. Download the extension ZIP from [Releases](https://github.com/qinaustin-star/rolimons-extension/releases/latest).
2. Extract into a folder named `Rolimons Extension`.
3. Open `chrome://extensions`, enable **Developer mode**, then **Load unpacked**.
4. Select that folder and reload the Rolimons catalog page.

For desktop staging, place it beside `Rolimons Ecosystem`, copy Chrome's
assigned extension ID, and run `install_host.bat`. Filtering and copy/download
work without the optional native host. Staging does not apply the export yet.

## Development

```text
node --test test/ux_proposals.test.js
python tools/package_extension.py
```

[Architecture](docs/architecture.md) · [Commit history](https://github.com/qinaustin-star/rolimons-extension/commits/main/)
· [Issues](https://github.com/qinaustin-star/rolimons-extension/issues)

Part of [Trading Ecosystem](https://github.com/qinaustin-star/trading-ecosystem).
This is separate from Trade Bot's credential-sync extension.

[Attribution](docs/attribution.md) · [Security](SECURITY.md) · [MIT license](LICENSE)
