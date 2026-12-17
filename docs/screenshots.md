# Offline examples

These captures use the Chrome companion interface and fictional data. The Chrome and Firefox store editions omit **Stage**. Browser requests go to in-memory fixtures. No sign-in, trade, ad, message or native session transfer is needed.

The Custom Filters example runs the extension’s content script in a minimal offline host layout. The popup uses mock Chrome APIs.

## Set custom filters in the offline host fixture

![Set custom filters in the offline host fixture](screenshots/filters.png)

## Check the export

![Check the export](screenshots/popup.png)

## Change the separator

![Change the separator](screenshots/comma-list.png)

## Adjust drop detection

![Adjust drop detection](screenshots/drop-settings.png)

## Reproduce

In a clean checkout, install Python 3.12, Pillow and Playwright. Run `python -m playwright install chromium` and `python tools/capture_screenshots.py`. The script renders a disposable copy and records the PNG digests in [the screenshot manifest](screenshots/manifest.json).
