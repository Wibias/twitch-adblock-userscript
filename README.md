# Twitch Adblock Userscript

Maintained Twitch ad-blocking userscript based on the archived `vaft` implementation from [pixeltris/TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions).

This maintained version keeps the original HLS interception approach, ports proven fixes from maintained descendants, and adds reliability hardening, safer codec handling, standalone ad-video resilience, configurable fallback behavior, automatic quality handling, and runtime diagnostics.

## Install

1. Install [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/).
2. Disable or remove any other `vaft` copy first, including userscripts or the uBO `vaft-ublock-origin.js` scriptlet. A different filename will not be replaced automatically.
3. Open **[twitch-adblock.user.js](https://raw.githubusercontent.com/Wibias/twitch-adblock-userscript/main/twitch-adblock.user.js)** and confirm installation.

Updates are delivered through the userscript `@version` metadata.

Existing installations keep their current automatic update feed. For a version-pinned install or rollback, download the userscript asset from the desired [published GitHub release](https://github.com/Wibias/twitch-adblock-userscript/releases), when available. Do not install two copies. Reinstalling an older asset does not pin the automatic update feed; turn off updates for that copy if you intend to stay on an older version.

When `twitch-adblock.user.js` changes on `main`, **Prepare draft release** runs automatically (and can also be triggered manually), derives the version from the userscript, runs the checks, and attaches the exact file to a draft release. Review its notes and publish the draft manually.

> The internal `ourTwitchAdSolutionsVersion=24` guard prevents multiple incompatible VAFT copies from running at the same time. It is not the public release version.

## Features

### VAFT core

- Detects Twitch stitched-ad HLS playlists.
- Tries clean backup player feeds (`site`, `site-IOS`, `channel_home_live`, `dashboard`, `popout`, `mobile_web`, `embed`) while preserving resolution and codec family where possible, with optional `autoplay` 360p fallback.
- Tracks per-type failure cooldowns and pins working Source/Mobile backup types per stream session (never pinning `autoplay`).
- Requests backup playback tokens signed out by default with an isolated worker device ID and automatic per-channel signed-in fallback when a channel requires authentication.
- Drops trailing ad blocks early (`EarlyAdRelease`) once enough live segments follow and advances `MEDIA-SEQUENCE` accordingly.
- Strips remaining ad segments when required.
- Treats AVC, HEVC, and AV1 explicitly instead of assuming every high-quality stream is AVC/HEVC.
- Never injects the hard-coded AVC blank segment into an HEVC/AV1 playlist.
- Reloads the player only when necessary (with automatic reload cooldown/cap and offline guard), otherwise uses pause/play recovery after ads.
- Skips hidden Twitch helper iframes and clip pages (`clips.twitch.tv` and `/<channel>/clip/<slug>`).

### Standalone Twitch ad videos

Twitch can render client-side ad `<video>` elements beside the player or in chat, outside the HLS stream VAFT normally processes.

The maintained userscript:

- identifies these standalone videos by Twitch's `media-amazon.com` ad-CDN source;
- hides, mutes, and pauses them without targeting the real player;
- avoids treating the first `<video>` in DOM order as the primary stream;
- restores a video node if Twitch later recycles it for normal content;
- routes auto-quality and visibility recovery through the actual player video.

### Ad fallback mode

The control bar appears beside Twitch's **Share** button. It uses German, French or English based on the browser language. The two settings are independent and wrap as groups when space is limited.

- **360p**: use the 360p backup stream if both Source backup feeds still contain ads.
- **Source**: never intentionally downscale to 360p. If all Source feeds are tainted, the picture may freeze until the ad window ends.

The setting is stored as `localStorage.adBackupMode` and synchronized between tabs. If browser storage is unavailable, the controls still work in the current page.

Console API:

```js
setAdBackupMode('360p')
setAdBackupMode('source')
getBackupTokensSignedOut()
setBackupTokensSignedOut(true)
setBackupTokensSignedOut(false)
```

`setBackupTokensSignedOut` is persisted as `localStorage.vaftBackupTokensSignedOut` (`on` by default) and synchronized across tabs. When signed-out backup tokens are rejected by a channel (for example subscriber-only or restricted streams), VAFT automatically falls back to signed-in backup requests for that stream session.

### Automatic quality

The same control bar includes **Auto / Off** quality handling.

When enabled, VAFT prefers:

```text
1440p60 > 1080p60 > 1440p > 1080p
```

When enabled, the script can select 1440p60 even if playback is already at 1080p. It leaves higher resolutions such as 2160p alone. It uses the player API without opening the settings menu or overwriting the saved Twitch quality preference. It retries temporary failures and checks again when Twitch replaces the video, even on the same channel.

Console API:

```js
setAutoQuality('on')
setAutoQuality('off')
getAutoQuality()
```

### Playback recovery

- Suppresses Twitch ad banner/countdown UI.
- Uses pause/play after an ad when a full reload is unnecessary.
- Releases trailing ad blocks early once live segments resume, reducing wait time and avoiding unnecessary reloads.
- Applies an automatic reload cooldown/cap and pauses recovery while offline (`navigator.onLine === false`) to prevent reload loops.
- Uses a relaxed ~4s stall threshold before triggering buffering recovery.
- Reloads after stripped segments or enhanced-codec transitions when required.
- After returning to a backgrounded tab, catches up excessive live latency with pause/play when needed.
- Avoids injecting VAFT hooks a second time into a Twitch worker that already carries them.

### Native tab visibility (compatibility option)

To leave Twitch's native visibility events and properties intact, run `localStorage.setItem('vaftNativeVisibility', 'on')` in the Twitch tab and reload. Remove that key and reload to restore the default compatibility mode. The script skips buffering recovery while the actual tab is hidden in either mode.

## CSAI diagnostics and optional blocking

Twitch also makes client-side ad requests to `edge.ads.twitch.tv`. These requests are outside the HLS/SSAI path.

Since 37.6.0, VAFT observes and counts these requests for both `fetch` and `XMLHttpRequest`. **Blocking is off by default.** This gives useful field diagnostics without automatically taking on the detection/compatibility trade-off of network-level CSAI blocking.

Enable blocking explicitly:

```js
setCsaiBlocking(true)
```

Disable it again:

```js
setCsaiBlocking(false)
```

Check the current setting:

```js
getCsaiBlocking()
```

The setting is persisted as:

```text
localStorage.twitchAdSolutions_blockCsaiAdRequests
```

When enabled, matching Fetch requests reject like a network failure and matching XHR requests finish with a network-error-style `status: 0` path. Non-CSAI requests, including Twitch GQL, continue through the normal hook.

## Diagnostics

Open **Diagnostics** beside **Share** for a local summary that updates while open. It includes the current modes, player activity, tracked worker count and CSAI request and blocking counts. **Copy diagnostics** copies only this summary. If the browser denies clipboard access, the text is selected for manual copying. Press Escape to close the panel.

The summary excludes URLs, channel names, request headers and tokens. No telemetry is sent by the userscript. The console API below includes the current channel, so review its output before sharing it.

Run this in the Twitch page console:

```js
vaftStatus()
```

Example:

```js
{
  version: '37.8.0',
  workerCount: 2,
  backupMode: '360p',
  backupTokensSignedOut: true,
  autoQuality: 'on',
  blockCsaiAdRequests: false,
  offline: false,
  reloadCooldownActive: false,
  reloadsSuppressed: 0,
  csai: {
    total: 3,
    blocked: 0,
    allowed: 3,
    fetch: 2,
    xhr: 1,
    preroll: 1,
    midroll: 2,
    unknown: 0
  },
  channel: 'examplechannel',
  showingAd: false,
  strippingSegments: false,
  backupPlayerType: null,
  backupTokenMode: 'signed-out',
  pinnedBackupPlayerType: 'site',
  backupCooldownCount: 0,
  earlyAdReleases: 0,
  lastPlayerReload: 1729200000000,
  numStrippedAdSegments: 0,
  isMidroll: false,
  lastUpdate: 1729200001000
}
```

Fields:

- `workerCount`: currently tracked Twitch workers.
- `backupMode`: current Source/360p fallback policy.
- `backupTokensSignedOut`: whether signed-out backup token requests are enabled.
- `autoQuality`: automatic quality mode.
- `blockCsaiAdRequests`: whether optional CSAI network blocking is enabled.
- `offline`: whether the browser currently reports being offline.
- `reloadCooldownActive`: whether automatic reload cooldown is currently active.
- `reloadsSuppressed`: count of automatic reloads suppressed by cooldown, cap, or offline guard.
- `csai.total`: observed `edge.ads.twitch.tv` requests in this page session.
- `csai.blocked` / `csai.allowed`: observed requests split by action.
- `csai.fetch` / `csai.xhr`: observed requests split by transport.
- `csai.preroll` / `csai.midroll` / `csai.unknown`: observed requests split by break type.
- `channel`: channel reported by the active worker stream state.
- `showingAd`: whether the worker currently sees an HLS ad window.
- `strippingSegments`: whether HLS ad segments are currently being stripped.
- `backupPlayerType`: active backup player type, such as `site`, `site-IOS`, `popout`, or `autoplay`.
- `backupTokenMode`: auth mode used for the latest backup token (`signed-out` or `signed-in`).
- `pinnedBackupPlayerType`: Source/Mobile backup type currently pinned for this stream session.
- `backupCooldownCount`: number of backup player types currently in failure cooldown.
- `earlyAdReleases`: number of ad blocks released early once live segments resumed.
- `lastPlayerReload`: timestamp of the most recent VAFT-triggered player reload.
- `numStrippedAdSegments`: number of stripped ad segments in the current state.
- `isMidroll`: whether the current worker ad state is a midroll.
- `lastUpdate`: timestamp of the most recent worker-to-page diagnostics update.

Since 37.4.1, the HLS stream fields come from the worker that actually processes the playlists instead of the page-local `StreamInfos` copy.

Debug helpers:

```js
simulateAds(1)          // simulate backup-player depth
simulateAds(0)          // disable simulation
allSegmentsAreAdSegments()
reloadTwitchPlayer()
```

## Troubleshooting

### Script appears inactive

Make sure no second VAFT-based userscript or uBO scriptlet is loading first. The internal conflict guard intentionally disables duplicate copies.

Check:

```js
vaftStatus()
```

A non-zero `workerCount` means the worker hook is active.

### Ads cause a quality drop

Use **Source** mode if you prefer freezing over falling back to the 360p backup feed:

```js
setAdBackupMode('source')
```

Switch back with:

```js
setAdBackupMode('360p')
```

### Side/chat ad slot appears

Check `vaftStatus().csai`. A rising CSAI counter with no corresponding HLS `showingAd` state indicates client-side ad activity that the playlist layer does not see.

Standalone `media-amazon.com` ad videos are hidden automatically. If you explicitly want to test network-level CSAI blocking as well:

```js
setCsaiBlocking(true)
```

If Twitch behavior becomes worse, disable it again and include the `csai` counters in the bug report.

### Player hangs, goes black, or reloads unexpectedly

Capture `vaftStatus()` while the issue is happening and include relevant console messages. In particular, note:

- `channel`
- `showingAd`
- `strippingSegments`
- `backupPlayerType`
- `lastPlayerReload`
- `numStrippedAdSegments`
- `blockCsaiAdRequests`
- `csai`
- `lastUpdate`

For HEVC/AV1 issues, also mention the selected Twitch quality and browser.

## Reliability hardening

Compared with the archived VAFT 37.0.0 baseline, this maintained version includes fixes and hardening such as:

- Safe handling when `SERVER-TIME` is missing.
- Correct application of ad tracking URL rewrites.
- Playlist request failures reject instead of hanging forever.
- Reduced React-tree scanning on pages without video.
- Safe cached playlist freshness checks through `getFirstM3u8Url()`.
- Native hidden-tab detection preserved even though Twitch visibility state is patched.
- Fetch handling supports strings, `Request`, `URL`, `Headers`, and missing `init` values more safely.
- Malformed PlaybackAccessToken JSON no longer breaks the fetch hook.
- Worker blob URLs are revoked after construction.
- Explicitly terminated workers are removed from tracking. A recoverable worker error leaves the message bridge active.
- Worker-to-page fetch requests time out after 15 seconds instead of leaking forever.
- Workers already containing VAFT hooks are not injected a second time.
- The worker handles signed media playlists and master URLs with or without a query string, including Fetch `Request` and `URL` inputs. If an old rendition is unreachable, the worker can use the newly fetched master.
- Unchanged playlists retain their original responses. Rewritten playlists preserve the response URL, status and media type while dropping stale byte counts and validators.
- Missing or mixed-order codec metadata is tolerated.
- AVC, HEVC, and AV1 are classified explicitly.
- Same-family backup renditions are preferred before cross-codec fallback.
- Enhanced-codec playlists never receive the AVC blank segment.
- Standalone Twitch ad videos cannot become the primary-video target merely because of DOM order.
- Recycled ad video nodes are restored when Twitch reuses them for content.
- `RequestedAds` is bounded to avoid unbounded growth.
- Auto-quality retries after transient failures and always clears its busy state.
- Worker-side runtime state is bridged into `vaftStatus()`.
- CSAI requests are counted by transport and break type, with optional explicit network blocking.

## Development

Run the regression checks with:

```bash
node check.js
```

The suite covers fetch normalization, generated worker code, HLS parsing, codec-family safety, enhanced-segment handling, worker lifecycle behavior, standalone-video targeting/restoration, CSAI Fetch/XHR handling, auto-quality state, and runtime diagnostics.

With Playwright and its Chromium and Firefox binaries installed, run the browser checks from the repository root. Supply the path to your Playwright installation's `index.mjs`.

```bash
node check-browser.mjs /path/to/node_modules/playwright/index.mjs chromium firefox
```

These checks use isolated browser contexts and local responses for Twitch requests. They cover a real Web Worker, channel and player replacement, keyboard controls, tab synchronization, narrow layouts and redacted copying. They do not measure ad delivery on live Twitch streams.

Versioning:

- `@version` is the public userscript release version and must be bumped for user-visible changes.
- `ourTwitchAdSolutionsVersion=24` is an internal compatibility/conflict guard and should only change if that protocol changes.

Typical release flow:

```bash
node check.js
git commit
git tag vX.Y.Z
git push
git push origin vX.Y.Z
```

## Provenance

This repository is a focused maintained userscript, not a full fork of the original `TwitchAdSolutions` repository structure.

Lineage:

```text
pixeltris/TwitchAdSolutions vaft 37.0.0 (archived)
        -> proven fixes from maintained descendants
        -> Wibias/twitch-adblock-userscript reliability and diagnostics work
```

The archived upstream remains the baseline and primary provenance source. Wibias maintains this distribution; credit is preserved for 0rpi, the original VAFT contributors, and VideoAdBlockForTwitch contributors. The distributed userscript includes the original MIT copyright and license notices.

## Limits

- Targets Twitch pages under `*.twitch.tv`, primarily desktop `www.twitch.tv`.
- CSAI network blocking is experimental and intentionally opt-in.
- Page-context code cannot control every browser-, extension-, or cross-origin-frame behavior Twitch may use.
- Twitch changes its player and delivery stack frequently, so breakage can happen without warning.
- This project is not affiliated with Twitch.

Credits: [0rpi](https://github.com/0rpi/twitch-adblock-userscript), [pixeltris/TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions) and [VideoAdBlockForTwitch](https://github.com/cleanlock/VideoAdBlockForTwitch#credits).

License: [MIT](LICENSE)
