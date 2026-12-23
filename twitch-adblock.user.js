// ==UserScript==
// @name         Twitch Adblock Userscript
// @namespace    https://github.com/0rpi/twitch-adblock-userscript
// @version      37.8.0
// @description  Blocks Twitch ads (fork of vaft from pixeltris/TwitchAdSolutions) with a 360p/Source ad fallback toggle and auto 1440p60/1080p60 quality (toggleable)
// @author       Wibias
// @license      MIT
// @homepageURL  https://github.com/Wibias/twitch-adblock-userscript
// @supportURL   https://github.com/Wibias/twitch-adblock-userscript/issues
// @updateURL    https://raw.githubusercontent.com/Wibias/twitch-adblock-userscript/main/twitch-adblock.user.js
// @downloadURL  https://raw.githubusercontent.com/Wibias/twitch-adblock-userscript/main/twitch-adblock.user.js
// @match        *://*.twitch.tv/*
// @exclude      *://clips.twitch.tv/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// ==/UserScript==
/*
 * Current maintainer: Wibias (https://github.com/Wibias/twitch-adblock-userscript)
 * Based on work by 0rpi, pixeltris/TwitchAdSolutions contributors, and
 * VideoAdBlockForTwitch contributors (https://github.com/cleanlock/VideoAdBlockForTwitch#credits).
 * Upstream: https://github.com/pixeltris/TwitchAdSolutions
 * Original userscript: https://github.com/0rpi/twitch-adblock-userscript
 *
 * MIT License
 *
 * Copyright (c) 2020-present TwitchAdSolutions Contributors
 * Copyright (c) 2026 0rpi
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
(function() {
    'use strict';
    function isTopFrame() {
        try {
            if ('frameElement' in window) {
                return window.frameElement === null;
            }
            return window.self === window.top;
        } catch {
            return false;
        }
    }
    function isClipPage() {
        try {
            const loc = window.location;
            if (!loc) return false;
            const host = (loc.hostname || '').toLowerCase();
            return host === 'clips.twitch.tv' || /\/clip\//i.test(loc.pathname || '');
        } catch {
            return false;
        }
    }
    function shouldRunInCurrentContext() {
        try {
            const loc = window.location;
            if (!loc) return true;
            const host = (loc.hostname || '').toLowerCase();
            const path = loc.pathname || '';
            if (host === 'clips.twitch.tv') return false;
            if (!isTopFrame()) {
                return host === 'player.twitch.tv' || host === 'embed.twitch.tv' || path.startsWith('/embed/');
            }
            return true;
        } catch {
            return true;
        }
    }
    if (!shouldRunInCurrentContext()) {
        return;
    }
    // Versioning note: @version above (37.x) is the public release number used by
    // Violentmonkey/Tampermonkey for auto-update. Bump it on every user-visible change.
    // ourTwitchAdSolutionsVersion below is an INTERNAL anti-conflict guard (upstream vaft
    // compat): only bump it if the conflict protocol with other vaft copies changes.
    const ourTwitchAdSolutionsVersion = 24;// Used to prevent conflicts with outdated versions of the scripts
    if (typeof window.twitchAdSolutionsVersion !== 'undefined' && window.twitchAdSolutionsVersion >= ourTwitchAdSolutionsVersion) {
        console.log("skipping vaft as there's another script active. ourVersion:" + ourTwitchAdSolutionsVersion + " activeVersion:" + window.twitchAdSolutionsVersion);
        return;
    }
    window.twitchAdSolutionsVersion = ourTwitchAdSolutionsVersion;
    function declareOptions(scope) {
        scope.AdSignifier = 'stitched';
        scope.ClientID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
        scope.BackupPlayerTypes = [
            'site',//Source
            'site-IOS',//Source (iOS platform)
            'channel_home_live',//Source
            'dashboard',//Source
            'popout',//Source
            'mobile_web',//Mobile
            'embed',//Source
            'autoplay',//360p
            //'picture-by-picture-CACHED'//360p (-CACHED is an internal suffix and is removed)
        ];
        scope.FallbackPlayerType = 'site';
        scope.BackupFailureCooldownMs = 20000;
        scope.PinBackupPlayerType = true;
        scope.BackupTokensSignedOut = true;
        scope.BackupGQLDeviceID = null;
        scope.ForceAccessTokenPlayerType = 'popout';
        scope.SkipPlayerReloadOnHevc = false;// If true this will skip player reload on streams which have 2k/4k quality (if you enable this and you use the 2k/4k quality setting you'll get error #4000 / #3000 / spinning wheel on chrome based browsers)
        scope.AlwaysReloadPlayerOnAd = false;// Always pause/play when entering/leaving ads
        scope.ReloadPlayerAfterAd = false;// After the ad finishes do a player reload instead of pause/play
        scope.PlayerReloadMinimalRequestsTime = 1500;
        scope.PlayerReloadMinimalRequestsPlayerIndex = 0;
        scope.HasTriggeredPlayerReload = false;
        scope.StreamInfos = Object.create(null);
        scope.StreamInfosByUrl = Object.create(null);
        scope.GQLDeviceID = null;
        scope.ClientVersion = null;
        scope.ClientSession = null;
        scope.ClientIntegrityHeader = null;
        scope.AuthorizationHeader = undefined;
        scope.SimulatedAdsDepth = 0;
        scope.PlayerBufferingFix = true;// If true this will pause/play the player when it gets stuck buffering
        scope.PlayerBufferingDelay = 800;
        scope.PlayerBufferingSameStateCount = 5;
        scope.PlayerBufferingDangerZone = 1;// The buffering time left (in seconds) when we should ignore the players playback position in the player state check
        scope.PlayerBufferingDoPlayerReload = false;// If true this will do a player reload instead of pause/play (player reloading is better at fixing the playback issues but it takes slightly longer)
        scope.PlayerBufferingMinRepeatDelay = 8000;// Minimum delay (in milliseconds) between each pause/play (this is to avoid over pressing pause/play when there are genuine buffering problems)
        scope.PlayerReloadCooldownMs = 30000;
        scope.PlayerReloadCapWindowMs = 60000;
        scope.PlayerReloadMaxPerWindow = 1;
        scope.EarlyAdRelease = true;
        scope.EarlyAdReleaseMinLiveSegments = 2;
        scope.PlayerBufferingPrerollCheckEnabled = false;// Enable this if you're getting an immediate pause/play/reload as you open a stream (which is causing the stream to take longer to load). One problem with this being true is that it can cause the player to get stuck in some instances requiring the user to press pause/play
        scope.PlayerBufferingPrerollCheckOffset = 5;// How far the stream need to move before doing the buffering mitigation (depends on PlayerBufferingPrerollCheckEnabled being true)
        scope.V2API = false;
        scope.IsAdStrippingEnabled = true;
        scope.AdSegmentCache = new Map();
        scope.AllSegmentsAreAdSegments = false;
        scope.WorkerFetchTimeoutMs = 15000;
        scope.BlockCsaiAdRequests = false;// CSAI observation is always on; active blocking is opt-in.
    }
    let isActivelyStrippingAds = false;
    let localStorageHookFailed = false;
    const nativeHiddenGetter = document.__lookupGetter__('hidden');
    const nativeWebkitHiddenGetter = document.__lookupGetter__('webkitHidden');
    function isDocumentActuallyHidden() {
        try {
            if (nativeHiddenGetter) {
                return nativeHiddenGetter.call(document) === true;
            }
            if (nativeWebkitHiddenGetter) {
                return nativeWebkitHiddenGetter.call(document) === true;
            }
        } catch {}
        return false;
    }
    window.vaftIsDocumentHidden = isDocumentActuallyHidden;
    const twitchWorkers = new Set();
    const csaiRequestStats = {
        total: 0,
        blocked: 0,
        allowed: 0,
        fetch: 0,
        xhr: 0,
        preroll: 0,
        midroll: 0,
        unknown: 0
    };
    function getCsaiRequestType(requestUrl) {
        if (typeof requestUrl !== 'string' || !/edge\.ads\.twitch\.tv/i.test(requestUrl)) return null;
        try {
            const parsed = new URL(requestUrl, 'https://www.twitch.tv/');
            if (parsed.hostname.toLowerCase() !== 'edge.ads.twitch.tv') return null;
            const breakPosition = parsed.searchParams.get('bp');
            if (breakPosition === 'midroll') return 'midroll';
            if (breakPosition === 'preroll') return 'preroll';
            return 'unknown';
        } catch {
            return null;
        }
    }
    function recordCsaiRequest(type, transport, blocked) {
        const normalizedType = type === 'preroll' || type === 'midroll' ? type : 'unknown';
        const normalizedTransport = transport === 'xhr' ? 'xhr' : 'fetch';
        csaiRequestStats.total++;
        csaiRequestStats[normalizedType]++;
        csaiRequestStats[normalizedTransport]++;
        csaiRequestStats[blocked ? 'blocked' : 'allowed']++;
        if (csaiRequestStats.total === 1 || csaiRequestStats.total % 10 === 0) {
            console.debug('[vaft] CSAI request', {
                type: normalizedType,
                transport: normalizedTransport,
                blocked: Boolean(blocked),
                total: csaiRequestStats.total
            });
        }
    }
    function getCsaiStatsSnapshot() {
        return {
            total: csaiRequestStats.total,
            blocked: csaiRequestStats.blocked,
            allowed: csaiRequestStats.allowed,
            fetch: csaiRequestStats.fetch,
            xhr: csaiRequestStats.xhr,
            preroll: csaiRequestStats.preroll,
            midroll: csaiRequestStats.midroll,
            unknown: csaiRequestStats.unknown
        };
    }

    let reportingWorker = null;
    const emptyRuntimeStatus = {
        channel: null,
        showingAd: false,
        strippingSegments: false,
        backupPlayerType: null,
        backupTokenMode: null,
        pinnedBackupPlayerType: null,
        backupCooldownCount: 0,
        earlyAdReleases: 0,
        lastPlayerReload: null,
        numStrippedAdSegments: 0,
        isMidroll: false,
        lastUpdate: null
    };
    const vaftRuntimeStatus = {...emptyRuntimeStatus};
    function updateVaftRuntimeStatus(nextStatus) {
        if (!nextStatus || typeof nextStatus !== 'object') {
            return;
        }
        Object.assign(vaftRuntimeStatus, nextStatus);
        vaftRuntimeStatus.lastUpdate = Date.now();
    }
    const workerStringConflicts = [
        'twitch',
        'isVariantA'// TwitchNoSub
    ];
    const workerStringAllow = [];
    const workerStringReinsert = [
        'isVariantA',// TwitchNoSub (prior to (0.9))
        'besuper/',// TwitchNoSub (0.9)
        '${patch_url}'// TwitchNoSub (0.9.1)
    ];
    function getCleanWorker(worker) {
        let root = null;
        let parent = null;
        let proto = worker;
        while (proto) {
            const workerString = proto.toString();
            if (workerStringConflicts.some((x) => workerString.includes(x)) && !workerStringAllow.some((x) => workerString.includes(x))) {
                if (parent !== null) {
                    Object.setPrototypeOf(parent, Object.getPrototypeOf(proto));
                }
            } else {
                if (root === null) {
                    root = proto;
                }
                parent = proto;
            }
            proto = Object.getPrototypeOf(proto);
        }
        return root;
    }
    function getWorkersForReinsert(worker) {
        const result = [];
        let proto = worker;
        while (proto) {
            const workerString = proto.toString();
            if (workerStringReinsert.some((x) => workerString.includes(x))) {
                result.push(proto);
            }
            proto = Object.getPrototypeOf(proto);
        }
        return result;
    }
    function reinsertWorkers(worker, reinsert) {
        let parent = worker;
        for (let i = 0; i < reinsert.length; i++) {
            Object.setPrototypeOf(reinsert[i], parent);
            parent = reinsert[i];
        }
        return parent;
    }
    function isValidWorker(worker) {
        const workerString = worker.toString();
        return !workerStringConflicts.some((x) => workerString.includes(x))
            || workerStringAllow.some((x) => workerString.includes(x))
            || workerStringReinsert.some((x) => workerString.includes(x));
    }
    function hasVaftWorkerHooks(workerSource) {
        return typeof workerSource === 'string'
            && workerSource.includes('hookWorkerFetch (vaft)')
            && workerSource.includes('processM3U8');
    }
    function hookWindowWorker() {
        const reinsert = getWorkersForReinsert(window.Worker);
        const newWorker = class Worker extends getCleanWorker(window.Worker) {
            constructor(twitchBlobUrl, options) {
                let isTwitchWorker = false;
                try {
                    isTwitchWorker = new URL(twitchBlobUrl).origin.endsWith('.twitch.tv');
                } catch {}
                if (!isTwitchWorker) {
                    super(twitchBlobUrl, options);
                    return;
                }
                let prefetchedWorkerJs = null;
                try {
                    prefetchedWorkerJs = getWasmWorkerJs(twitchBlobUrl);
                } catch (error) {
                    console.debug('[vaft] could not inspect Twitch worker before injection', error);
                }
                const alreadyHooked = hasVaftWorkerHooks(prefetchedWorkerJs);
                if (!prefetchedWorkerJs) {
                    super(twitchBlobUrl, options);
                } else if (alreadyHooked) {
                    super(twitchBlobUrl, options);
                    console.debug('[vaft] Twitch worker already carries VAFT hooks; skipping reinjection');
                } else {
                    const workerSourceLiteral = JSON.stringify(prefetchedWorkerJs);
                    const newBlobStr = `
                    const pendingFetchRequests = new Map();
                    ${stripAdSegments.toString()}
                    ${tryEarlyAdRelease.toString()}
                    ${videoCodecFamily.toString()}
                    ${getStreamUrlForResolution.toString()}
                    ${resolveBackupPlayerType.toString()}
                    ${processM3U8.toString()}
                    ${hookWorkerFetch.toString()}
                    ${declareOptions.toString()}
                    ${getAccessToken.toString()}
                    ${gqlRequest.toString()}
                    ${parseAttributes.toString()}
                    ${getServerTimeFromM3u8.toString()}
                    ${replaceServerTimeInM3u8.toString()}
                    ${getFirstM3u8Url.toString()}
                    const workerString = ${workerSourceLiteral};
                    declareOptions(self);
                    BackupPlayerTypes = ${JSON.stringify(BackupPlayerTypes)};
                    BackupTokensSignedOut = ${JSON.stringify(BackupTokensSignedOut)};
                    GQLDeviceID = ${JSON.stringify(GQLDeviceID)};
                    AuthorizationHeader = ${JSON.stringify(AuthorizationHeader)};
                    ClientIntegrityHeader = ${JSON.stringify(ClientIntegrityHeader)};
                    ClientVersion = ${JSON.stringify(ClientVersion)};
                    ClientSession = ${JSON.stringify(ClientSession)};
                    self.addEventListener('message', function(e) {
                        if (!e.data) return;
                        if (e.data.key == 'UpdateClientVersion') {
                            ClientVersion = e.data.value;
                        } else if (e.data.key == 'UpdateClientSession') {
                            ClientSession = e.data.value;
                        } else if (e.data.key == 'UpdateClientId') {
                            ClientID = e.data.value;
                        } else if (e.data.key == 'UpdateDeviceId') {
                            GQLDeviceID = e.data.value;
                        } else if (e.data.key == 'UpdateClientIntegrityHeader') {
                            ClientIntegrityHeader = e.data.value;
                        } else if (e.data.key == 'UpdateAuthorizationHeader') {
                            AuthorizationHeader = e.data.value;
                        } else if (e.data.key == 'FetchResponse') {
                            const responseData = e.data.value;
                            if (pendingFetchRequests.has(responseData.id)) {
                                const { resolve, reject, timeoutId } = pendingFetchRequests.get(responseData.id);
                                pendingFetchRequests.delete(responseData.id);
                                clearTimeout(timeoutId);
                                if (responseData.error) {
                                    reject(new Error(responseData.error));
                                } else {
                                    try {
                                        const {status, statusText, headers, body} = responseData;
                                        const empty = status === 204 || status === 205 || status === 304;
                                        resolve(new Response(empty ? null : body, {status, statusText, headers}));
                                    } catch (error) {
                                        reject(error);
                                    }
                                }
                            }
                        } else if (e.data.key == 'TriggeredPlayerReload') {
                            HasTriggeredPlayerReload = true;
                        } else if (e.data.key == 'SimulateAds') {
                            SimulatedAdsDepth = e.data.value;
                            console.log('SimulatedAdsDepth: ' + SimulatedAdsDepth);
                        } else if (e.data.key == 'AllSegmentsAreAdSegments') {
                            AllSegmentsAreAdSegments = !AllSegmentsAreAdSegments;
                            console.log('AllSegmentsAreAdSegments: ' + AllSegmentsAreAdSegments);
                        } else if (e.data.key == 'UpdateBackupPlayerTypes') {
                            BackupPlayerTypes = e.data.value;
                        } else if (e.data.key == 'UpdateBackupTokensSignedOut') {
                            BackupTokensSignedOut = e.data.value === true;
                        }
                    });
                    hookWorkerFetch();
                    eval(workerString);
                    `;
                    const workerBlobUrl = URL.createObjectURL(new Blob([newBlobStr]));
                    try {
                        super(workerBlobUrl, options);
                    } finally {
                        URL.revokeObjectURL(workerBlobUrl);
                    }
                }
                twitchWorkers.add(this);
                const workerLifetime = new AbortController();
                // An uncaught exception can emit an error while the worker keeps processing messages.
                const realTerminate = this.terminate.bind(this);
                this.terminate = () => {
                    twitchWorkers.delete(this);
                    workerLifetime.abort();
                    if (reportingWorker === this) {
                        reportingWorker = null;
                        Object.assign(vaftRuntimeStatus, emptyRuntimeStatus);
                        updateAdblockBanner({hasAds: false});
                    }
                    realTerminate();
                };
                this.addEventListener('message', (e) => {
                    if (workerLifetime.signal.aborted) return;
                    if (e.data?.key === 'UpdateAdBlockBanner') {
                        reportingWorker = this;
                        updateVaftRuntimeStatus(e.data.runtimeStatus);
                        updateAdblockBanner(e.data);
                    } else if (e.data?.key === 'PauseResumePlayer') {
                        doTwitchPlayerTask(true, false);
                    } else if (e.data?.key === 'ReloadPlayer') {
                        doTwitchPlayerTask(false, true);
                    }
                });
                this.addEventListener('message', async event => {
                    if (event.data?.key === 'FetchRequest' && !workerLifetime.signal.aborted) {
                        const fetchRequest = event.data.value;
                        const responseData = await handleWorkerFetchRequest(fetchRequest, workerLifetime.signal);
                        if (workerLifetime.signal.aborted) return;
                        this.postMessage({
                            key: 'FetchResponse',
                            value: responseData
                        });
                    }
                });
            }
        };
        let workerInstance = reinsertWorkers(newWorker, reinsert);
        Object.defineProperty(window, 'Worker', {
            get: function() {
                return workerInstance;
            },
            set: function(value) {
                if (isValidWorker(value)) {
                    workerInstance = value;
                } else {
                    console.log('Attempt to set twitch worker denied');
                }
            }
        });
    }
    function getWasmWorkerJs(twitchBlobUrl) {
        const req = new XMLHttpRequest();
        req.open('GET', twitchBlobUrl, false);
        req.overrideMimeType("text/javascript");
        req.send();
        return req.responseText;
    }
    function hookWorkerFetch() {
        console.log('hookWorkerFetch (vaft)');
        const realFetch = fetch;
        function playlistResponse(response, original, text) {
            if (text === original) return response;
            const result = new Response(text, response);
            // The replacement is decoded text, so byte counts and validators no longer apply.
            for (const header of ['content-length', 'content-encoding', 'content-range', 'etag', 'digest', 'content-digest']) {
                result.headers.delete(header);
            }
            // ResponseInit omits the final URL and redirect information, including on clones.
            const {url, type, redirected} = response;
            function withMetadata(target) {
                return Object.defineProperties(target, {
                    url: {value: url}, type: {value: type}, redirected: {value: redirected},
                    clone: {value() { return withMetadata(Response.prototype.clone.call(this)); }},
                });
            }
            return withMetadata(result);
        }
        fetch = async function(input, options) {
            const isRequest = input instanceof Request;
            const url = typeof input === 'string' ? input.trimEnd() : isRequest ? input.url : input instanceof URL ? input.href : '';
            const adCacheEntry = AdSegmentCache.get(url);
            if (adCacheEntry !== undefined) {
                if (adCacheEntry.enhanced) {
                    return new Response('', { status: 403, statusText: 'ad segment blocked' });
                }
                return realFetch('data:video/mp4;base64,AAAAKGZ0eXBtcDQyAAAAAWlzb21tcDQyZGFzaGF2YzFpc282aGxzZgAABEltb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAYagAAAAAAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAABqHRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAURtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAALuAAAAAAFXEAAAAAAAtaGRscgAAAAAAAAAAc291bgAAAAAAAAAAAAAAAFNvdW5kSGFuZGxlcgAAAADvbWluZgAAABBzbWhkAAAAAAAAAAAAAAAkZGluZgAAABxkcmVmAAAAAAAAAAEAAAAMdXJsIAAAAAEAAACzc3RibAAAAGdzdHNkAAAAAAAAAAEAAABXbXA0YQAAAAAAAAABAAAAAAAAAAAAAgAQAAAAALuAAAAAAAAzZXNkcwAAAAADgICAIgABAASAgIAUQBUAAAAAAAAAAAAAAAWAgIACEZAGgICAAQIAAAAQc3R0cwAAAAAAAAAAAAAAEHN0c2MAAAAAAAAAAAAAABRzdHN6AAAAAAAAAAAAAAAAAAAAEHN0Y28AAAAAAAAAAAAAAeV0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAoAAAAFoAAAAAAGBbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAA9CQAAAAABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABLG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAOxzdGJsAAAAoHN0c2QAAAAAAAAAAQAAAJBhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAoABaABIAAAASAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAAOmF2Y0MBTUAe/+EAI2dNQB6WUoFAX/LgLUBAQFAAAD6AAA6mDgAAHoQAA9CW7y4KAQAEaOuPIAAAABBzdHRzAAAAAAAAAAAAAAAQc3RzYwAAAAAAAAAAAAAAFHN0c3oAAAAAAAAAAAAAAAAAAAAQc3RjbwAAAAAAAAAAAAAASG12ZXgAAAAgdHJleAAAAAAAAAABAAAAAQAAAC4AAAAAAoAAAAAAACB0cmV4AAAAAAAAAAIAAAABAACCNQAAAAACQAAA', options);
            }

            // Match the exact rendition advertised by the master, including its signature.
            if (StreamInfosByUrl[url]) {
                const response = await realFetch(input, options);
                if (response.status !== 200) return response;
                const original = await response.clone().text();
                const text = await processM3U8(url, original, realFetch);
                return playlistResponse(response, original, text);
            }
            if (!url.includes('/channel/hls/') || url.includes('picture-by-picture')) {
                return realFetch(input, options);
            }
            let master;
            try {
                master = new URL(url);
            } catch {
                return realFetch(input, options);
            }
            const channel = master.pathname.match(/\/channel\/hls\/([^/]+)\.m3u8$/);
            if (!channel) return realFetch(input, options);
            if (ForceAccessTokenPlayerType && master.searchParams.has('parent_domains')) {
                master.searchParams.delete('parent_domains');
                input = isRequest ? new Request(master.href, input) : master.href;
            }
            const response = await realFetch(input, options);
            if (response.status !== 200) return response;
            const encodingsM3u8 = await response.clone().text();
            V2API = master.pathname.includes('/api/v2/');
            const serverTime = getServerTimeFromM3u8(encodingsM3u8);
            const channelName = channel[1];
            let streamInfo = StreamInfos[channelName];
            // SERVER-TIME advances on its own, without any change to the signed URLs.
            let playlist = streamInfo && replaceServerTimeInM3u8(streamInfo.EncodingsM3U8, serverTime);
            if (streamInfo && playlist !== encodingsM3u8) {
                const prevM3u8Url = getFirstM3u8Url(streamInfo.EncodingsM3U8);
                let fresh = false;
                try {
                    fresh = prevM3u8Url && (await realFetch(prevM3u8Url)).status === 200;
                } catch {
                    // A stale rendition must not break the successful master request.
                }
                if (!fresh) {
                    for (const oldUrl of Object.keys(streamInfo.Urls)) {
                        if (StreamInfosByUrl[oldUrl] === streamInfo) delete StreamInfosByUrl[oldUrl];
                    }
                    streamInfo = null;
                }
            }
            if (!streamInfo) {
                playlist = encodingsM3u8;
                streamInfo = StreamInfos[channelName] = {
                    ChannelName: channelName,
                    IsShowingAd: false,
                    EncodingsM3U8: encodingsM3u8,
                    ModifiedM3U8: null,
                    IsUsingModifiedM3U8: false,
                    UsherParams: master.search,
                    RequestedAds: new Set(),
                    Urls: Object.create(null),
                    BackupEncodingsM3U8Cache: Object.create(null),
                    FailedBackupTypes: new Map(),
                    PinnedBackupPlayerType: null,
                    RequireSignedInBackup: false,
                    LastBackupTokenMode: null,
                    EarlyAdReleaseCount: 0,
                    ActiveBackupPlayerType: null,
                    IsMidroll: false,
                    IsStrippingAdSegments: false,
                    NumStrippedAdSegments: 0
                };
                const lines = encodingsM3u8.replaceAll('\r', '').split('\n');
                const avc = [];
                const enhanced = [];
                for (let i = 0; i < lines.length - 1; i++) {
                    if (!lines[i].startsWith('#EXT-X-STREAM-INF') || !lines[i + 1].includes('.m3u8')) continue;
                    const attributes = parseAttributes(lines[i]);
                    const resolution = attributes.RESOLUTION;
                    if (typeof resolution !== 'string' || !/^\d+x\d+$/.test(resolution)) continue;
                    const rendition = lines[i + 1].trim();
                    const info = {
                        Resolution: resolution,
                        FrameRate: attributes['FRAME-RATE'],
                        Codecs: attributes.CODECS || '',
                    };
                    streamInfo.Urls[rendition] = info;
                    StreamInfosByUrl[rendition] = streamInfo;
                    const family = videoCodecFamily(info.Codecs);
                    const [width, height] = resolution.split('x').map(Number);
                    const variant = { index: i, url: rendition, pixels: width * height, codecs: info.Codecs };
                    if (family === 'avc') avc.push(variant);
                    if (family === 'hevc' || family === 'av1') enhanced.push(variant);
                }
                if (AlwaysReloadPlayerOnAd || (avc.length && enhanced.length && !SkipPlayerReloadOnHevc)) {
                    for (const {index, pixels} of enhanced) {
                        if (!avc.length) break;
                        const closest = avc.reduce((a, b) => Math.abs(a.pixels - pixels) <= Math.abs(b.pixels - pixels) ? a : b);
                        lines[index] = lines[index].replace(/CODECS="[^"]+"/, 'CODECS="' + closest.codecs + '"');
                        lines[index + 1] = closest.url + ' '.repeat(index + 1);
                    }
                    streamInfo.ModifiedM3U8 = lines.join('\n');
                }
            }
            streamInfo.LastPlayerReload = Date.now();
            if (streamInfo.IsUsingModifiedM3U8) {
                playlist = replaceServerTimeInM3u8(streamInfo.ModifiedM3U8, serverTime);
            }
            return playlistResponse(response, encodingsM3u8, playlist);
        };
    }
    function getServerTimeFromM3u8(encodingsM3u8) {
        if (V2API) {
            const matches = encodingsM3u8.match(/#EXT-X-SESSION-DATA:DATA-ID="SERVER-TIME",VALUE="([^"]+)"/);
            return matches ? matches[1] : null;
        }
        const matches = encodingsM3u8.match('SERVER-TIME="([0-9.]+)"');
        return matches ? matches[1] : null;
    }
    function replaceServerTimeInM3u8(encodingsM3u8, newServerTime) {
        if (V2API) {
            return newServerTime ? encodingsM3u8.replace(/(#EXT-X-SESSION-DATA:DATA-ID="SERVER-TIME",VALUE=")[^"]+(")/, `$1${newServerTime}$2`) : encodingsM3u8;
        }
        return newServerTime ? encodingsM3u8.replace(new RegExp('(SERVER-TIME=")[0-9.]+"'), `SERVER-TIME="${newServerTime}"`) : encodingsM3u8;
    }
    function getFirstM3u8Url(encodingsM3u8) {
        if (typeof encodingsM3u8 !== 'string') {
            return null;
        }
        const lines = encodingsM3u8.replaceAll('\r', '').split('\n');
        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#')) continue;
            try {
                const parsed = new URL(line);
                if (parsed.protocol === 'https:' && parsed.pathname.endsWith('.m3u8')) {
                    return line;
                }
            } catch {}
        }
        return null;
    }
    function videoCodecFamily(codecs) {
        if (typeof codecs !== 'string' || !codecs.trim()) {
            return 'unknown';
        }
        const entries = codecs.toLowerCase().split(',').map((entry) => entry.trim());
        for (const codec of entries) {
            if (codec.startsWith('avc1') || codec.startsWith('avc3')) return 'avc';
            if (codec.startsWith('hev1') || codec.startsWith('hvc1')) return 'hevc';
            if (codec.startsWith('av01') || codec.startsWith('av0')) return 'av1';
        }
        return 'unknown';
    }
    function stripAdSegments(textStr, stripAllSegments, streamInfo, isEnhancedPlaylist = false) {
        let hasStrippedAdSegments = false;
        const lines = textStr.replaceAll('\r', '').split('\n');
        const newAdUrl = 'https://twitch.tv';
        for (let i = 0; i < lines.length; i++) {
            let line = lines[i];
            line = line
                .replaceAll(/(X-TV-TWITCH-AD-URL=")(?:[^"]*)(")/g, `$1${newAdUrl}$2`)
                .replaceAll(/(X-TV-TWITCH-AD-CLICK-TRACKING-URL=")(?:[^"]*)(")/g, `$1${newAdUrl}$2`);
            lines[i] = line;
            if (i < lines.length - 1 && line.startsWith('#EXTINF') && (!line.includes(',live') || stripAllSegments || AllSegmentsAreAdSegments)) {
                const segmentUrl = lines[i + 1];
                if (!AdSegmentCache.has(segmentUrl)) {
                    streamInfo.NumStrippedAdSegments++;
                }
                AdSegmentCache.set(segmentUrl, { timestamp: Date.now(), enhanced: Boolean(isEnhancedPlaylist) });
                hasStrippedAdSegments = true;
            }
            if (line.includes(AdSignifier)) {
                hasStrippedAdSegments = true;
            }
        }
        if (hasStrippedAdSegments) {
            for (let i = 0; i < lines.length; i++) {
                if (lines[i].startsWith('#EXT-X-TWITCH-PREFETCH:')) {
                    lines[i] = '';
                }
            }
        } else {
            streamInfo.NumStrippedAdSegments = 0;
        }
        streamInfo.IsStrippingAdSegments = hasStrippedAdSegments;
        AdSegmentCache.forEach((value, key, map) => {
            if ((value?.timestamp ?? value) < Date.now() - 120000) {
                map.delete(key);
            }
        });
        return lines.join('\n');
    }
    function tryEarlyAdRelease(textStr, minLiveSegments = 2) {
        if (typeof textStr !== 'string' || !textStr.includes('#EXTINF:')) {
            return { released: false, droppedSegments: 0, text: textStr };
        }
        const lines = textStr.replaceAll('\r', '').split('\n');
        let mediaSeqIndex = -1;
        let mediaSeqValue = null;
        const segments = [];
        let firstSegmentTagIndex = -1;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (mediaSeqIndex === -1 && line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
                const parsed = Number.parseInt(line.slice('#EXT-X-MEDIA-SEQUENCE:'.length).trim(), 10);
                if (Number.isSafeInteger(parsed) && parsed >= 0) {
                    mediaSeqIndex = i;
                    mediaSeqValue = parsed;
                }
            }
            if (line.startsWith('#EXTINF:') && i + 1 < lines.length) {
                let start = i;
                while (start > 0) {
                    const prev = lines[start - 1];
                    if (prev.startsWith('#EXT-X-PROGRAM-DATE-TIME:') ||
                        prev.startsWith('#EXT-X-DISCONTINUITY') ||
                        prev.startsWith('#EXT-X-DATERANGE:') ||
                        prev.startsWith('#EXT-X-TWITCH-PREFETCH:') ||
                        prev === '') {
                        start--;
                    } else {
                        break;
                    }
                }
                if (firstSegmentTagIndex === -1) firstSegmentTagIndex = start;
                segments.push({
                    start,
                    extinfIndex: i,
                    end: i + 1,
                    isLive: line.includes(',live')
                });
            }
        }
        if (segments.length <= minLiveSegments) {
            return { released: false, droppedSegments: 0, text: textStr };
        }
        let lastAdIndex = -1;
        for (let i = 0; i < segments.length; i++) {
            if (!segments[i].isLive) lastAdIndex = i;
        }
        if (lastAdIndex === -1) {
            return { released: false, droppedSegments: 0, text: textStr };
        }
        const trailingLiveCount = segments.length - 1 - lastAdIndex;
        if (trailingLiveCount < minLiveSegments) {
            return { released: false, droppedSegments: 0, text: textStr };
        }
        const firstKept = segments[lastAdIndex + 1];
        const droppedSegments = lastAdIndex + 1;
        const headerLines = lines.slice(0, firstSegmentTagIndex).filter((line) =>
            !line.startsWith('#EXT-X-DATERANGE:') &&
            !line.startsWith('#EXT-X-TWITCH-PREFETCH:')
        );
        if (mediaSeqIndex !== -1 && mediaSeqValue !== null) {
            for (let i = 0; i < headerLines.length; i++) {
                if (headerLines[i].startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
                    headerLines[i] = '#EXT-X-MEDIA-SEQUENCE:' + (mediaSeqValue + droppedSegments);
                    break;
                }
            }
        }
        let bodyStart = firstKept.start;
        while (bodyStart < firstKept.extinfIndex) {
            const tag = lines[bodyStart];
            if (tag.startsWith('#EXT-X-DATERANGE:') || tag.startsWith('#EXT-X-DISCONTINUITY') || tag.startsWith('#EXT-X-TWITCH-PREFETCH:') || tag === '') {
                bodyStart++;
            } else {
                break;
            }
        }
        const bodyLines = lines.slice(bodyStart).filter((line) => !line.startsWith('#EXT-X-TWITCH-PREFETCH:'));
        return {
            released: true,
            droppedSegments,
            text: [...headerLines, ...bodyLines].join('\n')
        };
    }
    function getStreamUrlForResolution(encodingsM3u8, resolutionInfo, selectionOut = null) {
        const encodingsLines = encodingsM3u8.replaceAll('\r', '').split('\n');
        const [targetWidth, targetHeight] = resolutionInfo.Resolution.split('x').map(Number);
        const targetFamily = videoCodecFamily(resolutionInfo.Codecs);
        let bestSameFamily = null;
        let bestSameFamilyScore = Infinity;
        let bestAny = null;
        let bestAnyScore = Infinity;
        for (let i = 0; i < encodingsLines.length - 1; i++) {
            if (!encodingsLines[i].startsWith('#EXT-X-STREAM-INF') || !encodingsLines[i + 1].includes('.m3u8')) continue;
            const attributes = parseAttributes(encodingsLines[i]);
            const resolution = attributes['RESOLUTION'];
            if (!resolution) continue;
            const frameRate = attributes['FRAME-RATE'];
            const codecs = attributes['CODECS'] || '';
            const family = videoCodecFamily(codecs);
            const [width, height] = resolution.split('x').map(Number);
            const difference = Math.abs((width * height) - (targetWidth * targetHeight));
            const exactResolutionPenalty = resolution === resolutionInfo.Resolution ? 0 : 1e12;
            const frameRatePenalty = frameRate == resolutionInfo.FrameRate ? 0 : 1;
            const score = exactResolutionPenalty + difference + frameRatePenalty;
            const candidate = { url: encodingsLines[i + 1], codecs, resolution, frameRate, family };
            if (score < bestAnyScore) {
                bestAny = candidate;
                bestAnyScore = score;
            }
            if (targetFamily !== 'unknown' && family === targetFamily && score < bestSameFamilyScore) {
                bestSameFamily = candidate;
                bestSameFamilyScore = score;
            }
        }
        const selected = bestSameFamily || bestAny;
        if (selectionOut && selected) {
            selectionOut.url = selected.url;
            selectionOut.codecs = selected.codecs;
            selectionOut.resolution = selected.resolution;
            selectionOut.frameRate = selected.frameRate;
            selectionOut.family = selected.family;
        }
        return selected?.url ?? null;
    }
    function resolveBackupPlayerType(entry) {
        const isCached = entry.endsWith('-CACHED');
        const base = isCached ? entry.slice(0, -'-CACHED'.length) : entry;
        if (base === 'site-IOS') {
            return { playerType: 'site', platform: 'ios', isCached };
        }
        return {
            playerType: base,
            platform: base === 'autoplay' ? 'android' : 'web',
            isCached
        };
    }
    async function processM3U8(url, textStr, realFetch) {
        const streamInfo = StreamInfosByUrl[url];
        if (!streamInfo) {
            return textStr;
        }
        if (HasTriggeredPlayerReload) {
            HasTriggeredPlayerReload = false;
            streamInfo.LastPlayerReload = Date.now();
        }
        if (!streamInfo.FailedBackupTypes) {
            streamInfo.FailedBackupTypes = new Map();
        }
        const haveAdTags = textStr.includes(AdSignifier) || SimulatedAdsDepth > 0;
        if (haveAdTags) {
            streamInfo.IsMidroll = textStr.includes('"MIDROLL"') || textStr.includes('"midroll"');
            if (!streamInfo.IsShowingAd) {
                streamInfo.IsShowingAd = true;
                postMessage({
                    key: 'UpdateAdBlockBanner',
                    isMidroll: streamInfo.IsMidroll,
                    hasAds: streamInfo.IsShowingAd,
                    isStrippingAdSegments: false,
                    runtimeStatus: {
                        channel: streamInfo.ChannelName ?? null,
                        showingAd: streamInfo.IsShowingAd ?? false,
                        strippingSegments: false,
                        backupPlayerType: streamInfo.ActiveBackupPlayerType ?? null,
                        backupTokenMode: streamInfo.LastBackupTokenMode ?? null,
                        pinnedBackupPlayerType: streamInfo.PinnedBackupPlayerType ?? null,
                        backupCooldownCount: streamInfo.FailedBackupTypes.size,
                        earlyAdReleases: streamInfo.EarlyAdReleaseCount ?? 0,
                        lastPlayerReload: streamInfo.LastPlayerReload ?? null,
                        numStrippedAdSegments: streamInfo.NumStrippedAdSegments ?? 0,
                        isMidroll: streamInfo.IsMidroll ?? false
                    }
                });
            }
            if (!streamInfo.IsMidroll) {
                const lines = textStr.replaceAll('\r', '').split('\n');
                for (let i = 0; i < lines.length; i++) {
                    const line = lines[i];
                    if (line.startsWith('#EXTINF') && lines.length > i + 1) {
                        if (!line.includes(',live') && !streamInfo.RequestedAds.has(lines[i + 1])) {
                            streamInfo.RequestedAds.add(lines[i + 1]);
                            if (streamInfo.RequestedAds.size > 100) {
                                streamInfo.RequestedAds.delete(streamInfo.RequestedAds.values().next().value);
                            }
                            fetch(lines[i + 1]).then(response => response.blob()).catch(() => {});
                            break;
                        }
                    }
                }
            }
            const currentResolution = streamInfo.Urls[url];
            if (!currentResolution) {
                console.debug('[vaft] missing rendition information');
                return textStr;
            }
            const currentCodecs = currentResolution.Codecs || '';
            const currentCodecFamily = videoCodecFamily(currentCodecs);
            const isEnhanced = currentCodecFamily === 'hevc' || currentCodecFamily === 'av1';
            if (((isEnhanced && !SkipPlayerReloadOnHevc) || AlwaysReloadPlayerOnAd) && streamInfo.ModifiedM3U8 && !streamInfo.IsUsingModifiedM3U8) {
                streamInfo.IsUsingModifiedM3U8 = true;
                streamInfo.LastPlayerReload = Date.now();
                postMessage({
                    key: 'ReloadPlayer'
                });
            }
            let backupPlayerType = null;
            let backupM3u8 = null;
            let fallbackM3u8 = null;
            let backupCodecFamily = 'unknown';
            let fallbackCodecFamily = 'unknown';
            let startIndex = 0;
            let isDoingMinimalRequests = false;
            if (streamInfo.LastPlayerReload > Date.now() - PlayerReloadMinimalRequestsTime) {
                startIndex = PlayerReloadMinimalRequestsPlayerIndex;
                isDoingMinimalRequests = true;
            }
            const candidates = [...BackupPlayerTypes];
            if (PinBackupPlayerType && SimulatedAdsDepth === 0 && streamInfo.PinnedBackupPlayerType && streamInfo.PinnedBackupPlayerType !== 'autoplay') {
                const pinnedIdx = candidates.indexOf(streamInfo.PinnedBackupPlayerType);
                if (pinnedIdx > 0) {
                    candidates.splice(pinnedIdx, 1);
                    candidates.unshift(streamInfo.PinnedBackupPlayerType);
                }
            }
            const now = Date.now();
            for (const [failedType, failedUntil] of streamInfo.FailedBackupTypes.entries()) {
                if (failedUntil <= now) {
                    streamInfo.FailedBackupTypes.delete(failedType);
                }
            }
            const ignoreCooldown = SimulatedAdsDepth > 0 || candidates.every((t) => (streamInfo.FailedBackupTypes.get(t) || 0) > now);
            for (let playerTypeIndex = startIndex; !backupM3u8 && playerTypeIndex < candidates.length; playerTypeIndex++) {
                const playerType = candidates[playerTypeIndex];
                if (!ignoreCooldown && (streamInfo.FailedBackupTypes.get(playerType) || 0) > now) {
                    continue;
                }
                const resolved = resolveBackupPlayerType(playerType);
                const realPlayerType = resolved.playerType;
                const realPlatform = resolved.platform;
                const isFullyCachedPlayerType = resolved.isCached;
                let typeSucceededCleanly = false;
                for (let i = 0; i < 2; i++) {
                    let isFreshM3u8 = false;
                    let encodingsM3u8 = streamInfo.BackupEncodingsM3U8Cache[playerType];
                    if (!encodingsM3u8) {
                        isFreshM3u8 = true;
                        try {
                            let useSignedOut = BackupTokensSignedOut === true && !streamInfo.RequireSignedInBackup;
                            let accessTokenResponse = await getAccessToken(streamInfo.ChannelName, realPlayerType, realPlatform, useSignedOut);
                            let accessToken = accessTokenResponse.status === 200 ? await accessTokenResponse.json() : null;
                            let tokenData = accessToken?.data?.streamPlaybackAccessToken;
                            const signedOutRejected = useSignedOut && (
                                accessTokenResponse.status === 401 ||
                                accessTokenResponse.status === 403 ||
                                (accessTokenResponse.status === 200 && (!tokenData?.signature || !tokenData?.value))
                            );
                            if (signedOutRejected) {
                                streamInfo.RequireSignedInBackup = true;
                                streamInfo.FailedBackupTypes.clear();
                                if (AuthorizationHeader) {
                                    useSignedOut = false;
                                    accessTokenResponse = await getAccessToken(streamInfo.ChannelName, realPlayerType, realPlatform, false);
                                    accessToken = accessTokenResponse.status === 200 ? await accessTokenResponse.json() : null;
                                    tokenData = accessToken?.data?.streamPlaybackAccessToken;
                                }
                            }
                            if (tokenData?.signature && tokenData?.value) {
                                streamInfo.LastBackupTokenMode = useSignedOut ? 'signed-out' : 'signed-in';
                                const urlInfo = new URL('https://usher.ttvnw.net/api/' + (V2API ? 'v2/' : '') + 'channel/hls/' + streamInfo.ChannelName + '.m3u8' + streamInfo.UsherParams);
                                urlInfo.searchParams.set('sig', tokenData.signature);
                                urlInfo.searchParams.set('token', tokenData.value);
                                const encodingsM3u8Response = await realFetch(urlInfo.href);
                                if (encodingsM3u8Response.status === 200) {
                                    encodingsM3u8 = streamInfo.BackupEncodingsM3U8Cache[playerType] = await encodingsM3u8Response.text();
                                }
                            }
                        } catch (err) {}
                    }
                    if (encodingsM3u8) {
                        try {
                            const selectedBackup = {};
                            const streamM3u8Url = getStreamUrlForResolution(encodingsM3u8, currentResolution, selectedBackup);
                            if (!streamM3u8Url) throw new Error('No matching backup rendition');
                            const streamM3u8Response = await realFetch(streamM3u8Url);
                            if (streamM3u8Response.status == 200) {
                                const m3u8Text = await streamM3u8Response.text();
                                if (m3u8Text) {
                                    if (playerType == FallbackPlayerType) {
                                        fallbackM3u8 = m3u8Text;
                                        fallbackCodecFamily = videoCodecFamily(selectedBackup.codecs);
                                    }
                                    const isClean = !m3u8Text.includes(AdSignifier) && (SimulatedAdsDepth == 0 || playerTypeIndex >= SimulatedAdsDepth - 1);
                                    if (isClean || (!fallbackM3u8 && playerTypeIndex >= candidates.length - 1)) {
                                        backupPlayerType = playerType;
                                        backupM3u8 = m3u8Text;
                                        backupCodecFamily = videoCodecFamily(selectedBackup.codecs);
                                        typeSucceededCleanly = isClean;
                                        break;
                                    }
                                    if (isFullyCachedPlayerType) {
                                        break;
                                    }
                                    if (isDoingMinimalRequests) {
                                        backupPlayerType = playerType;
                                        backupM3u8 = m3u8Text;
                                        backupCodecFamily = videoCodecFamily(selectedBackup.codecs);
                                        break;
                                    }
                                }
                            }
                        } catch (err) {}
                    }
                    streamInfo.BackupEncodingsM3U8Cache[playerType] = null;
                    if (isFreshM3u8) {
                        break;
                    }
                }
                if (typeSucceededCleanly) {
                    streamInfo.FailedBackupTypes.delete(playerType);
                    if (PinBackupPlayerType && SimulatedAdsDepth === 0 && playerType !== 'autoplay') {
                        streamInfo.PinnedBackupPlayerType = playerType;
                    }
                } else if (backupM3u8 !== null && backupPlayerType === playerType) {
                    if (streamInfo.PinnedBackupPlayerType === playerType) {
                        streamInfo.PinnedBackupPlayerType = null;
                    }
                } else {
                    streamInfo.FailedBackupTypes.set(playerType, Date.now() + BackupFailureCooldownMs);
                    if (streamInfo.PinnedBackupPlayerType === playerType) {
                        streamInfo.PinnedBackupPlayerType = null;
                    }
                }
            }
            if (!backupM3u8 && fallbackM3u8) {
                backupPlayerType = FallbackPlayerType;
                backupM3u8 = fallbackM3u8;
                backupCodecFamily = fallbackCodecFamily;
            }
            if (backupM3u8) {
                textStr = backupM3u8;
                if (streamInfo.ActiveBackupPlayerType != backupPlayerType) {
                    const tokenSuffix = streamInfo.LastBackupTokenMode ? `, ${streamInfo.LastBackupTokenMode}` : '';
                    console.log(`Blocking${(streamInfo.IsMidroll ? ' midroll ' : ' ')}ads (${backupPlayerType}${tokenSuffix})`);
                }
            }
            streamInfo.ActiveBackupPlayerType = backupPlayerType;
            const effectiveCodecFamily = backupM3u8 ? backupCodecFamily : currentCodecFamily;
            const effectiveIsEnhanced = effectiveCodecFamily === 'hevc' || effectiveCodecFamily === 'av1';
            const stripEnhanced = isEnhanced && streamInfo.ModifiedM3U8;
            let releasedEarly = false;
            if (EarlyAdRelease && !backupM3u8 && SimulatedAdsDepth === 0 && !stripEnhanced) {
                const early = tryEarlyAdRelease(textStr, EarlyAdReleaseMinLiveSegments);
                if (early.released) {
                    releasedEarly = true;
                    textStr = early.text;
                    streamInfo.EarlyAdReleaseCount = (streamInfo.EarlyAdReleaseCount || 0) + 1;
                    streamInfo.IsShowingAd = false;
                    streamInfo.IsMidroll = false;
                    streamInfo.IsStrippingAdSegments = false;
                    streamInfo.NumStrippedAdSegments = 0;
                    streamInfo.ActiveBackupPlayerType = null;
                    streamInfo.FailedBackupTypes.clear();
                    console.log(`Early ad release (dropped ${early.droppedSegments} ad segment${early.droppedSegments === 1 ? '' : 's'})`);
                    if (streamInfo.IsUsingModifiedM3U8) {
                        streamInfo.IsUsingModifiedM3U8 = false;
                        streamInfo.LastPlayerReload = Date.now();
                        postMessage({
                            key: 'ReloadPlayer'
                        });
                    }
                }
            }
            if (!releasedEarly && (IsAdStrippingEnabled || stripEnhanced)) {
                textStr = stripAdSegments(textStr, stripEnhanced, streamInfo, effectiveIsEnhanced);
            }
        } else if (streamInfo.IsShowingAd) {
            console.log('Finished blocking ads');
            const wasStrippingAdSegments = streamInfo.IsStrippingAdSegments;
            streamInfo.IsShowingAd = false;
            streamInfo.IsMidroll = false;
            streamInfo.IsStrippingAdSegments = false;
            streamInfo.NumStrippedAdSegments = 0;
            streamInfo.ActiveBackupPlayerType = null;
            streamInfo.FailedBackupTypes.clear();
            if (streamInfo.IsUsingModifiedM3U8 || ReloadPlayerAfterAd || wasStrippingAdSegments) {
                streamInfo.IsUsingModifiedM3U8 = false;
                streamInfo.LastPlayerReload = Date.now();
                postMessage({
                    key: 'ReloadPlayer'
                });
            } else {
                postMessage({
                    key: 'PauseResumePlayer'
                });
            }
        }
        postMessage({
            key: 'UpdateAdBlockBanner',
            isMidroll: streamInfo.IsMidroll,
            hasAds: streamInfo.IsShowingAd,
            isStrippingAdSegments: streamInfo.IsStrippingAdSegments,
            numStrippedAdSegments: streamInfo.NumStrippedAdSegments,
            runtimeStatus: {
                channel: streamInfo.ChannelName ?? null,
                showingAd: streamInfo.IsShowingAd ?? false,
                strippingSegments: streamInfo.IsStrippingAdSegments ?? false,
                backupPlayerType: streamInfo.ActiveBackupPlayerType ?? null,
                backupTokenMode: streamInfo.LastBackupTokenMode ?? null,
                pinnedBackupPlayerType: streamInfo.PinnedBackupPlayerType ?? null,
                backupCooldownCount: streamInfo.FailedBackupTypes.size,
                earlyAdReleases: streamInfo.EarlyAdReleaseCount ?? 0,
                lastPlayerReload: streamInfo.LastPlayerReload ?? null,
                numStrippedAdSegments: streamInfo.NumStrippedAdSegments ?? 0,
                isMidroll: streamInfo.IsMidroll ?? false
            }
        });
        return textStr;
    }
    function parseAttributes(str) {
        if (str.startsWith('#')) str = str.slice(str.indexOf(':') + 1);
        return Object.fromEntries(
            str.split(/(?:^|,)((?:[^=]*)=(?:"[^"]*"|[^,]*))/)
            .filter(Boolean)
            .map(x => {
                const idx = x.indexOf('=');
                const key = x.substring(0, idx);
                const value = x.substring(idx + 1);
                const num = Number(value);
                return [key, Number.isNaN(num) ? value.startsWith('"') ? JSON.parse(value) : value : num];
            }));
    }
    function getAccessToken(channelName, playerType, platform = 'web', signedOut = false) {
        const body = {
            operationName: 'PlaybackAccessToken',
            variables: {
                isLive: true,
                login: channelName,
                isVod: false,
                vodID: "",
                playerType: playerType,
                platform: platform || (playerType == 'autoplay' ? 'android' : 'web')
            },
            extensions: {
                persistedQuery: {
                    version:1,
                    sha256Hash:"ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9"
                }
            }
        };
        return gqlRequest(body, playerType, signedOut);
    }
    function gqlRequest(body, playerType, signedOut = false) {
        const generateDeviceId = () => {
            let id = '';
            const dcharacters = 'abcdefghijklmnopqrstuvwxyz0123456789';
            const dcharactersLength = dcharacters.length;
            for (let i = 0; i < 32; i++) {
                id += dcharacters.charAt(Math.floor(Math.random() * dcharactersLength));
            }
            return id;
        };
        let headers;
        if (signedOut) {
            if (!BackupGQLDeviceID) {
                BackupGQLDeviceID = generateDeviceId();
            }
            headers = {
                'Client-ID': ClientID,
                'X-Device-Id': BackupGQLDeviceID,
                ...(ClientVersion && {'Client-Version': ClientVersion})
            };
        } else {
            if (!GQLDeviceID) {
                GQLDeviceID = generateDeviceId();
            }
            headers = {
                'Client-ID': ClientID,
                'X-Device-Id': GQLDeviceID,
                'Authorization': AuthorizationHeader,
                ...(ClientIntegrityHeader && {'Client-Integrity': ClientIntegrityHeader}),
                ...(ClientVersion && {'Client-Version': ClientVersion}),
                ...(ClientSession && {'Client-Session-Id': ClientSession})
            };
        }
        return new Promise((resolve, reject) => {
            const requestId = Math.random().toString(36).substring(2, 15);
            const fetchRequest = {
                id: requestId,
                url: 'https://gql.twitch.tv/gql',
                options: {
                    method: 'POST',
                    body: JSON.stringify(body),
                    headers
                }
            };
            const timeoutId = setTimeout(() => {
                const pending = pendingFetchRequests.get(requestId);
                if (!pending) return;
                pendingFetchRequests.delete(requestId);
                pending.reject(new Error('VAFT worker fetch request timed out'));
            }, WorkerFetchTimeoutMs);
            pendingFetchRequests.set(requestId, {
                resolve,
                reject,
                timeoutId
            });
            postMessage({
                key: 'FetchRequest',
                value: fetchRequest
            });
        });
    }
    let playerForMonitoringBuffering = null;
    const playerBufferState = {
        channelName: null,
        hasStreamStarted: false,
        position: 0,
        bufferedPosition: 0,
        bufferDuration: 0,
        numSame: 0,
        lastFixTime: 0,
        isLive: true
    };
    function isStandaloneTwitchAdVideo(video) {
        if (!video) return false;
        const videoSrc = video.currentSrc || video.getAttribute?.('src') || '';
        if (!videoSrc || videoSrc.startsWith('blob:')) return false;
        try {
            const host = new URL(videoSrc, document.location.href).hostname.toLowerCase();
            return host === 'media-amazon.com' || host.endsWith('.media-amazon.com');
        } catch {
            return false;
        }
    }
    function getAttachedPlayerVideo() {
        try {
            const video = playerForMonitoringBuffering?.player?.getHTMLVideoElement?.();
            if (video && video.isConnected !== false) return video;
        } catch {
            // Twitch may dispose of the player while navigating to another channel.
        }
        playerForMonitoringBuffering = null;
        return null;
    }
    function getPlayerVideoElement() {
        const knownPlayerVideo = getAttachedPlayerVideo();
        if (knownPlayerVideo && !isStandaloneTwitchAdVideo(knownPlayerVideo)) {
            return knownPlayerVideo;
        }
        const videos = document.getElementsByTagName('video');
        for (let i = 0; i < videos.length; i++) {
            const video = videos[i];
            if (!video.dataset.vaftAdHidden && !isStandaloneTwitchAdVideo(video)) {
                return video;
            }
        }
        return null;
    }
    window.vaftGetPlayerVideoElement = getPlayerVideoElement;
    function hideStandaloneTwitchVideoAds() {
        const primaryVideo = getAttachedPlayerVideo();
        const videos = document.getElementsByTagName('video');
        for (let i = 0; i < videos.length; i++) {
            const video = videos[i];
            const isAdVideo = isStandaloneTwitchAdVideo(video);
            if (isAdVideo && video !== primaryVideo) {
                if (!video.dataset.vaftAdHidden) {
                    video.dataset.vaftAdHidden = '1';
                    video.dataset.vaftAdWasMuted = video.muted ? '1' : '0';
                    video.dataset.vaftAdDisplay = video.style.display;
                    video.dataset.vaftAdPriority = video.style.getPropertyPriority?.('display') || '';
                }
                if (video.style.display !== 'none' || video.style.getPropertyPriority?.('display') !== 'important') {
                    video.style.setProperty('display', 'none', 'important');
                }
                try {
                    if (!video.muted) video.muted = true;
                    if (!video.paused) video.pause();
                } catch {}
            } else if (video.dataset.vaftAdHidden) {
                const wasMuted = video.dataset.vaftAdWasMuted === '1';
                if (video.dataset.vaftAdDisplay) {
                    video.style.setProperty('display', video.dataset.vaftAdDisplay, video.dataset.vaftAdPriority);
                } else {
                    video.style.removeProperty('display');
                }
                delete video.dataset.vaftAdHidden;
                delete video.dataset.vaftAdWasMuted;
                delete video.dataset.vaftAdDisplay;
                delete video.dataset.vaftAdPriority;
                try { video.muted = wasMuted; } catch {}
            }
        }
    }
    const playerReloadState = {
        lastReloadAt: 0,
        windowStartAt: 0,
        reloadsInWindow: 0,
        reloadsSuppressed: 0
    };
    function isNavigatorOffline() {
        try {
            return typeof navigator !== 'undefined' && navigator.onLine === false;
        } catch {
            return false;
        }
    }
    function isAutoReloadCooldownActive(now = Date.now()) {
        return playerReloadState.lastReloadAt > 0 && (now - playerReloadState.lastReloadAt) < PlayerReloadCooldownMs;
    }
    function evaluateAutoReload(now = Date.now()) {
        if (isNavigatorOffline()) {
            return { allowed: false, reason: 'offline' };
        }
        if (isAutoReloadCooldownActive(now)) {
            return { allowed: false, reason: 'cooldown' };
        }
        if (!playerReloadState.windowStartAt || (now - playerReloadState.windowStartAt) >= PlayerReloadCapWindowMs) {
            playerReloadState.windowStartAt = now;
            playerReloadState.reloadsInWindow = 0;
        }
        if (playerReloadState.reloadsInWindow >= PlayerReloadMaxPerWindow) {
            return { allowed: false, reason: 'cap' };
        }
        return { allowed: true, reason: null };
    }
    function monitorPlayerBuffering() {
        if (isDocumentActuallyHidden() || isClipPage() || isNavigatorOffline()) {
            setTimeout(monitorPlayerBuffering, PlayerBufferingDelay);
            return;
        }
        hideStandaloneTwitchVideoAds();
        if (playerForMonitoringBuffering) {
            try {
                const player = playerForMonitoringBuffering.player;
                const state = playerForMonitoringBuffering.state;
                if (!player.core) {
                    playerForMonitoringBuffering = null;
                } else if (state.props?.content?.type === 'live' && !player.isPaused() && !player.getHTMLVideoElement()?.ended && playerBufferState.lastFixTime <= Date.now() - PlayerBufferingMinRepeatDelay && !isActivelyStrippingAds) {
                    const m3u8Url = player.core?.state?.path;
                    if (m3u8Url) {
                        const fileName = new URL(m3u8Url).pathname.split('/').pop();
                        if (fileName?.endsWith('.m3u8')) {
                            const channelName = fileName.slice(0, -5);
                            if (playerBufferState.channelName != channelName) {
                                playerBufferState.channelName = channelName;
                                playerBufferState.hasStreamStarted = false;
                                playerBufferState.numSame = 0;
                            }
                        }
                    }
                    if (player.getState() === 'Playing') {
                        playerBufferState.hasStreamStarted = true;
                    }
                    const position = player.core?.state?.position;
                    const bufferedPosition = player.core?.state?.bufferedPosition;
                    const bufferDuration = player.getBufferDuration();
                    if (position !== undefined && bufferedPosition !== undefined) {
                        if (playerBufferState.hasStreamStarted &&
                            (!PlayerBufferingPrerollCheckEnabled || position > PlayerBufferingPrerollCheckOffset) &&
                            (playerBufferState.position == position || bufferDuration < PlayerBufferingDangerZone) &&
                            playerBufferState.bufferedPosition == bufferedPosition &&
                            playerBufferState.bufferDuration >= bufferDuration &&
                            (position != 0 || bufferedPosition != 0 || bufferDuration != 0)
                        ) {
                            playerBufferState.numSame++;
                            if (playerBufferState.numSame == PlayerBufferingSameStateCount) {
                                console.log('Attempt to fix buffering position:' + playerBufferState.position + ' bufferedPosition:' + playerBufferState.bufferedPosition + ' bufferDuration:' + playerBufferState.bufferDuration);
                                const isPausePlay = !PlayerBufferingDoPlayerReload;
                                const isReload = PlayerBufferingDoPlayerReload;
                                doTwitchPlayerTask(isPausePlay, isReload);
                                playerBufferState.lastFixTime = Date.now();
                                playerBufferState.numSame = 0;
                            }
                        } else {
                            playerBufferState.numSame = 0;
                        }
                        playerBufferState.position = position;
                        playerBufferState.bufferedPosition = bufferedPosition;
                        playerBufferState.bufferDuration = bufferDuration;
                    } else {
                        playerBufferState.numSame = 0;
                    }
                }
            } catch (err) {
                console.error('error when monitoring player for buffering: ' + err);
                playerForMonitoringBuffering = null;
            }
        }
        if (!playerForMonitoringBuffering && getPlayerVideoElement()) {
            const playerAndState = getPlayerAndState();
            if (playerAndState && playerAndState.player && playerAndState.state) {
                playerForMonitoringBuffering = {
                    player: playerAndState.player,
                    state: playerAndState.state
                };
            }
        }
        const isLive = playerForMonitoringBuffering?.state?.props?.content?.type === 'live';
        if (playerBufferState.isLive && !isLive) {
            updateAdblockBanner({
                hasAds: false
            });
        }
        playerBufferState.isLive = isLive;
        setTimeout(monitorPlayerBuffering, PlayerBufferingDelay);
    }
    function updateAdblockBanner(data) {
        isActivelyStrippingAds = Boolean(data.hasAds && data.isStrippingAdSegments);
        if (isTopFrame()) return;
        const playerRootDiv = document.querySelector('.video-player');
        if (playerRootDiv != null) {
            let adBlockDiv = null;
            adBlockDiv = playerRootDiv.querySelector('.adblock-overlay');
            if (!adBlockDiv && !data.hasAds) return;
            if (adBlockDiv == null) {
                adBlockDiv = document.createElement('div');
                adBlockDiv.className = 'adblock-overlay';
                adBlockDiv.innerHTML = '<div class="player-adblock-notice" style="color: white; background-color: rgba(0, 0, 0, 0.8); position: absolute; top: 0px; left: 0px; padding: 5px;"><p></p></div>';
                adBlockDiv.style.display = 'none';
                adBlockDiv.P = adBlockDiv.querySelector('p');
                playerRootDiv.appendChild(adBlockDiv);
            }
            if (adBlockDiv != null) {
                adBlockDiv.P.textContent = 'Blocking' + (data.isMidroll ? ' midroll' : '') + ' ads' + (data.isStrippingAdSegments ? ' (stripping)' : '');
                adBlockDiv.style.display = data.hasAds && playerBufferState.isLive ? 'block' : 'none';
            }
        }
    }
    function getPlayerAndState() {
        function findReactNode(root, constraint) {
            if (root.stateNode && constraint(root.stateNode)) {
                return root.stateNode;
            }
            let node = root.child;
            while (node) {
                const result = findReactNode(node, constraint);
                if (result) {
                    return result;
                }
                node = node.sibling;
            }
            return null;
        }
        function findReactRootNode() {
            let reactRootNode = null;
            const rootNode = document.querySelector('#root');
            if (rootNode && rootNode._reactRootContainer && rootNode._reactRootContainer._internalRoot && rootNode._reactRootContainer._internalRoot.current) {
                reactRootNode = rootNode._reactRootContainer._internalRoot.current;
            }
            if (reactRootNode == null && rootNode != null) {
                const containerName = Object.keys(rootNode).find(x => x.startsWith('__reactContainer'));
                if (containerName != null) {
                    reactRootNode = rootNode[containerName];
                }
            }
            return reactRootNode;
        }
        const reactRootNode = findReactRootNode();
        if (!reactRootNode) {
            return null;
        }
        let player = findReactNode(reactRootNode, node => node.setPlayerActive && node.props && node.props.mediaPlayerInstance);
        player = player && player.props && player.props.mediaPlayerInstance ? player.props.mediaPlayerInstance : null;
        if (player?.playerInstance) {
            player = player.playerInstance;
        }
        const playerState = findReactNode(reactRootNode, node => node.setSrc && node.setInitialPlaybackSettings);
        return {
            player: player,
            state: playerState
        };
    }
    function pickPreferredPlayerQuality(qualities) {
        if (!Array.isArray(qualities)) return null;
        const offered = qualities.filter((quality) => quality && typeof quality === 'object');
        const normalizedName = (quality) => String(quality.name || '').toLowerCase().replace(/\s+/g, '');
        for (const preferredName of ['1440p60', '1080p60', '1440p', '1080p']) {
            const match = offered.find((quality) => normalizedName(quality).startsWith(preferredName));
            if (match) return match;
        }
        for (const preferredHeight of [1440, 1080]) {
            const matches = offered
                .filter((quality) => Number(quality.height) === preferredHeight)
                .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
            if (matches.length) return matches[0];
        }
        return null;
    }
    function setPreferredPlayerQuality() {
        const player = getPlayerAndState()?.player;
        if (!player || typeof player.getQualities !== 'function' || typeof player.setQuality !== 'function') {
            return false;
        }
        try {
            const target = pickPreferredPlayerQuality(player.getQualities());
            if (!target) return false;
            const current = player.getQuality?.();
            const currentHeight = Number(current?.height) || Number(/^(\d+)p/i.exec(current?.name)?.[1]) ||
                getPlayerVideoElement()?.videoHeight;
            if (currentHeight > 1440 || current === target ||
                (current?.group && current.group === target.group) ||
                (!current?.group && current?.name && current.name === target.name)) return true;
            player.setQuality(target, true);
            return true;
        } catch (error) {
            console.debug('[vaft] player API auto-quality attempt failed', error);
            return false;
        }
    }
    window.vaftSetPreferredQuality = setPreferredPlayerQuality;

    function doTwitchPlayerTask(isPausePlay, isReload, isManual = false) {
        if (!isManual && isNavigatorOffline()) {
            if (isReload) {
                playerReloadState.reloadsSuppressed++;
            }
            return;
        }
        const playerAndState = getPlayerAndState();
        if (!playerAndState) {
            console.log('Could not find react root');
            return;
        }
        const player = playerAndState.player;
        const playerState = playerAndState.state;
        if (!player) {
            console.log('Could not find player');
            return;
        }
        if (!playerState) {
            console.log('Could not find player state');
            return;
        }
        if (player.isPaused() || player.core?.paused) {
            return;
        }
        const now = Date.now();
        playerBufferState.lastFixTime = now;
        playerBufferState.numSame = 0;
        if (isPausePlay) {
            player.pause();
            player.play();
            return;
        }
        if (isReload) {
            if (!isManual) {
                const decision = evaluateAutoReload(now);
                if (!decision.allowed) {
                    playerReloadState.reloadsSuppressed++;
                    console.log(`Suppressed automatic player reload (${decision.reason})`);
                    if (decision.reason !== 'offline') {
                        player.pause();
                        player.play();
                    }
                    return;
                }
                playerReloadState.lastReloadAt = now;
                playerReloadState.reloadsInWindow++;
            } else {
                playerReloadState.lastReloadAt = now;
            }
            const lsKeyQuality = 'video-quality';
            const lsKeyMuted = 'video-muted';
            const lsKeyVolume = 'volume';
            let currentQualityLS = null;
            let currentMutedLS = null;
            let currentVolumeLS = null;
            try {
                currentQualityLS = localStorage.getItem(lsKeyQuality);
                currentMutedLS = localStorage.getItem(lsKeyMuted);
                currentVolumeLS = localStorage.getItem(lsKeyVolume);
                if (localStorageHookFailed && player?.core?.state) {
                    localStorage.setItem(lsKeyMuted, JSON.stringify({default:player.core.state.muted}));
                    localStorage.setItem(lsKeyVolume, player.core.state.volume);
                }
                if (localStorageHookFailed && player?.core?.state?.quality?.group) {
                    localStorage.setItem(lsKeyQuality, JSON.stringify({default:player.core.state.quality.group}));
                }
            } catch {}
            console.log('Reloading Twitch player');
            playerState.setSrc({ isNewMediaPlayerInstance: true, refreshAccessToken: true });
            postTwitchWorkerMessage('TriggeredPlayerReload');
            player.play();
            if (localStorageHookFailed && (currentQualityLS || currentMutedLS || currentVolumeLS)) {
                setTimeout(() => {
                    try {
                        if (currentQualityLS) {
                            localStorage.setItem(lsKeyQuality, currentQualityLS);
                        }
                        if (currentMutedLS) {
                            localStorage.setItem(lsKeyMuted, currentMutedLS);
                        }
                        if (currentVolumeLS) {
                            localStorage.setItem(lsKeyVolume, currentVolumeLS);
                        }
                    } catch {}
                }, 3000);
            }
            return;
        }
    }
    window.reloadTwitchPlayer = () => {
        doTwitchPlayerTask(false, true, true);
    };
    function postTwitchWorkerMessage(key, value) {
        twitchWorkers.forEach((worker) => {
            try {
                worker.postMessage({key: key, value: value});
            } catch (error) {
                twitchWorkers.delete(worker);
                console.debug('[vaft] removed inactive worker', error);
            }
        });
    }
    async function handleWorkerFetchRequest(fetchRequest, lifetimeSignal) {
        try {
            const {url, options} = fetchRequest ?? {};
            if (url !== 'https://gql.twitch.tv/gql' || options?.method !== 'POST' ||
                typeof options.body !== 'string' || options.body.length > 8192 ||
                JSON.parse(options.body)?.operationName !== 'PlaybackAccessToken') {
                return {id: fetchRequest?.id, error: 'Unsupported worker request'};
            }
            const supplied = new Headers(options.headers);
            const headers = new Headers();
            for (const name of ['Client-ID', 'X-Device-Id', 'Authorization', 'Client-Integrity',
                'Client-Version', 'Client-Session-Id']) {
                const value = supplied.get(name);
                if (value && value !== 'undefined') headers.set(name, value);
            }
            const deadline = AbortSignal.timeout(WorkerFetchTimeoutMs);
            const signal = lifetimeSignal ? AbortSignal.any([lifetimeSignal, deadline]) : deadline;
            const response = await window.realFetch(url, {
                method: 'POST', body: options.body, headers, signal, redirect: 'error', credentials: 'omit'
            });
            const responseBody = await response.text();
            return {
                id: fetchRequest.id,
                status: response.status,
                statusText: response.statusText,
                headers: Object.fromEntries(response.headers.entries()),
                body: responseBody
            };
        } catch (error) {
            return {
                id: fetchRequest?.id,
                error: 'Worker request failed'
            };
        }
    }
    function hookFetch() {
        const realFetch = window.fetch;
        window.realFetch = realFetch;
        window.fetch = function(input, init, ...args) {
            const isRequest = typeof Request !== 'undefined' && input instanceof Request;
            const isUrlObject = typeof URL !== 'undefined' && input instanceof URL;
            const requestUrl = typeof input === 'string' ? input : isRequest ? input.url : isUrlObject ? input.href : '';
            const csaiType = getCsaiRequestType(requestUrl);
            if (csaiType) {
                const blocked = BlockCsaiAdRequests === true;
                recordCsaiRequest(csaiType, 'fetch', blocked);
                if (blocked) {
                    return Promise.reject(new TypeError('Failed to fetch'));
                }
            }
            let nextInit = init;
            if (/^(?:https:)?\/\/gql\.twitch\.tv(?::443)?\/gql(?:[?#]|$)/i.test(requestUrl)) {
                let requestHeaders;
                try {
                    requestHeaders = new Headers(init?.headers ?? (isRequest ? input.headers : undefined));
                } catch {
                    return realFetch.call(this, input, init, ...args);
                }
                const deviceId = requestHeaders.get('X-Device-Id') ?? requestHeaders.get('Device-ID');
                if (typeof deviceId === 'string' && GQLDeviceID != deviceId) {
                    GQLDeviceID = deviceId;
                    postTwitchWorkerMessage('UpdateDeviceId', GQLDeviceID);
                }
                const clientVersion = requestHeaders.get('Client-Version');
                if (typeof clientVersion === 'string' && clientVersion !== ClientVersion) {
                    postTwitchWorkerMessage('UpdateClientVersion', ClientVersion = clientVersion);
                }
                const clientSession = requestHeaders.get('Client-Session-Id');
                if (typeof clientSession === 'string' && clientSession !== ClientSession) {
                    postTwitchWorkerMessage('UpdateClientSession', ClientSession = clientSession);
                }
                const clientIntegrity = requestHeaders.get('Client-Integrity');
                if (typeof clientIntegrity === 'string' && clientIntegrity !== ClientIntegrityHeader) {
                    postTwitchWorkerMessage('UpdateClientIntegrityHeader', ClientIntegrityHeader = clientIntegrity);
                }
                const authorization = requestHeaders.get('Authorization');
                if (typeof authorization === 'string' && authorization !== AuthorizationHeader) {
                    postTwitchWorkerMessage('UpdateAuthorizationHeader', AuthorizationHeader = authorization);
                }

                const body = typeof nextInit?.body === 'string' ? nextInit.body : null;
                if (body?.includes('PlaybackAccessToken')) {
                    try {
                        let changed = false;
                        const newBody = JSON.parse(body);
                        const operations = Array.isArray(newBody) ? newBody : [newBody];
                        for (const operation of operations) {
                            if (!operation?.operationName?.startsWith('PlaybackAccessToken') &&
                                !/^\s*query\s+PlaybackAccessToken/.test(operation?.query)) continue;
                            const type = operation.variables?.playerType;
                            // In a batch, rewrite in place so responses still match their operation indices.
                            if (type === 'picture-by-picture' && operations.length === 1) {
                                nextInit = {...init, body: ''};
                            } else if (ForceAccessTokenPlayerType && type && type !== ForceAccessTokenPlayerType) {
                                operation.variables.playerType = ForceAccessTokenPlayerType;
                                changed = true;
                            }
                        }
                        if (changed) nextInit = {...init, body: JSON.stringify(newBody)};
                    } catch {
                        console.debug('[vaft] ignored malformed PlaybackAccessToken request body');
                    }
                }
            }
            return realFetch.call(this, input, nextInit, ...args);
        };
    }
    function hookXHR() {
        if (typeof XMLHttpRequest === 'undefined') return;
        const realOpen = XMLHttpRequest.prototype.open;
        const realSend = XMLHttpRequest.prototype.send;
        const realAbort = XMLHttpRequest.prototype.abort;
        const requests = new WeakMap();

        // A single XMLHttpRequest can be opened again, even from its own event handlers.
        function reset(xhr) {
            const previous = requests.get(xhr);
            if (!previous) return;
            requests.delete(xhr);
            for (const key of previous.overrides) delete xhr[key];
        }
        XMLHttpRequest.prototype.open = function(method, url, ...args) {
            reset(this);
            const type = getCsaiRequestType(url instanceof URL ? url.href : url);
            if (type) requests.set(this, { type, overrides: [] });
            return realOpen.call(this, method, url, ...args);
        };
        XMLHttpRequest.prototype.abort = function() {
            reset(this);
            return realAbort.call(this);
        };
        XMLHttpRequest.prototype.send = function(...args) {
            const request = requests.get(this);
            if (!request) return realSend.apply(this, args);
            if (request.sent) throw new DOMException('Request already sent', 'InvalidStateError');
            const blocked = BlockCsaiAdRequests === true;
            recordCsaiRequest(request.type, 'xhr', blocked);
            if (!blocked) return realSend.apply(this, args);
            request.sent = true;
            setTimeout(() => {
                if (requests.get(this) !== request) return;
                const finalState = {
                    readyState: 4, status: 0, statusText: '', responseURL: '',
                    response: this.responseType === '' || this.responseType === 'text' ? '' : null,
                };
                for (const [key, value] of Object.entries(finalState)) {
                    try {
                        Object.defineProperty(this, key, { value, configurable: true });
                        request.overrides.push(key);
                    } catch {}
                }
                this.dispatchEvent(new Event('readystatechange'));
                if (requests.get(this) === request) this.dispatchEvent(new ProgressEvent('error'));
                if (requests.get(this) === request) this.dispatchEvent(new ProgressEvent('loadend'));
            }, 0);
        };
    }
    function onContentLoaded() {
        let forceVisible = true;
        try {
            forceVisible = localStorage.getItem('vaftNativeVisibility') !== 'on';
        } catch {}
        if (forceVisible) {
            try {
                Object.defineProperty(document, 'visibilityState', {
                    get() {
                        return 'visible';
                    }
                });
            } catch {}
            try {
                Object.defineProperty(document, 'hidden', {
                    get() {
                        return false;
                    }
                });
            } catch {}
        }
        const block = e => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
        };
        let wasVideoPlaying = true;
        let latencyTimer = null;
        const visibilityChange = e => {
            const isChrome = typeof chrome !== 'undefined';
            const video = getPlayerVideoElement();
            if (video) {
                if (isDocumentActuallyHidden()) {
                    wasVideoPlaying = !video.paused && !video.ended;
                } else {
                    if (!playerBufferState.hasStreamStarted) {
                        playerBufferState.hasStreamStarted = true;
                    }
                    if (isChrome && wasVideoPlaying && !video.ended && video.paused && video.muted) {
                        video.play();
                    }
                    clearTimeout(latencyTimer);
                    latencyTimer = setTimeout(() => {
                        try {
                            if (isDocumentActuallyHidden() || isActivelyStrippingAds || playerBufferState.lastFixTime > Date.now() - PlayerBufferingMinRepeatDelay) {
                                return;
                            }
                            const playerAndState = playerForMonitoringBuffering || getPlayerAndState();
                            const player = playerAndState?.player;
                            if (!player?.getLiveLatency || playerAndState.state?.props?.content?.type !== 'live') {
                                return;
                            }
                            if (player.getLiveLatency() > (player.isLiveLowLatency?.() ? 5 : 15)) {
                                doTwitchPlayerTask(true, false);
                            }
                        } catch {}
                    }, 3000);
                }
            }
            if (forceVisible) block(e);
        };
        document.addEventListener('visibilitychange', visibilityChange, true);
        if (forceVisible) {
            document.addEventListener('webkitvisibilitychange', visibilityChange, true);
            document.addEventListener('mozvisibilitychange', visibilityChange, true);
            document.addEventListener('hasFocus', block, true);
            try {
                if (/Firefox/.test(navigator.userAgent)) {
                    Object.defineProperty(document, 'mozHidden', {
                        get() {
                            return false;
                        }
                    });
                } else {
                    Object.defineProperty(document, 'webkitHidden', {
                        get() {
                            return false;
                        }
                    });
                }
            } catch {}
        }
        try {
            const keysToCache = [
                'video-quality',
                'video-muted',
                'volume',
                'lowLatencyModeEnabled',
                'persistenceEnabled',
            ];
            const cachedValues = new Map();
            for (let i = 0; i < keysToCache.length; i++) {
                cachedValues.set(keysToCache[i], localStorage.getItem(keysToCache[i]));
            }
            const realSetItem = localStorage.setItem;
            localStorage.setItem = function(key, value) {
                if (cachedValues.has(key)) {
                    cachedValues.set(key, value);
                }
                realSetItem.apply(this, arguments);
            };
            const realGetItem = localStorage.getItem;
            localStorage.getItem = function(key) {
                if (cachedValues.has(key)) {
                    return cachedValues.get(key);
                }
                return realGetItem.apply(this, arguments);
            };
            if (!localStorage.getItem.toString().includes(Object.keys({cachedValues})[0])) {
                localStorageHookFailed = true;
            }
        } catch (err) {
            console.log('localStorageHooks failed ' + err);
            localStorageHookFailed = true;
        }
    }
    declareOptions(window);
    let renderModes = null;
    let autoQualityMode = 'on';
    try {
        BlockCsaiAdRequests = localStorage.getItem('twitchAdSolutions_blockCsaiAdRequests') === 'true';
        if (localStorage.getItem('vaftAutoQuality') === 'off') autoQualityMode = 'off';
        const storedSignedOut = localStorage.getItem('vaftBackupTokensSignedOut');
        if (storedSignedOut === 'off' || storedSignedOut === 'false') BackupTokensSignedOut = false;
        else if (storedSignedOut === 'on' || storedSignedOut === 'true') BackupTokensSignedOut = true;
    } catch {}
    const allBackupPlayerTypes = BackupPlayerTypes;
    const applyAdBackupMode = (mode) => {
        BackupPlayerTypes = mode === 'source' ? allBackupPlayerTypes.filter((x) => x !== 'autoplay') : allBackupPlayerTypes;
    };
    try {
        applyAdBackupMode(localStorage.getItem('adBackupMode'));
    } catch {}
    hookWindowWorker();
    hookFetch();
    hookXHR();
    if (PlayerBufferingFix) {
        monitorPlayerBuffering();
    }
    if (document.readyState === "complete" || document.readyState === "loaded" || document.readyState === "interactive") {
        onContentLoaded();
    } else {
        window.addEventListener("DOMContentLoaded", function() {
            onContentLoaded();
        });
    }
    window.simulateAds = (depth) => {
        if (depth === undefined || depth < 0) {
            console.log('Ad depth paramter required (0 = no simulated ad, 1+ = use backup player for given depth)');
            return;
        }
        postTwitchWorkerMessage('SimulateAds', depth);
    };
    window.allSegmentsAreAdSegments = () => {
        postTwitchWorkerMessage('AllSegmentsAreAdSegments');
    };
    window.setAdBackupMode = (mode) => {
        mode = mode === 'source' ? 'source' : '360p';
        applyAdBackupMode(mode);
        try {
            localStorage.setItem('adBackupMode', mode);
        } catch {}
        postTwitchWorkerMessage('UpdateBackupPlayerTypes', BackupPlayerTypes);
        renderModes?.();
    };
    window.getAutoQuality = () => autoQualityMode;
    window.getBackupTokensSignedOut = () => BackupTokensSignedOut === true;
    window.setBackupTokensSignedOut = (enabled) => {
        BackupTokensSignedOut = enabled === true || enabled === 'true' || enabled === 'on';
        vaftRuntimeStatus.backupTokenMode = null;
        try {
            localStorage.setItem('vaftBackupTokensSignedOut', BackupTokensSignedOut ? 'on' : 'off');
        } catch {}
        postTwitchWorkerMessage('UpdateBackupTokensSignedOut', BackupTokensSignedOut);
        renderModes?.();
        return BackupTokensSignedOut;
    };
    window.getCsaiBlocking = () => BlockCsaiAdRequests === true;
    window.setCsaiBlocking = (enabled) => {
        BlockCsaiAdRequests = enabled === true || enabled === 'true' || enabled === 'on';
        try {
            localStorage.setItem('twitchAdSolutions_blockCsaiAdRequests', BlockCsaiAdRequests ? 'true' : 'false');
        } catch {}
        renderModes?.();
        return BlockCsaiAdRequests;
    };
    window.setAutoQuality = (mode) => {
        autoQualityMode = mode === 'off' ? 'off' : 'on';
        try {
            localStorage.setItem('vaftAutoQuality', autoQualityMode);
        } catch {}
        renderModes?.(autoQualityMode === 'on');
    };
    window.vaftStatus = () => {
        return {
            version: '37.8.0',
            workerCount: twitchWorkers.size,
            backupMode: BackupPlayerTypes.includes('autoplay') ? '360p' : 'source',
            backupTokensSignedOut: BackupTokensSignedOut === true,
            autoQuality: autoQualityMode,
            blockCsaiAdRequests: BlockCsaiAdRequests,
            offline: isNavigatorOffline(),
            reloadCooldownActive: isAutoReloadCooldownActive(),
            reloadsSuppressed: playerReloadState.reloadsSuppressed,
            csai: getCsaiStatsSnapshot(),
            ...vaftRuntimeStatus
        };
    };
    window.addEventListener('storage', (e) => {
        if (e.storageArea && e.storageArea !== localStorage) return;
        const cleared = e.key === null;
        if (cleared || e.key === 'adBackupMode') {
            applyAdBackupMode(e.newValue);
            postTwitchWorkerMessage('UpdateBackupPlayerTypes', BackupPlayerTypes);
        }
        if (cleared || e.key === 'vaftBackupTokensSignedOut') {
            BackupTokensSignedOut = !(e.newValue === 'off' || e.newValue === 'false');
            postTwitchWorkerMessage('UpdateBackupTokensSignedOut', BackupTokensSignedOut);
        }
        if (cleared || e.key === 'twitchAdSolutions_blockCsaiAdRequests') {
            BlockCsaiAdRequests = e.newValue === 'true';
        }
        if (cleared || e.key === 'vaftAutoQuality') {
            autoQualityMode = e.newValue === 'off' ? 'off' : 'on';
            renderModes?.(autoQualityMode === 'on');
        } else if (e.key === 'adBackupMode' || e.key === 'vaftBackupTokensSignedOut' || e.key === 'twitchAdSolutions_blockCsaiAdRequests') {
            renderModes?.();
        }
    });
    if (isTopFrame() && typeof document?.createElement === 'function' && typeof navigator !== 'undefined') renderModes = installControls();
    function installControls() {
        const lang = navigator.language.split('-')[0];
        const local = (en, de, fr) => lang === 'de' ? de : lang === 'fr' ? fr : en;
        const adLabel = local('Ad', 'Werbung', 'Pub');
        const qualityLabel = local('Quality', 'Qualität', 'Qualité');
        const source = local('Source', 'Quelle', 'Source');
        const off = local('Off', 'Aus', 'Désactivée');
        const on = local('on', 'an', 'activé');
        const diagnostics = local('Diagnostics', 'Diagnose', 'Diagnostic');
        const box = document.createElement('div');
        box.id = 'vaft-ad-mode';
        box.lang = ['de', 'fr'].includes(lang) ? lang : 'en';
        box.innerHTML = `
            <span class="vaft-group" role="group" aria-label="${adLabel}">
                <span>${adLabel}</span>
                <button type="button" data-kind="ad" data-mode="360p">360p</button>
                <button type="button" data-kind="ad" data-mode="source">${source}</button>
            </span>
            <span class="vaft-group" role="group" aria-label="${qualityLabel}">
                <span>${qualityLabel}</span>
                <button type="button" data-kind="quality" data-mode="on">Auto</button>
                <button type="button" data-kind="quality" data-mode="off">${off}</button>
            </span>
            <details class="vaft-diagnostics">
                <summary>${diagnostics}</summary>
                <div class="vaft-diagnostics-body">
                    <textarea readonly rows="8"></textarea>
                    <button type="button">${local('Copy diagnostics', 'Diagnose kopieren', 'Copier le diagnostic')}</button>
                    <small role="status"></small>
                </div>
            </details>`;
        const buttons = box.querySelectorAll('button[data-kind]');
        const hints = {
            '360p': local('Use 360p if both Source feeds have ads', 'Bei Werbung in beiden Quellstreams auf 360p wechseln', 'Passer en 360p si les deux flux Source ont de la pub'),
            source: local('Keep Source quality even if playback freezes during ads', 'Quellqualität behalten, auch wenn das Bild bei Werbung einfriert', 'Garder la qualité Source même si la lecture se fige pendant la pub'),
            on: local('Prefer 1440p60 or 1080p60 when available', 'Wenn verfügbar, 1440p60 oder 1080p60 bevorzugen', 'Privilégier 1440p60 ou 1080p60 si disponible'),
            off: local('Leave the player quality unchanged', 'Qualität dem Player überlassen', 'Ne pas modifier la qualité du lecteur')
        };
        for (const button of buttons) {
            button.title = hints[button.dataset.mode];
            button.addEventListener('click', () => {
                if (button.dataset.kind === 'ad') window.setAdBackupMode(button.dataset.mode);
                else window.setAutoQuality(button.dataset.mode);
            });
        }
        const details = box.querySelector('details');
        const panel = box.querySelector('.vaft-diagnostics-body');
        const output = panel.querySelector('textarea');
        const copy = panel.querySelector('button');
        const status = panel.querySelector('small');
        output.setAttribute('aria-label', local('Playback diagnostics', 'Wiedergabediagnose', 'Diagnostic de lecture'));

        function positionPanel() {
            if (!details.open || !box.isConnected) return;
            const anchor = box.getBoundingClientRect();
            const left = Math.max(8, Math.min(anchor.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8));
            panel.style.left = (left - anchor.left) + 'px';
            panel.classList.remove('vaft-above');
            panel.style.removeProperty('max-height');
            // The logged-out Twitch banner can cover the bottom of the viewport.
            const rect = panel.getBoundingClientRect();
            const visible = rect.bottom <= innerHeight - 8 &&
                panel.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 4));
            if (visible) return;
            const above = anchor.top - 14;
            const below = innerHeight - anchor.bottom - 14;
            const openAbove = above >= rect.height || above > below;
            if (openAbove) panel.classList.add('vaft-above');
            panel.style.maxHeight = Math.max(0, openAbove ? above : below) + 'px';
        }

        function refreshReport(opening = false) {
            if (!details.open || !box.isConnected) return;
            const current = window.vaftStatus();
            const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
            const activity = current.strippingSegments === true ? local('segment filtering', 'Segmente gefiltert', 'filtrage des segments')
                : current.showingAd === true ? local('ad break', 'Werbepause', 'pause pub')
                : Number.isFinite(current.lastUpdate) ? local('no reported ad break', 'keine Werbung gemeldet', 'aucune pub signalée')
                : local('waiting for player report', 'warte auf den Player', 'en attente du lecteur');
            const backupAuth = current.backupTokensSignedOut === false ? 'signed-in'
                : current.backupTokenMode === 'signed-in' ? 'signed-in'
                : 'signed-out';
            // Only formatted flags, numeric counters and the version may enter the clipboard.
            const report = [
                'Twitch Adblock ' + (/^\d+\.\d+\.\d+$/.test(current.version) ? current.version : '?'),
                local('Twitch workers', 'Twitch-Worker', 'Workers Twitch') + ': ' + count(current.workerCount),
                local('Player activity', 'Wiedergabe', 'Lecture') + ': ' + activity,
                local('Backup mode', 'Ersatzqualität', 'Qualité de secours') + ': ' + (current.backupMode === 'source' ? source : '360p'),
                local('Backup auth', 'Ersatz-Auth', 'Auth secours') + ': ' + backupAuth,
                local('Fallback reported', 'Ersatzstream', 'Flux de secours') + ': ' + (current.backupPlayerType ? local('yes', 'ja', 'oui') : local('no', 'nein', 'non')),
                local('Auto quality', 'Auto-Qualität', 'Qualité auto') + ': ' + (current.autoQuality === 'off' ? off.toLowerCase() : local('on', 'an', 'activée')),
                local('CSAI blocking', 'CSAI-Blockierung', 'Blocage CSAI') + ': ' + (current.blockCsaiAdRequests === true ? on : local('off', 'aus', 'désactivé')),
                local('CSAI requests / blocked', 'CSAI-Anfragen / blockiert', 'Requêtes CSAI / bloquées') + ': ' + count(current.csai?.total) + ' / ' + count(current.csai?.blocked),
                local('Reloads suppressed', 'Unterdrückte Reloads', 'Rechargements bloqués') + ': ' + count(current.reloadsSuppressed)
            ].join('\n');
            if (!opening && output.value === report) return;
            if (output.value !== report) output.value = report;
            status.textContent = '';
            resizeReport();
        }
        function resizeReport() {
            if (!details.open) return;
            output.style.height = 'auto';
            output.style.height = (output.scrollHeight + 2) + 'px';
            positionPanel();
        }
        details.addEventListener('toggle', () => {
            status.textContent = '';
            if (details.open) {
                refreshReport(true);
                window.addEventListener('resize', resizeReport);
            } else {
                window.removeEventListener('resize', resizeReport);
            }
        });
        details.addEventListener('keydown', event => {
            if (event.key === 'Escape' && details.open) {
                event.stopPropagation();
                details.open = false;
                details.querySelector('summary').focus();
            }
        });
        copy.addEventListener('click', async () => {
            refreshReport();
            const text = output.value;
            try {
                await navigator.clipboard.writeText(text);
                if (details.open && output.value === text) status.textContent = local('Copied.', 'Kopiert.', 'Copié.');
            } catch {
                if (!details.open) return;
                output.focus();
                output.select();
                status.textContent = local('Copy the selected text.', 'Markierten Text kopieren.', 'Copiez le texte sélectionné.');
            }
            positionPanel();
        });

        const resetAutoQuality = startAutoQuality();
        let share = null;
        function render(resetQuality = false) {
            if (resetQuality) resetAutoQuality();
            const adMode = BackupPlayerTypes.includes('autoplay') ? '360p' : 'source';
            for (const button of buttons) {
                const mode = button.dataset.kind === 'ad' ? adMode : window.getAutoQuality();
                const pressed = String(button.dataset.mode === mode);
                if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
            }
            refreshReport();
        }
        function ensureAdModeButtons() {
            if (isDocumentActuallyHidden()) return;
            if (box.isConnected && box.nextElementSibling === share) {
                refreshReport();
                return;
            }
            if (details.open) details.open = false;
            share = document.querySelector('[data-a-target="share-button"]');
            if (!share) {
                box.remove();
                return;
            }
            share.before(box);
            render();
        }
        function mount() {
            const style = document.createElement('style');
            style.textContent = `
                .player-adblock-notice, [data-a-target="video-ad-label"],
                div:has(> [data-a-target="video-ad-label"]), [data-a-target="video-ad-countdown"],
                [data-test-selector="ad-banner-default-text"] { display: none !important }
                #vaft-ad-mode {
                    position: relative;
                    display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: flex-end;
                    min-width: 0; max-width: 100%; gap: 6px 8px; margin-inline-end: 6px;
                    font-size: 12px; line-height: 1.4; font-weight: 600; color: var(--color-text-base, #efeff1);
                }
                #vaft-ad-mode .vaft-group { display: inline-flex; align-items: center; gap: 2px }
                #vaft-ad-mode .vaft-group span { margin-inline-end: 2px; color: var(--color-text-alt-2, #adadb8) }
                #vaft-ad-mode button, #vaft-ad-mode summary {
                    box-sizing: border-box; cursor: pointer; white-space: nowrap; color: inherit;
                    font: inherit; border: 0; border-radius: 5px; padding: 0 6px; line-height: 25px;
                }
                #vaft-ad-mode button {
                    background: var(--color-background-button-secondary-default, #2f2f35);
                    color: var(--color-text-button-secondary, #efeff1);
                }
                #vaft-ad-mode button[aria-pressed="true"] {
                    background: var(--color-background-button-primary-default, #772ce8);
                    color: var(--color-text-button-primary, white);
                }
                #vaft-ad-mode summary { display: list-item; padding-inline: 3px; list-style-position: inside }
                #vaft-ad-mode details { position: static }
                #vaft-ad-mode details[open] summary { background: var(--color-background-button-secondary-default, #2f2f35) }
                @media (hover: hover) {
                    #vaft-ad-mode button:hover, #vaft-ad-mode summary:hover {
                        background: var(--color-background-button-secondary-hover, color-mix(in srgb, var(--color-background-button-secondary-default, #2f2f35), currentColor 12%));
                        color: var(--color-text-button-secondary, #fff);
                    }
                    #vaft-ad-mode button[aria-pressed="true"]:hover {
                        background: var(--color-background-button-primary-hover, #5c16c5);
                        color: var(--color-text-button-primary, white);
                    }
                }
                #vaft-ad-mode :focus-visible { outline: 2px solid var(--color-text-base, #efeff1); outline-offset: 0 }
                #vaft-ad-mode button:active, #vaft-ad-mode summary:active { box-shadow: inset 0 0 0 2px currentColor }
                @media (forced-colors: active) {
                    #vaft-ad-mode button[aria-pressed="true"] { border: 2px solid Highlight }
                }
                @media (pointer: coarse) {
                    #vaft-ad-mode button, #vaft-ad-mode summary { line-height: 44px; min-width: 44px }
                }
                #vaft-ad-mode .vaft-diagnostics-body {
                    box-sizing: border-box; position: absolute; z-index: 9; top: calc(100% + 6px);
                    width: min(332px, 100vw - 16px); max-height: calc(100dvh - 16px); overflow: auto;
                    padding: 12px; border: 1px solid var(--color-border-base, #53535f); border-radius: 8px;
                    background: var(--color-background-base, #18181b); box-shadow: 0 4px 16px rgb(0 0 0 / 18%);
                }
                #vaft-ad-mode .vaft-above { top: auto; bottom: calc(100% + 6px) }
                #vaft-ad-mode textarea {
                    display: block; box-sizing: border-box; width: 100%; resize: vertical; margin: 0 0 10px;
                    padding: 6px 8px; background: inherit; color: inherit; font: 12px/1.5 monospace;
                    border: 1px solid var(--color-border-base, #53535f); border-radius: 4px;
                }
                #vaft-ad-mode small:not(:empty) { display: block; margin-top: 6px; font-size: 12px; font-weight: 400 }
            `;
            document.head.append(style);
            ensureAdModeButtons();
            setInterval(ensureAdModeButtons, 1000);
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
        else mount();

        return render;
    }

    function startAutoQuality() {
        let lastVideo = null;
        let lastUrl = '';
        let busy = false;
        let done = false;
        const isAutoQualityOn = () => window.getAutoQuality() === 'on';
        const setQuality = () => window.vaftSetPreferredQuality();
        setInterval(async () => {
            if (busy || isDocumentActuallyHidden()) return;
            if (typeof isClipPage === 'function' ? isClipPage() : (typeof location !== 'undefined' && /\/clip\//i.test(location.pathname || ''))) return;
            if (!isAutoQualityOn()) return;
            const video = getPlayerVideoElement();
            if (video !== lastVideo || location.href !== lastUrl) {
                lastVideo = video;
                lastUrl = location.href;
                done = false;
            }
            if (vaftRuntimeStatus.showingAd) { done = false; return; }
            if (done || !video || video.readyState < 2) return;
            busy = true;
            try {
                done = await setQuality();
            } catch (error) {
                done = false;
                console.debug('[vaft] auto-quality attempt failed', error);
            } finally {
                busy = false;
            }
        }, 3000);
        return () => { done = false; };
    }
})();
