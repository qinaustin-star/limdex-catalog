# Limdex Catalog

Filter the Rolimon’s catalog, save setups and export matching item IDs. No desktop app is required.

![Chrome companion preview with five example item IDs and optional Stage](docs/screenshots/popup.png)

[More offline examples](docs/screenshots.md) · [Architecture](docs/architecture.md) · [Limdex projects](https://github.com/qinaustin-star/limdex)

## Browser store editions

The [store builds](stores/BUILD.md) for desktop Chrome and Firefox filter the Rolimon’s catalog and export IDs. They run on the catalog page only. The only API permission is local storage. Both include saved setups, item exclusions and Drop Detection. **Clear** restores hidden items and switches off Drop Detection. Thresholds and the Drop Detection toggle apply across saved setups.

Store builds omit Deals and player page changes, Market detection and Windows staging. Use one edition at a time. Open the toolbar popup and choose **Allow filtering**, then reload the [catalog](https://www.rolimons.com/catalog) after installing. **Not now** leaves filtering off. To withdraw permission, choose **Turn off** and reload open catalog tabs. Saved data stays in place. Neither store build runs in private windows. Open **Custom Filters**, try **Min Sellers** of 5 and open the toolbar popup. If no items match, choose **Clear** and try again.

In **Configs**, enter a new name and press Enter or choose **Add**. Use **Save** next to a name to update it. **Load** restores that setup. **Remove** lets you hide items by clicking them. Select **Remove** again to follow item links normally. Choose **Clear** to reset the search and filters and show hidden items. Your named setups stay saved.

For ages 13 and up. If you’re 13–17, a parent or guardian must review and accept the [terms](https://limdex.app/docs-terms.html) with you. See [privacy and removal](SECURITY.md#chrome-web-store-and-firefox-add-ons-builds). The following build and install steps cover the **separate Chrome companion ZIP**.

## Drop Detection exclusions

Open the catalog and choose the gear in the popup. Search **Exclusions** by name, acronym or ID, choose an item and press **Save**. Choose a selected item again to remove its exemption. Exemptions keep items eligible for other filters. Drop Detection uses 41 fixed value tiers through 100,000, including tiers with no current listings.

## Verify the source and ZIP

Build Catalog from source to inspect the extension before loading it in Chrome. With repository access, check the owner and project against `qinaustin-star/limdex-catalog`. Start in an empty folder and save the commit ID.

```powershell
git clone https://github.com/qinaustin-star/limdex-catalog.git "Rolimons Extension"
Set-Location -LiteralPath "Rolimons Extension"
git rev-parse HEAD
```

Follow the instructions below to [build the extension](#build-and-test). In PowerShell, run these commands from the checkout where you built the ZIP.

```powershell
(Get-FileHash -Algorithm SHA256 .\build\rolimons-extension.zip).Hash
Get-Content -LiteralPath .\build\rolimons-extension.zip.sha256
```

On macOS, run `shasum -a 256 build/rolimons-extension.zip`. On Linux, use `sha256sum build/rolimons-extension.zip`. Compare the result with `build/rolimons-extension.zip.sha256`.

Compare all 64 hexadecimal characters before extracting. Check that `commit` in the extracted `BUILD.json` matches the revision you built. Stop if either check fails. A matching hash alone cannot identify the publisher.

## Install in Chrome

1. Extract the ZIP into a new `Rolimons Extension` folder outside the checkout. On `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Reload the Rolimon’s catalog. Set **Custom Filters**, open the extension and check the ID preview. Choose **Copy** or **Download**.

If you use Limdex Market, open **Settings → Extensions** to check the connection. While Chrome is running, Catalog sends a [local availability signal](SECURITY.md#limdex-catalog-data-boundaries) about once a minute. Market shows **Adurite Deals → Catalog** when it detects Catalog or has staged items. You can still review saved items after you close Chrome.

## Optional Windows staging

Adurite features in Market are for adults **18+** only. Detection works without a staging host. To send items from Chrome to Market, set up the host separately.

The old v1.2.2 installer attempts registration for several browsers and machine-wide locations. For current-user Chrome registration, [build the current source](#build-and-test) and check that the extracted folder includes both `register_host.py` and `uninstall_host.bat`.

1. Place `Rolimons Extension` beside `Rolimons Ecosystem` before loading this build in Chrome. Moving it can change its assigned ID.
2. With Python 3.12 on PATH, run `install_host.bat` from that folder. When prompted, enter the ID for your unpacked Limdex Catalog on `chrome://extensions`. Restart Chrome and reload the catalog.
3. **Stage** writes a pending list to Market. In **Adurite Deals → Catalog**, choose **Load staged items** to apply it.

Catalog does not need Credential Sync. See [permissions and removal](SECURITY.md).

## Build and test

Run these commands in the repository root with Node.js 22 or newer and Python 3.12. The packager writes `build/rolimons-extension.zip`.

```powershell
node --test test/*.test.js
python -m unittest discover -s test
python tools/package_extension.py
```

[History](https://github.com/qinaustin-star/limdex-catalog/commits/main/) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party terms](docs/attribution.md)
