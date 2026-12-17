# Build the store editions of Limdex Catalog

Use Python 3.12 with its standard library. Extract the source archive into a new directory. Open a terminal in the directory containing `tools` and `manifest.json` and run

```sh
python tools/package_stores.py --from-source
```

No network connection, Git repository, Node.js or third-party packages are required. Compare the SHA-256 of each ZIP in `build/stores` with the file submitted for the corresponding store. The build runs on Windows, macOS and Linux. For an exact reproduction, use the original extracted files with their original line endings.

- `limdex-catalog-firefox-1.3.0.zip` is the desktop Firefox extension.
- `limdex-catalog-chrome-1.3.0.zip` is the desktop Chrome extension.

The root manifest provides the shared name, version, popup and icons. Load the generated extension for testing. The source folder includes partial input files for an optional companion edition and cannot be loaded as an extension.

The builder generates the two manifests, removes the companion sections marked in `content.js` and `popup.js`, removes the staging button and gives Copy the primary button style. The store templates start the popup and isolated bridge only after opt-in. The builder uses stores/drop_build.py to replace the companion’s Drop Detection code with stores/drop_main.js. The isolated bridge calculates which items to hide. The upload includes the bundled value tiers, icons, styling and licenses. All browser code is readable JavaScript. No minification or external downloads are involved.

Open Limdex Catalog, choose **Allow filtering** and reload any open catalog tabs. Choose **Not now** to keep filtering off. Choose **Turn off** in the popup and reload existing tabs to stop. This preserves saved settings. Neither package runs in private windows. Both packages filter only the Rolimon’s catalog. The main script needs the page’s item table and filter function. The isolated script validates messages before returning item IDs to the popup. The only API permission is `storage` for preferences. There is no extension background task, local server connection or native host.

From the complete Git repository, run `python tools/package_stores.py` on a clean revision to build both extension ZIPs and the separate reviewer source ZIP with provenance and checksums. The reviewer ZIP uses LF line endings for text and preserves PNG files byte for byte.
