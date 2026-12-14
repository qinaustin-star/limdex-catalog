# Limdex Catalog

Filter the Rolimon’s catalog in Chrome, save setups and export matching IDs. No desktop app is required.

![Preview of item IDs before export](docs/screenshots/popup.png)

[More offline examples](docs/screenshots.md) · [Architecture](docs/architecture.md) · [Limdex projects](https://github.com/qinaustin-star/trading-ecosystem)

## Verify a download

[Private releases](https://github.com/qinaustin-star/rolimons-extension/releases) require repository access. Check that the owner and repository match `qinaustin-star/rolimons-extension`. Compare the exact filename and tag, then run `Get-FileHash -Algorithm SHA256 .\rolimons-extension.zip` in PowerShell. On macOS use `shasum -a 256 rolimons-extension.zip` or on Linux use `sha256sum rolimons-extension.zip`. Match the entire digest to the one published for that ZIP before extraction. Stop on a mismatch. A fork or a local build has its own provenance. A checksum alone does not authenticate the publisher.

## Install in Chrome

1. Extract into a fresh folder. The private v1.2.2 ZIP already contains `Rolimons Extension`. For a flat source build, use that name for the folder you create. On `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Reload the Rolimon’s catalog. Set **Custom Filters**, open the extension and check the ID preview. Choose **Copy** or **Download**.

## Optional Windows staging

The old v1.2.2 installer attempts registration for several browsers and machine-wide locations. For current-user Chrome registration, [build the current source](#build-and-test) and check that the extracted folder includes both `register_host.py` and `uninstall_host.bat`.

1. Place `Rolimons Extension` beside `Rolimons Ecosystem` before loading this build in Chrome. Moving it can change its assigned ID.
2. With Python 3.12 on PATH, run `install_host.bat` from that folder with its assigned ID. Restart Chrome and reload the catalog.
3. **Stage** writes a pending list to Market. In **Adurite Deals → Extension**, choose **Load staged items** to apply it.

Catalog does not need Credential Sync. See [permissions and removal](SECURITY.md).

## Build and test

Run these commands in the repository root with Node.js 22 or newer and Python 3.12. The packager writes `build/rolimons-extension.zip`.

```powershell
node --test test/ux_proposals.test.js
python -m unittest discover -s test
python tools/package_extension.py
```

[History](https://github.com/qinaustin-star/rolimons-extension/commits/main/) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party terms](docs/attribution.md)
