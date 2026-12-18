# Report a security concern

Use the repository’s **Security** tab and **Report a vulnerability** if available. Otherwise email [privacy@limdex.app](mailto:privacy@limdex.app) with a short, redacted description and ask for a private follow-up. Do not put sensitive details in issues, discussions or pull requests.

Include the affected version or commit, platform, observed impact and steps using synthetic data. Remove account names, file paths, tokens, private URLs and metadata from images. Never attach settings, session files, raw logs, real trades or recipient lists. If access may have leaked, stop affected services, revoke sessions and rotate the exposed secrets at their providers. Deleting a file leaves earlier copies intact.

## Chrome Web Store and Firefox Add-ons builds

After you choose **Allow filtering**, the [standalone builds](stores/BUILD.md) read item IDs and statistics on the Rolimon’s catalog. The popup asks the active tab for matching IDs. The export preview receives only validated IDs or a status. When you open Drop Detection settings, the popup also reads catalog names, acronyms and IDs from the tab for local search. Only selected IDs are saved as exclusions. The website can change those IDs and any preferences in its own site storage. Use the preview to check the list. Copy and Download are user actions. The browser stores your choice, popup preferences and Drop Detection rules locally. Page scripts can see filtered results and the on-page toggle. New store builds do not copy thresholds or exception lists to the site. Previously saved site copies may remain. Keep personal details out of setup names and separators. Choose **Turn off** and reload open catalog tabs to stop filtering. Uninstall to remove extension settings and clear site data to remove old copies and saved filters. Clearing site data may also sign you out.

These builds request only storage. They omit the background service, staging host and other page integrations. The remaining sections refer to the companion build.

## Limdex Catalog data boundaries

Content scripts run on matching Rolimon’s catalog, deals and player pages. The website sees normal page requests. Page scripts can read site-local filter setups and hidden item IDs. Chrome extension storage holds preferences such as thresholds. Keep copied or downloaded ID lists private.

Catalog uses Chrome’s `alarms` permission to signal availability to Market on this computer. While Chrome is running, the extension sends a fixed message to `http://127.0.0.1:5100/api/extensions/presence/catalog` on install, update, startup and about once a minute. Chrome includes the extension origin. Any local process listening on this port can receive the signal. It contains no cookies, item IDs, filters or page URLs. Disable Catalog in Chrome to stop the signal.

In this source version the popup uses temporary active-tab access, extension storage and native messaging. **Stage** sends IDs and filters to the optional local Market host. It can change both source and packaged settings. The older v1.2.2 ZIP requests broader tabs access and its installer may register with additional browsers. This extension has no cookie permission. Credential Sync is a separate Trades helper.

To remove Catalog, remove it in Chrome and run `uninstall_host.bat` if you installed the current host. Check earlier browser registrations separately. Clear Rolimon’s site storage if you want to remove saved filters (this can also sign you out). Remove unwanted exports, staged data in Market and host logs separately.

## Testing and releases

Use disposable copies with blank settings, mock responses and external traffic blocked from startup. Treat executable files from forks as independent builds. Check the owner and repository against the [source instructions](README.md#verify-the-source-and-zip). Compare the ZIP with its matching `.zip.sha256` file and the commit in `BUILD.json` with your checkout. A matching hash alone cannot identify a publisher.
