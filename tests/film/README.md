# Opening and home page checks

[Issue #47](https://github.com/Special-Rapid/snkisk.com/issues/47) covers the existing [opening](../../src/components/motion-led/README.md) and the link back to the top of the home page. Use two trusted local builds. The runner executes both sites in Chromium. It does not need credentials, cloud access or a production URL.

## Run a comparison

Use Node 22.23.4, FFmpeg and ffprobe. Build a clean copy of the base separately. From the task checkout, set `BASE` to the full commit ID to compare.

```sh
dir=$(mktemp -d)
git worktree add --detach "$dir/base" "$BASE"
(cd "$dir/base" && npm ci --ignore-scripts && npm run build)
npm ci --ignore-scripts
npm run build
npx --no-install playwright install chromium
npm run qa:film -- "$dir/base/dist"
git worktree remove "$dir/base"
```

Keep the existing unit, profile and reduced motion tests. On the Ubuntu runner, Lighthouse opens the installed stable Chrome with its normal sandbox. The other browser tests use Playwright Chromium. The [workflow](../../.github/workflows/film.yml) builds the PR base and head, the previous and new main commits, or a manually selected pair. Each CI report records both SHAs. A local run labels the builds as local unless you set `FILM_BASE_SHA` and `FILM_HEAD_SHA`.

Both servers bind to loopback and serve built HTML, CSS and JavaScript. The browser receives seven synthetic images with distinct marks and uses platform fonts. Unexpected media requests fail the check. This setup excludes CDN availability, real image content, font delivery and live traffic.

## Inspect the results

Each run creates a separate `output/film/run-*` directory. CI retains these files for six days.

- `comparison.json` lists portrait and landscape captures at 14 matching moments from 0 to 9,279 ms, including both sides of the transition to the home page. The [Playwright clock](https://playwright.dev/docs/clock) holds each moment and the test reads the rendered elapsed time back. The exact count includes antialiasing. The second count uses a 0.1 threshold and discounts antialiasing. Inspect every changed frame in the before, after and diff PNGs. Pixel differences alone never approve or reject a design.
- Watch both pairs of `base-*.webm` and `head-*.webm` (390 × 844 and 844 × 390) at normal speed. The video runs use the real clock. Review the reading holds, movement, handoff, console errors and frame intervals. Each video must decode at the expected size, last at least 9.2 seconds and contain over 100 frames. At four samples per second, at least four adjacent pairs must change luminance by 20 or more in at least 8% of a 48 × 96 thumbnail. This catches an empty or frozen recording. Compare the clocks separately because the two video files can have different recording lead times.
- The home checks cover the visible brand in the link name, keyboard focus and activation, persisted theme and language, system preferences, fallback language and reduced motion. Inspect focus and enlarged text PNGs at 320, 390, 768 and 1,440 CSS pixels. Check screen readers separately from the automated axe results.
- `performance.json` records three alternating mobile Lighthouse simulations for each build. Candidate medians must stay within LCP 2,500 ms, CLS 0.1, TBT 200 ms and 64 KiB of gzipped JavaScript in the home build (the `assets` directory). Each sample also reports the separate `profile-assets` scripts and the combined size. The home page does not load those standalone modules. These are project checks on synthetic content. Use [field measurements](https://web.dev/articles/vitals) for actual visits. [Total blocking time](https://developer.chrome.com/docs/lighthouse/performance/lighthouse-total-blocking-time) is a lab metric.
