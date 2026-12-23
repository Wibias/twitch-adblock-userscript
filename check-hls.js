const assert = require('node:assert/strict');
const vm = require('node:vm');

async function createWorker(src, fetch, tokenResponse = () => new Response(null, {status: 503}), clientVersion, extraPage = {}) {
    let blob, receive, onError;
    const messages = [];
    class FixtureURL extends URL {
        static createObjectURL(value) { blob = value; return 'blob:fixture'; }
        static revokeObjectURL() {}
    }
    class FixtureXHR {
        open() {}
        overrideMimeType() {}
        send() { this.responseText = '/* fixture worker */'; }
    }
    class FixtureWorker {
        terminate() {}
        addEventListener(type, fn) {
            if (type === 'message') messages.push(fn);
            if (type === 'error') onError = fn;
        }
        postMessage(data) { receive({data}); }
    }
    const page = {
        URL: FixtureURL, Blob, Worker: FixtureWorker, XMLHttpRequest: FixtureXHR, AbortController,
        AbortSignal, Request, Headers, fetch: tokenResponse, addEventListener() {}, setTimeout() {},
        document: {getElementsByTagName: () => [], querySelector: () => null},
        ...extraPage,
    };
    page.window = page.self = page;
    vm.runInNewContext(src, page);
    if (clientVersion) page.ClientVersion = clientVersion;
    if (extraPage.authHeader) {
        page.AuthorizationHeader = extraPage.authHeader;
        page.GQLDeviceID = extraPage.deviceId || 'logged-in-device-id';
        page.ClientIntegrityHeader = 'integrity-secret';
        page.ClientSession = 'session-secret';
    }
    new page.Worker('blob:https://www.twitch.tv/fixture');
    const worker = {
        URL, Request, Response, Headers, fetch, setTimeout, clearTimeout,
        addEventListener(type, fn) { if (type === 'message') receive = fn; },
        postMessage(data) { for (const listener of messages) listener({data}); },
    };
    worker.self = worker;
    vm.runInNewContext(await blob.text(), worker);
    return {fetch: worker.fetch, status: page.vaftStatus, page, worker, reportError: () => onError?.()};
}

const master = 'https://usher.ttvnw.net/api/channel/hls/fixture.m3u8';
const variant = 'https://video.example.test/source.m3u8?sig=abc&expires=123';
const segment = 'https://video.example.test/ad.ts';
const midroll = [
    '#EXTM3U', '#EXT-X-DATERANGE:ID="stitched-ad",X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL"',
    '#EXT-X-TWITCH-PREFETCH:https://video.example.test/prefetch.ts', '#EXTINF:2,ad', segment,
].join('\n');
const live = '#EXTM3U\n#EXTINF:2,live\nhttps://video.example.test/live.ts';

function hlsResponse(url, text) {
    const response = new Response(text, {
        statusText: 'Playlist ready',
        headers: {'Content-Type': 'application/vnd.apple.mpegurl', 'X-Test': 'fixture', 'Content-Length': String(text.length)},
    });
    return Object.defineProperties(response, {
        url: {value: url}, type: {value: 'cors'}, redirected: {value: true},
    });
}

function checkResponse(response, url) {
    assert.equal(response.status, 200);
    assert.equal(response.statusText, 'Playlist ready');
    assert.equal(response.url, url);
    assert.equal(response.type, 'cors');
    assert.equal(response.redirected, true);
    assert.equal(response.headers.get('X-Test'), 'fixture');
    assert.equal(response.headers.get('Content-Type'), 'application/vnd.apple.mpegurl');
}

async function runHlsChecks(src) {
    const backupVariant = 'https://video.example.test/backup.m3u8?sig=temporary';
    const requests = [];
    let offerBackup = true;
    const backup = await createWorker(src, async url => {
        requests.push(url);
        if (url === variant) return new Response(midroll);
        if (url === backupVariant) return offerBackup ? new Response(live) : new Response(null, {status: 403});
        const media = url === master ? variant : backupVariant;
        return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="avc1.42E01E"\n' + media);
    }, async () => offerBackup
        ? Response.json({data: {streamPlaybackAccessToken: {signature: 'fixture', value: 'sample'}}})
        : new Response(null, {status: 204}));
    await backup.fetch(master);
    backup.reportError();
    assert.equal(backup.status().workerCount, 1, 'a worker can keep running after an error event');
    assert.equal(await (await backup.fetch(variant)).text(), live, 'clean backup replaces the stitched playlist');
    assert.equal(backup.status().backupPlayerType, 'site');
    assert.equal(backup.status().backupTokenMode, 'signed-out');
    assert.equal(backup.status().pinnedBackupPlayerType, 'site');
    assert.equal(backup.status().strippingSegments, false);
    offerBackup = false;
    assert.doesNotMatch(await (await backup.fetch(variant)).text(), /PREFETCH/);
    assert.equal(backup.status().backupPlayerType, null, 'a retired backup must not remain active');
    assert.equal(backup.status().strippingSegments, true);
    assert.ok(!requests.includes(null));
    await createWorker(src, async () => new Response(), undefined, "fixture's build");

    const oldUrl = 'https://video.example.test/old.m3u8';
    const newUrl = 'https://video.example.test/new.m3u8';
    let activeUrl = oldUrl;
    const refresh = await createWorker(src, async url => {
        if (url === oldUrl) throw new Error('unreachable old rendition');
        return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720\n' + activeUrl);
    });
    await refresh.fetch(master + '?sig=one');
    activeUrl = newUrl;
    assert.ok((await (await refresh.fetch(master + '?sig=two')).text()).includes(newUrl),
        'a failed freshness probe must not discard the new master');

    for (const useV2 of [false, true]) {
        const url = useV2 ? master.replace('/api/', '/api/v2/') : master;
        const requestLog = [];
        let time = '10.5';
        const timed = await createWorker(src, async input => {
            requestLog.push(input);
            if (input === variant) return new Response(live);
            const tag = useV2 ? '#EXT-X-SESSION-DATA:DATA-ID="SERVER-TIME",VALUE="' : '#EXT-X-TWITCH-INFO:SERVER-TIME="';
            return new Response('#EXTM3U\n' + tag + time + '"\n#EXT-X-STREAM-INF:RESOLUTION=1280x720\n' + variant);
        });
        await timed.fetch(url);
        await timed.fetch(url);
        time = '12.3';
        assert.ok((await (await timed.fetch(url)).text()).includes('"12.3"'));
        assert.deepEqual(requestLog, [url, url, url], 'a clock update alone needs no extra rendition request');
    }

    for (const [mainUrl, mediaUrl, asInput] of [
        [master + '?sig=abc', variant, url => url],
        [master, variant.split('?')[0], url => url],
        [master + '?parent_domains=example.test&sig=abc', variant, url => new URL(url)],
        [master + '?parent_domains=example.test&sig=abc', variant, url => new Request(url, {headers: {'X-Test': 'fixture'}})],
    ]) {
        let media = midroll;
        const calls = [];
        const fixture = await createWorker(src, async input => {
            const url = input instanceof Request ? input.url : String(input);
            calls.push(input);
            if (url.startsWith(master)) {
                return hlsResponse(url, '#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080,CODECS="av01.0.08M.08,mp4a.40.2"\n' + mediaUrl);
            }
            return hlsResponse(url, url === mediaUrl ? media : 'unexpected segment request');
        });
        const playlist = await fixture.fetch(asInput(mainUrl));
        checkResponse(playlist, String(calls[0] instanceof Request ? calls[0].url : calls[0]));
        assert.equal(playlist.headers.get('Content-Length'), String((await playlist.text()).length));
        const filtered = await fixture.fetch(asInput(mediaUrl));
        checkResponse(filtered, mediaUrl);
        checkResponse(filtered.clone(), mediaUrl);
        assert.equal(filtered.headers.get('Content-Length'), null, 'changed bodies cannot advertise the old size');
        assert.doesNotMatch(await filtered.text(), /PREFETCH/, 'signed media playlists must reach ad stripping');
        assert.equal(fixture.status().showingAd, true);
        assert.equal(fixture.status().channel, 'fixture');
        assert.equal(fixture.status().isMidroll, true);
        assert.equal(fixture.status().numStrippedAdSegments, 1);
        assert.equal((await fixture.fetch(asInput(segment))).status, 403, 'AV1 ad segment must never receive the AVC blank');
        assert.equal(calls.length, 2);
        const first = calls[0];
        assert.doesNotMatch(first instanceof Request ? first.url : String(first), /parent_domains/);
        if (asInput(mainUrl) instanceof Request) assert.equal(first.headers.get('X-Test'), 'fixture');
        media = live;
        assert.equal(await (await fixture.fetch(asInput(mediaUrl))).text(), live);
        assert.equal(fixture.status().showingAd, false);
        assert.equal(fixture.status().isMidroll, false);
        assert.equal(fixture.status().strippingSegments, false);
        assert.equal(fixture.status().numStrippedAdSegments, 0);
    }

    for (const [label, frameElement, loc, expectedActive] of [
        ['top frame on twitch.tv', null, {hostname: 'www.twitch.tv', pathname: '/fixture'}, true],
        ['clips.twitch.tv top frame', null, {hostname: 'clips.twitch.tv', pathname: '/SomeSlug'}, false],
        ['hidden twitch.tv helper iframe', {}, {hostname: 'www.twitch.tv', pathname: '/auth'}, false],
        ['player.twitch.tv embed iframe', {}, {hostname: 'player.twitch.tv', pathname: '/'}, true],
        ['embed.twitch.tv iframe', {}, {hostname: 'embed.twitch.tv', pathname: '/'}, true],
        ['twitch.tv /embed/ iframe', {}, {hostname: 'www.twitch.tv', pathname: '/embed/fixture'}, true],
    ]) {
        const ctx = {
            URL, Blob, Worker: class {}, XMLHttpRequest: class {}, AbortController, AbortSignal, Request, Headers,
            fetch: async () => new Response(), addEventListener() {}, setTimeout() {},
            document: {getElementsByTagName: () => [], querySelector: () => null},
            frameElement, location: loc,
        };
        ctx.window = ctx.self = ctx;
        vm.runInNewContext(src, ctx);
        assert.equal(typeof ctx.twitchAdSolutionsVersion === 'number', expectedActive, label);
    }

    const gqlCalls = [];
    const pinFixture = await createWorker(src, async url => {
        if (url === master) {
            return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="avc1.42E01E"\n' + variant);
        }
        if (url === variant) return new Response(midroll);
        if (url.includes('token=ios-token')) {
            return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="avc1.42E01E"\nhttps://video.example.test/ios.m3u8');
        }
        if (url === 'https://video.example.test/ios.m3u8') return new Response(live);
        if (url.includes('token=web-ad-token')) {
            return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="avc1.42E01E"\nhttps://video.example.test/web-ad.m3u8');
        }
        if (url === 'https://video.example.test/web-ad.m3u8') return new Response(midroll);
        return new Response(null, {status: 404});
    }, async (url, options) => {
        const parsed = JSON.parse(options.body);
        gqlCalls.push({
            playerType: parsed.variables.playerType,
            platform: parsed.variables.platform,
            headers: Object.fromEntries(new Headers(options.headers).entries()),
        });
        const token = parsed.variables.platform === 'ios' ? 'ios-token' : 'web-ad-token';
        return Response.json({data: {streamPlaybackAccessToken: {signature: 'sig', value: token}}});
    }, 'v-test', {authHeader: 'OAuth secret-user-token', deviceId: 'logged-in-device-id'});
    pinFixture.worker.PlayerReloadMinimalRequestsTime = 0;
    await pinFixture.fetch(master);
    assert.equal(await (await pinFixture.fetch(variant)).text(), live);
    assert.equal(pinFixture.status().backupPlayerType, 'site-IOS');
    assert.equal(pinFixture.status().pinnedBackupPlayerType, 'site-IOS');
    assert.equal(pinFixture.status().backupCooldownCount, 1);
    assert.equal(pinFixture.status().backupTokenMode, 'signed-out');
    assert.equal(gqlCalls.length, 2);
    assert.equal(gqlCalls[0].platform, 'web');
    assert.equal(gqlCalls[1].playerType, 'site');
    assert.equal(gqlCalls[1].platform, 'ios');
    assert.equal(gqlCalls[0].headers['authorization'], undefined);
    assert.equal(gqlCalls[0].headers['client-integrity'], undefined);
    assert.equal(gqlCalls[0].headers['client-session-id'], undefined);
    assert.notEqual(gqlCalls[0].headers['x-device-id'], 'logged-in-device-id');
    assert.equal(await (await pinFixture.fetch(variant)).text(), live);
    assert.equal(gqlCalls.length, 2, 'pinned backup cache should satisfy the next poll without extra GQL calls');

    const autoplayFixture = await createWorker(src, async url => {
        if (url === master) {
            return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="avc1.42E01E"\n' + variant);
        }
        if (url === variant) return new Response(midroll);
        if (url.includes('token=autoplay-clean')) {
            return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800,RESOLUTION=640x360,CODECS="avc1.42E01E"\nhttps://video.example.test/autoplay.m3u8');
        }
        if (url === 'https://video.example.test/autoplay.m3u8') return new Response(live);
        return new Response(null, {status: 404});
    }, async (url, options) => {
        const parsed = JSON.parse(options.body);
        if (parsed.variables.playerType === 'autoplay') {
            return Response.json({data: {streamPlaybackAccessToken: {signature: 'sig', value: 'autoplay-clean'}}});
        }
        return new Response(null, {status: 500});
    });
    await autoplayFixture.fetch(master);
    assert.equal(await (await autoplayFixture.fetch(variant)).text(), live);
    assert.equal(autoplayFixture.status().backupPlayerType, 'autoplay');
    assert.equal(autoplayFixture.status().pinnedBackupPlayerType, null, 'autoplay must never be pinned');

    const fallbackAuthCalls = [];
    const signedInFallback = await createWorker(src, async url => {
        if (url === master) {
            return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="avc1.42E01E"\n' + variant);
        }
        if (url === variant) return new Response(midroll);
        if (url.includes('token=signed-in-ok')) {
            return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="avc1.42E01E"\nhttps://video.example.test/signed-in.m3u8');
        }
        if (url === 'https://video.example.test/signed-in.m3u8') return new Response(live);
        return new Response(null, {status: 404});
    }, async (url, options) => {
        const headers = Object.fromEntries(new Headers(options.headers).entries());
        fallbackAuthCalls.push(headers);
        if (!headers['authorization']) {
            return Response.json({data: {streamPlaybackAccessToken: null}});
        }
        return Response.json({data: {streamPlaybackAccessToken: {signature: 'sig', value: 'signed-in-ok'}}});
    }, 'v-test', {authHeader: 'OAuth secret-user-token', deviceId: 'logged-in-device-id'});
    await signedInFallback.fetch(master);
    assert.equal(await (await signedInFallback.fetch(variant)).text(), live);
    assert.equal(fallbackAuthCalls.length, 2, 'should try signed-out once then fall back to signed-in');
    assert.equal(fallbackAuthCalls[0]['authorization'], undefined);
    assert.equal(fallbackAuthCalls[1]['authorization'], 'OAuth secret-user-token');
    assert.equal(fallbackAuthCalls[1]['x-device-id'], 'logged-in-device-id');
    assert.equal(signedInFallback.status().backupTokenMode, 'signed-in');
    assert.equal(signedInFallback.page.getBackupTokensSignedOut(), true);
    assert.equal(signedInFallback.page.setBackupTokensSignedOut(false), false);
    assert.equal(signedInFallback.status().backupTokensSignedOut, false);

    const trailingLiveMidroll = [
        '#EXTM3U',
        '#EXT-X-MEDIA-SEQUENCE:40',
        '#EXT-X-DATERANGE:ID="stitched-ad",X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL"',
        '#EXTINF:2,ad',
        'https://video.example.test/ad-only.ts',
        '#EXTINF:2,live',
        'https://video.example.test/live-a.ts',
        '#EXTINF:2,live',
        'https://video.example.test/live-b.ts',
    ].join('\n');
    const earlyWorker = await createWorker(src, async url => {
        if (url === master) {
            return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="avc1.42E01E"\n' + variant);
        }
        if (url === variant) return new Response(trailingLiveMidroll);
        return new Response(null, {status: 503});
    });
    await earlyWorker.fetch(master);
    const earlyBody = await (await earlyWorker.fetch(variant)).text();
    assert.match(earlyBody, /#EXT-X-MEDIA-SEQUENCE:41/);
    assert.doesNotMatch(earlyBody, /ad-only\.ts/);
    assert.match(earlyBody, /live-a\.ts/);
    assert.match(earlyBody, /live-b\.ts/);
    assert.equal(earlyWorker.status().showingAd, false);
    assert.equal(earlyWorker.status().strippingSegments, false);
    assert.equal(earlyWorker.status().earlyAdReleases, 1);
}

module.exports = {runHlsChecks};
