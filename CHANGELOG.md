# Changelog

## 37.8.0

- Skip hidden Twitch helper iframes and `clips.twitch.tv` / clip pages to avoid running duplicate instances or interfering with clip playback and editing.
- Expand the backup player chain (`site`, `site-IOS`, `channel_home_live`, `dashboard`, `popout`, `mobile_web`, `embed`, with optional `autoplay` 360p fallback), add per-type failure cooldowns, and pin working Source/Mobile backups per stream session without pinning `autoplay`.
- Request backup playback tokens signed out by default with a separate worker device ID and automatic per-channel signed-in fallback (for example on subscriber-only streams), controllable via `getBackupTokensSignedOut()` / `setBackupTokensSignedOut(enabled)`.
- Add early ad release to drop trailing ad blocks once enough live segments follow while advancing `MEDIA-SEQUENCE` accordingly.
- Add automatic reload cooldown/cap, offline guarding, and a relaxed ~4s stall threshold to reduce unnecessary reload loops, and expose the new recovery and backup-auth state in `vaftStatus()` and Diagnostics.

## 37.7.0

- Process signed HLS renditions and master playlists with or without query parameters. Recover from stale renditions and empty backup responses, and clear outdated ad and fallback status.
- Preserve playlist response metadata across rewrites and keep the message bridge active after recoverable worker errors.
- Skip unnecessary header parsing on ordinary requests, preserve unrelated GraphQL operations and let blocked XHR objects be reused safely.
- Reconnect quality selection to replacement players, preserve playback above 1440p and restore the original display style of recycled ad videos.
- Keep both settings in sync without rewriting idle controls. Add German labels, improve keyboard and narrow-screen use, and show live, redacted CSAI counts in Diagnostics.

## 37.6.5

- Identify Wibias as the current maintainer in userscript managers while preserving upstream attribution and the MIT license in the distributed script.
- Keep the existing userscript name, namespace and automatic update URLs unchanged.

## 37.6.4

- Add an optional local playback diagnostics panel with an explicit copy action. The summary excludes URLs, account/channel names and request headers; no telemetry is sent.
- Validate that userscript changes increase the version in pull requests.
- Prepare versioned userscript assets as GitHub release drafts without changing the existing automatic update feed.

## 37.6.3

- Bound worker-to-page playback-token requests with a timeout and cancel pending requests when the worker retires.
- Restrict bridged requests to the expected Twitch playback-token endpoint and operation.
- Add an opt-in native tab visibility mode and skip buffering recovery while the actual tab is hidden in either mode.

## 37.6.2

- Preserve the saved Twitch quality preference when applying automatic quality through the player API.
- Allow automatic selection of 1440p60 even when playback is already at 1080p, when enabled and offered by the player.

## 37.6.1

- Automatic quality selection uses the player API without opening Twitch's settings menu.
