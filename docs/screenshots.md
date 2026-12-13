# Screenshot gallery

Captured **December 12, 2026**, from the app's templates, CSS and
JavaScript in headless Chromium. Screenshots use offline example data.

All accounts, item IDs, matches, prices and progress shown are synthetic.
External browser requests are intercepted or aborted. No trading, posting or
Discord action is performed. No credentials are loaded. Fixture artwork is
placeholder imagery; provider logos/badges keep their existing attribution.

## Preview a filtered export

![Preview a filtered export with example data](screenshots/popup.png)

## Configure drop-detection thresholds

![Configure drop-detection thresholds with example data](screenshots/drop-settings.png)

## Reproduce

Install `requirements-dev.txt` and Playwright Chromium in a desktop repository.
For the extension, install Python, Pillow and Playwright separately; its runtime
does not need Python packages. Run `python tools/capture_screenshots.py`.
The script uses the existing offline UI fixtures (or mocked Chrome APIs),
works from a disposable copy and writes PNGs to `docs/screenshots/`.

