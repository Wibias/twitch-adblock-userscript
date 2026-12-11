# Changelog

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
