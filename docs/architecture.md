# Architecture

`content.js` runs in the catalog page's MAIN world. `bridge.js` relays between
the extension and that page. `popup.html`, `popup.css` and `popup.js` implement
export preview and drop-detection settings. `profile.js` and `deals_uncap.js`
support their corresponding page integrations.

`presence.js` is a Manifest V3 service worker. It schedules one named Chrome
alarm and posts a fixed availability message to Market over loopback. The
worker omits credentials, refuses redirects and ignores responses. Market
can use recent signals to show Catalog. Detection does not establish the
identity of the sender or verify the Windows staging host.

`rolimons_sync_host.py` receives native messages and stages IDs/filter data in
the desktop app's local configuration. Generated host-registration files and
runtime configuration are not part of this repository.

The extension stores its preferences locally. Visiting third-party sites
still makes those sites' normal requests; no claim of a completely offline
live catalog is implied.
