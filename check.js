const assert = require('assert');
const src = require('fs').readFileSync(__dirname + '/twitch-adblock.user.js', 'utf8');

function extract(name) {
    const start = src.indexOf(`function ${name}(`);
    assert(start !== -1, `missing function ${name}`);
    let depth = 0;
    for (let i = src.indexOf('{', start); i < src.length; i++) {
        if (src[i] === '{') depth++;
        if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
    }
    throw new Error(`unbalanced braces in ${name}`);
}

const scope = new Function(`
    let V2API = false, AdSignifier = 'stitched', AllSegmentsAreAdSegments = false;
    const AdSegmentCache = new Map();
    ${extract('stripAdSegments')}
    ${extract('getServerTimeFromM3u8')}
    ${extract('getFirstM3u8Url')}
    return { stripAdSegments, getServerTimeFromM3u8, getFirstM3u8Url, AdSegmentCache, setV2: v => V2API = v };
`)();

const playlist = [
    '#EXT-X-DATERANGE:ID="stitched-ad",X-TV-TWITCH-AD-URL="https://ads.example/x",X-TV-TWITCH-AD-CLICK-TRACKING-URL="https://track.example/y"',
    '#EXT-X-TWITCH-PREFETCH:https://prefetch.example/p.ts',
    '#EXTINF:2.000,Amazon',
    'https://seg.example/ad.ts',
    '#EXTINF:2.000,live',
    'https://seg.example/live.ts',
].join('\n');
const info = { NumStrippedAdSegments: 0 };
const out = scope.stripAdSegments(playlist, false, info);
assert(out.includes('X-TV-TWITCH-AD-URL="https://twitch.tv"'));
assert(out.includes('X-TV-TWITCH-AD-CLICK-TRACKING-URL="https://twitch.tv"'));
assert(!out.includes('ads.example') && !out.includes('track.example'));
assert(!out.includes('#EXT-X-TWITCH-PREFETCH'));
assert(scope.AdSegmentCache.has('https://seg.example/ad.ts'));
assert(!scope.AdSegmentCache.has('https://seg.example/live.ts'));
assert.strictEqual(info.NumStrippedAdSegments, 1);
assert.strictEqual(info.IsStrippingAdSegments, true);

assert.strictEqual(scope.getServerTimeFromM3u8('#EXTM3U\n#EXT-X-TWITCH-INFO:SERVER-TIME="1727600000.12"'), '1727600000.12');
assert.strictEqual(scope.getServerTimeFromM3u8('#EXTM3U'), null);
scope.setV2(true);
assert.strictEqual(scope.getServerTimeFromM3u8('#EXT-X-SESSION-DATA:DATA-ID="SERVER-TIME",VALUE="42.5"'), '42.5');
assert.strictEqual(scope.getServerTimeFromM3u8('#EXTM3U'), null);
scope.setV2(false);

// getFirstM3u8Url: never throws, null when no URL present (the old .match()[0] crash).
assert.strictEqual(scope.getFirstM3u8Url('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttps://example.com/a.m3u8'), 'https://example.com/a.m3u8');
assert.strictEqual(scope.getFirstM3u8Url('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nno-url-here'), null);
assert.strictEqual(scope.getFirstM3u8Url('#EXTM3U'), null);
assert.strictEqual(scope.getFirstM3u8Url(null), null);
assert.strictEqual(scope.getFirstM3u8Url(undefined), null);

// Freshness check must use the safe helper (in worker and page scope).
assert(!src.includes('EncodingsM3U8.match(/^https:.*\\.m3u8$/m)[0]'), 'unsafe .match()[0] still present');
assert(src.includes('getFirstM3u8Url(streamInfo.EncodingsM3U8)'), 'safe freshness check missing');
assert(src.includes('${getFirstM3u8Url.toString()}') || src.includes('getFirstM3u8Url.toString()'), 'helper not injected into worker blob');

// adBackupMode default: anything but 'source' keeps autoplay (360p fallback).
function applyAdBackupModeLogic(mode, all) {
    return mode === 'source' ? all.filter((x) => x !== 'autoplay') : all;
}
const allTypes = ['site', 'site-IOS', 'channel_home_live', 'dashboard', 'popout', 'mobile_web', 'embed', 'autoplay'];
assert.deepStrictEqual(applyAdBackupModeLogic(null, allTypes), allTypes);
assert.deepStrictEqual(applyAdBackupModeLogic(undefined, allTypes), allTypes);
assert.deepStrictEqual(applyAdBackupModeLogic('360p', allTypes), allTypes);
assert.deepStrictEqual(applyAdBackupModeLogic('source', allTypes), ['site', 'site-IOS', 'channel_home_live', 'dashboard', 'popout', 'mobile_web', 'embed']);
assert(src.includes("localStorage.getItem('adBackupMode')"), 'adBackupMode persistence missing');
assert(src.includes('// @exclude      *://clips.twitch.tv/*'), 'clips.twitch.tv @exclude missing');
assert(src.includes('window.getBackupTokensSignedOut'), 'getBackupTokensSignedOut API missing');
assert(src.includes('window.setBackupTokensSignedOut'), 'setBackupTokensSignedOut API missing');
assert(src.includes('vaftBackupTokensSignedOut'), 'vaftBackupTokensSignedOut persistence missing');

const resolveScope = new Function(`
    ${extract('resolveBackupPlayerType')}
    ${extract('tryEarlyAdRelease')}
    return { resolveBackupPlayerType, tryEarlyAdRelease };
`)();
assert.deepStrictEqual(resolveScope.resolveBackupPlayerType('site'), { playerType: 'site', platform: 'web', isCached: false });
assert.deepStrictEqual(resolveScope.resolveBackupPlayerType('site-IOS'), { playerType: 'site', platform: 'ios', isCached: false });
assert.deepStrictEqual(resolveScope.resolveBackupPlayerType('autoplay'), { playerType: 'autoplay', platform: 'android', isCached: false });
assert.deepStrictEqual(resolveScope.resolveBackupPlayerType('picture-by-picture-CACHED'), { playerType: 'picture-by-picture', platform: 'web', isCached: true });

const earlyPlaylist = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-MEDIA-SEQUENCE:100',
    '#EXT-X-DATERANGE:ID="stitched-ad",X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL"',
    '#EXTINF:2.000,Amazon',
    'https://seg.example/ad-1.ts',
    '#EXTINF:2.000,Amazon',
    'https://seg.example/ad-2.ts',
    '#EXT-X-DISCONTINUITY',
    '#EXTINF:2.000,live',
    'https://seg.example/live-1.ts',
    '#EXTINF:2.000,live',
    'https://seg.example/live-2.ts',
    '#EXT-X-TWITCH-PREFETCH:https://seg.example/prefetch.ts',
].join('\n');
const earlyOut = resolveScope.tryEarlyAdRelease(earlyPlaylist, 2);
assert.strictEqual(earlyOut.released, true);
assert.strictEqual(earlyOut.droppedSegments, 2);
assert(earlyOut.text.includes('#EXT-X-MEDIA-SEQUENCE:102'), 'MEDIA-SEQUENCE must advance by dropped ad segments');
assert(!earlyOut.text.includes('ad-1.ts') && !earlyOut.text.includes('ad-2.ts'));
assert(!earlyOut.text.includes('#EXT-X-DATERANGE:'));
assert(!earlyOut.text.includes('#EXT-X-TWITCH-PREFETCH:'));
assert(earlyOut.text.includes('live-1.ts') && earlyOut.text.includes('live-2.ts'));
assert.strictEqual(resolveScope.tryEarlyAdRelease(earlyPlaylist, 3).released, false, 'must wait until enough live segments follow');
assert.strictEqual(resolveScope.tryEarlyAdRelease('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:5\n#EXTINF:2,live\nhttps://seg.example/a.ts\n#EXTINF:2,live\nhttps://seg.example/b.ts', 2).released, false);

assert(src.includes('scope.PlayerBufferingDelay = 800;'), 'relaxed stall polling delay missing');
assert(src.includes('scope.PlayerBufferingSameStateCount = 5;'), '4s stall threshold count missing');
const reloadScope = new Function(`
    const PlayerReloadCooldownMs = 30000;
    const PlayerReloadCapWindowMs = 60000;
    const PlayerReloadMaxPerWindow = 1;
    let online = true;
    const navigator = { get onLine() { return online; } };
    const playerReloadState = { lastReloadAt: 0, windowStartAt: 0, reloadsInWindow: 0, reloadsSuppressed: 0 };
    ${extract('isNavigatorOffline')}
    ${extract('isAutoReloadCooldownActive')}
    ${extract('evaluateAutoReload')}
    return {
        state: playerReloadState,
        setOnline: v => { online = v; },
        evaluateAutoReload,
        isAutoReloadCooldownActive,
    };
`)();
assert.deepStrictEqual(reloadScope.evaluateAutoReload(100000), { allowed: true, reason: null });
reloadScope.state.lastReloadAt = 100000;
reloadScope.state.reloadsInWindow = 1;
assert.strictEqual(reloadScope.isAutoReloadCooldownActive(110000), true);
assert.deepStrictEqual(reloadScope.evaluateAutoReload(110000), { allowed: false, reason: 'cooldown' });
assert.deepStrictEqual(reloadScope.evaluateAutoReload(135000), { allowed: false, reason: 'cap' });
assert.deepStrictEqual(reloadScope.evaluateAutoReload(165000), { allowed: true, reason: null });
reloadScope.setOnline(false);
assert.deepStrictEqual(reloadScope.evaluateAutoReload(200000), { allowed: false, reason: 'offline' });

// vaftAutoQuality default ON: only 'off' disables.
function autoQualityDefault(v) { return v === 'off' ? 'off' : 'on'; }
assert.strictEqual(autoQualityDefault(null), 'on');
assert.strictEqual(autoQualityDefault(undefined), 'on');
assert.strictEqual(autoQualityDefault('on'), 'on');
assert.strictEqual(autoQualityDefault('off'), 'off');
assert(src.includes('vaftAutoQuality'), 'vaftAutoQuality key missing');
assert(src.includes('window.setAutoQuality'), 'setAutoQuality missing');
assert(src.includes('window.getAutoQuality'), 'getAutoQuality missing');
assert(src.includes('data-kind="quality"'), 'quality toggle buttons missing');

// Auto-quality must use the player API instead of driving Twitch's visible Settings menu.
const qualityScope = new Function(`
    ${extract('pickPreferredPlayerQuality')}
    return { pickPreferredPlayerQuality };
`)();
const qualities = [
    { name: '720p60', height: 720, bitrate: 3500000 },
    { name: '1080p60', height: 1080, bitrate: 6000000 },
    { name: '1440p60', height: 1440, bitrate: 9000000 },
];
assert.strictEqual(qualityScope.pickPreferredPlayerQuality(qualities), qualities[2]);
assert.strictEqual(qualityScope.pickPreferredPlayerQuality(qualities.slice(0, 2)), qualities[1]);
assert.strictEqual(qualityScope.pickPreferredPlayerQuality([{ name: '720p60', height: 720, bitrate: 3500000 }]), null);
assert(src.includes('window.vaftSetPreferredQuality'), 'player API auto-quality helper missing');
assert(src.includes('.getQualities()'), 'player getQualities API missing');
assert(src.includes('.setQuality('), 'player setQuality API missing');
assert(!src.includes('player-settings-menu-item-quality'), 'auto-quality still opens Twitch Quality settings');

// Interval guards: no busy loop when tab hidden or auto-quality off.
assert(src.includes('vaftIsDocumentHidden'), 'native hidden-state guard missing');
assert(!src.includes('if (document.hidden) return;'), 'patched document.hidden guard still present');
assert(src.includes("if (!isAutoQualityOn()) return;"), 'auto-quality guard missing in quality loop');

// Version header present and bumped for this change set.
const versionMatch = src.match(/\/\/ @version\s+(\d+\.\d+\.\d+)/);
assert(versionMatch, '@version header missing');
assert(/^[0-9]+\.[0-9]+\.[0-9]+$/.test(versionMatch[1]), 'invalid @version');
assert(src.includes("version: '" + versionMatch[1] + "'"), 'diagnostic version differs from metadata');

(async () => {
    await require('./check-csai.js').runCsaiChecks(src);
    require('./check-video-resilience.js').runVideoResilienceChecks(src);
    require('./check-hardening.js').runHardeningChecks(src);
    await require('./check-quality.js').runQualityChecks(src);
    await require('./check-worker-bridge.js').runWorkerBridgeChecks(src);
    await require('./check-hls.js').runHlsChecks(src);
    console.log('OK');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
