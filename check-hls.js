const assert = require('node:assert/strict');
const vm = require('node:vm');

// Exercise the actual generated worker, including its injected helpers and message bridge.
async function createWorker(src, fetch, tokenResponse = () => new Response(null, {status: 503}), clientVersion) {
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
    };
    page.window = page.self = page;
    vm.runInNewContext(src, page);
    if (clientVersion) page.ClientVersion = clientVersion;
    new page.Worker('blob:https://www.twitch.tv/fixture');
    const worker = {
        URL, Request, Response, Headers, fetch, setTimeout, clearTimeout,
        addEventListener(type, fn) { if (type === 'message') receive = fn; },
        postMessage(data) { for (const listener of messages) listener({data}); },
    };
    worker.self = worker;
    vm.runInNewContext(await blob.text(), worker);
    return {fetch: worker.fetch, status: page.vaftStatus, reportError: () => onError?.()};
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
    assert.equal(backup.status().backupPlayerType, 'embed');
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
}

module.exports = {runHlsChecks};
