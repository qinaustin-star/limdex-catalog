# Architecture

`content.js` runs in the catalog page's MAIN world. `bridge.js` relays between
the extension and that page. `popup.html`, `popup.css` and `popup.js` implement
export preview and drop-detection settings. `profile.js` and `deals_uncap.js`
support their corresponding page integrations.

`rolimons_sync_host.py` receives native messages and stages IDs/filter data in
the desktop app's local configuration. Generated host-registration files and
runtime configuration are not part of this repository.

The extension stores its preferences locally. Visiting third-party sites
still makes those sites' normal requests; no claim of a completely offline
live catalog is implied.
