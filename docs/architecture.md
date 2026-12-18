# Architecture

The [Chrome and Firefox store builds](../stores/BUILD.md) use an isolated
`stores/bridge.js` on the catalog page. The popup requests numeric IDs from
that tab. The page applies pending filter edits before returning the list.
Configs and excluded IDs use the website’s local storage. The popup keeps
theme and separator choices in its own origin. The isolated bridge keeps Drop Detection
rules in extension storage and passes only the IDs to hide to the page.
For the exclusion picker, the popup requests catalog names, acronyms and
IDs from the active catalog. It searches locally and saves only selected IDs. These builds have no
background worker, native messaging, Deals or player page scripts.

## Chrome companion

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
