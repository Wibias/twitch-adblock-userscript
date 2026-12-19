import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const [entry, ...engines] = process.argv.slice(2);
if (!entry || !engines.length || engines.some(name => !['chromium', 'firefox'].includes(name))) {
    throw new Error('Usage: node check-browser.mjs PLAYWRIGHT_ENTRY chromium firefox');
}
const playwright = await import(pathToFileURL(entry).href);
const src = await readFile(new URL('./twitch-adblock.user.js', import.meta.url), 'utf8');
for (const name of engines) {
    const browser = await playwright[name].launch({headless: true});
    try {
        const context = await browser.newContext({locale: 'en-US'});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await context.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.pathname === '/ordinary') return route.fulfill({body: 'ok'});
            if (url.pathname === '/api/channel/hls/fixture.m3u8') {
                return route.fulfill({body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1280x720,CODECS="av01.0.08M.08"\nhttps://www.twitch.tv/source.m3u8?sig=test'});
            }
            if (url.pathname === '/source.m3u8') {
                return route.fulfill({
                    contentType: 'application/vnd.apple.mpegurl',
                    headers: {'X-Playlist': 'fixture'},
                    body: '#EXTM3U\n#EXT-X-DATERANGE:ID="stitched-ad",TYPE="MIDROLL"\n#EXT-X-TWITCH-PREFETCH:https://www.twitch.tv/next.ts\n#EXTINF:2,ad\nhttps://www.twitch.tv/ad.ts',
                });
            }
            if (url.hostname === 'gql.twitch.tv') return route.fulfill({status: 503, body: ''});
            if (route.request().isNavigationRequest()) {
                return route.fulfill({contentType: 'text/html', body: `<!doctype html>
                    <style>
                        html {font-size:10px}
                        #root {display:flex;justify-content:flex-end;align-items:center}
                        video {position:absolute;z-index:-1}
                        [data-a-target=share-button] {height:32px}
                    </style><div id="root"></div>`});
            }
            return route.abort();
        });
        await context.addInitScript({content:
            "localStorage.setItem('vaftNativeVisibility','on');localStorage.setItem('video-quality','manual');\n" + src});
        await page.goto('https://www.twitch.tv/fixture', {waitUntil:'domcontentloaded'});
        await page.evaluate(() => {
            window.fixtureQualities = ['1080p60', '1440p60'].map(name => ({name}));
            window.fixtureCalls = [];
            window.mountFixture = (readyState = 4) => {
                const root = document.querySelector('#root');
                root.innerHTML = '<video></video><button data-a-target="share-button">Share</button>';
                const video = root.querySelector('video');
                Object.defineProperty(video, 'readyState', {value: readyState, configurable: true});
                Object.defineProperty(video, 'videoHeight', {value: 1080});
                const player = {
                    core: {},
                    getHTMLVideoElement: () => video,
                    getQualities: () => window.fixtureQualities,
                    getQuality: () => window.fixtureQualities[0],
                    setQuality: quality => window.fixtureCalls.push(quality.name),
                    isPaused: () => true,
                };
                root.__reactContainerFixture = {
                    stateNode: {setPlayerActive(){}, props: {mediaPlayerInstance: player}},
                    child: {stateNode: {setSrc(){}, setInitialPlaybackSettings(){}, props: {content: {type: 'live'}}}},
                };
            };
            window.mountFixture();
        });
        await page.waitForFunction(() => window.fixtureCalls.length === 1);
        await page.locator('#vaft-ad-mode').waitFor();
        assert.equal(await page.evaluate(() => Object.hasOwn(document, 'hidden')), false);
        assert.equal(await page.evaluate(() => localStorage.getItem('video-quality')), 'manual');
        await page.evaluate(() => {
            history.pushState({}, '', '/another-channel');
            window.mountFixture();
        });
        await page.waitForFunction(() => window.fixtureCalls.length === 2);
        await page.locator('#vaft-ad-mode').waitFor();
        assert.deepEqual(await page.evaluate(() => window.fixtureCalls), ['1440p60', '1440p60']);
        await page.evaluate(() => window.mountFixture(0));
        assert.ok(await page.evaluate(() => window.vaftGetPlayerVideoElement() === document.querySelector('#root video')),
            'replacing a player at the same URL must detach the cached video');
        await page.evaluate(() => Object.defineProperty(document.querySelector('video'), 'readyState', {value: 4}));
        await page.waitForFunction(() => window.fixtureCalls.length === 3, undefined, {timeout: 6500});
        await page.locator('#vaft-ad-mode').waitFor();
        await page.locator('#vaft-ad-mode summary').click();
        const pressed = () => page.locator('#vaft-ad-mode button[aria-pressed=true]').evaluateAll(list => list.map(el => el.dataset.mode));
        await page.evaluate(() => { setAdBackupMode('source'); setAutoQuality('off'); });
        assert.deepEqual(await pressed(), ['source', 'off']);
        const field = page.locator('#vaft-ad-mode textarea');
        assert.match(await field.inputValue(), /Backup mode: Source/);
        assert.match(await field.inputValue(), /Auto quality: off/);
        await page.locator('#vaft-ad-mode button[data-mode="360p"]').focus();
        await page.keyboard.press('Space');
        assert.deepEqual(await pressed(), ['360p', 'off']);
        assert.equal(await page.evaluate(() => localStorage.getItem('adBackupMode')), '360p');
        assert.equal(await page.evaluate(() => localStorage.getItem('video-quality')), 'manual');
        const writes = await page.evaluate(async () => {
            let count = 0;
            const observer = new MutationObserver(list => count += list.length);
            observer.observe(document.querySelector('#vaft-ad-mode'), {attributes:true, subtree:true, attributeFilter:['aria-pressed']});
            await new Promise(resolve => setTimeout(resolve, 1200));
            observer.disconnect();
            return count;
        });
        assert.equal(writes, 0, 'idle controls must not mutate on every timer tick');
        const other = await context.newPage();
        await other.goto('https://www.twitch.tv/second');
        await other.evaluate(() => { setAdBackupMode('source'); setAutoQuality('on'); setCsaiBlocking(true); });
        await page.waitForFunction(() => getCsaiBlocking() && getAutoQuality() === 'on');
        assert.deepEqual(await pressed(), ['source', 'on']);
        assert.match(await field.inputValue(), /CSAI blocking: on/);
        await other.close();
        await page.bringToFront();
        const statuses = await page.evaluate(async () => {
            const xhr = new XMLHttpRequest();
            const send = url => new Promise(resolve => {
                xhr.open('GET', url);
                xhr.onloadend = () => resolve(xhr.status);
                xhr.send();
            });
            return [await send('https://edge.ads.twitch.tv/ads?bp=midroll'), await send('/ordinary')];
        });
        assert.deepEqual(statuses, [0, 200], 'a blocked XHR must be reusable');
        const workerReport = await page.evaluate(async () => {
            const workerMain = async () => {
                const master = await fetch(new URL('https://www.twitch.tv/api/channel/hls/fixture.m3u8'));
                const media = await fetch(new Request('https://www.twitch.tv/source.m3u8?sig=test'));
                const copy = media.clone();
                postMessage({
                    key: 'fixture-result', status: (await fetch('https://www.twitch.tv/ad.ts')).status,
                    playlist: [master.url, media.url, copy.url, copy.headers.get('X-Playlist'),
                        copy.headers.get('Content-Type'), (await copy.text()).includes('PREFETCH')],
                });
            };
            const blob = URL.createObjectURL(new Blob(['(' + workerMain + ')()'], {type: 'text/javascript'}));
            const worker = new Worker(blob);
            URL.revokeObjectURL(blob);
            worker.dispatchEvent(new ErrorEvent('error', {message: 'recoverable fixture error'}));
            try {
                return await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error('worker playback timeout')), 8000);
                    worker.onerror = e => reject(new Error(e.message));
                    worker.onmessage = ({data}) => {
                        if (data.key !== 'fixture-result') return;
                        clearTimeout(timer);
                        resolve([data.status, vaftStatus().workerCount, vaftStatus().strippingSegments, data.playlist]);
                    };
                });
            } finally {
                worker.terminate();
            }
        });
        const mediaUrl = 'https://www.twitch.tv/source.m3u8?sig=test';
        assert.deepEqual(workerReport, [403, 1, true, [
            'https://www.twitch.tv/api/channel/hls/fixture.m3u8', mediaUrl, mediaUrl,
            'fixture', 'application/vnd.apple.mpegurl', false,
        ]]);
        assert.deepEqual(await page.evaluate(() => [vaftStatus().workerCount, vaftStatus().lastUpdate]), [0, null]);
        await page.waitForFunction(() => document.querySelector('#vaft-ad-mode textarea').value.includes('CSAI requests / blocked: 1 / 1'));
        await page.locator('#vaft-ad-mode summary').click();
        await page.evaluate(() => {
            window.vaftStatus = () => ({
                version: '37.6.4', workerCount: 2, showingAd: true, lastUpdate: 1,
                backupMode: 'source', backupPlayerType: 'fixture-private-value',
                csai: {total: 'private-test-token', blocked: -1},
                authorization: 'private-test-token', channel: 'private-test-channel',
                url: 'https://example.test/private',
            });
        });
        await page.locator('#vaft-ad-mode details summary').click();
        await page.waitForFunction(() => document.querySelector('#vaft-ad-mode textarea')?.value.includes('Twitch workers: 2'));
        const report = await page.locator('#vaft-ad-mode textarea').inputValue();
        assert.match(report, /Player activity: ad break/);
        assert.doesNotMatch(report, /private|https?:|token/);
        for (const width of [320, 390, 768, 1280]) {
            await page.setViewportSize({width, height: 640});
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
            const clipped = await page.evaluate(() => {
                const controls = document.querySelectorAll('#vaft-ad-mode button, #vaft-ad-mode summary, #vaft-ad-mode textarea, [data-a-target=share-button]');
                return [...controls].filter(el => {
                    const r = el.getBoundingClientRect();
                    return r.left < 0 || r.right > innerWidth || r.height < 24;
                }).map(el => [el.tagName, el.textContent, el.getBoundingClientRect().toJSON()]);
            });
            assert.deepEqual(clipped, [], 'controls at ' + width + 'px');
        }
        const summary = page.locator('#vaft-ad-mode summary');
        const copy = page.locator('#vaft-ad-mode details button');
        await summary.click();
        const sticky = await page.addStyleTag({content: '#root{padding-top:350px} body:after{content:"";position:fixed;inset:auto 0 0;height:68px;background:black;z-index:100}'});
        await summary.click();
        await page.waitForFunction(() => document.querySelector('#vaft-ad-mode details').open);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
        assert.ok(await copy.evaluate(button => {
            const r = button.getBoundingClientRect();
            return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === button;
        }), 'copy must remain accessible above a sticky registration banner');
        const panel = page.locator('#vaft-ad-mode .vaft-diagnostics-body');
        await page.setViewportSize({width: 320, height: 640});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(await panel.evaluate(el => el.getBoundingClientRect().bottom <=
            document.querySelector('#vaft-ad-mode').getBoundingClientRect().top),
            'opening above a wrapped toolbar must leave both setting pairs accessible');
        await sticky.evaluate(el => el.remove());
        await page.locator('#root').evaluate(el => el.style.paddingTop = '125px');
        await page.setViewportSize({width: 640, height: 320});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(await panel.evaluate(el => {
            const rect = el.getBoundingClientRect();
            return rect.top >= 0 && rect.bottom <= innerHeight && el.clientHeight > 0;
        }), 'a short viewport must keep diagnostics inside the screen');
        await page.locator('#root').evaluate(el => el.style.removeProperty('padding-top'));
        await page.setViewportSize({width: 1280, height: 640});
        await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
            value: {writeText: async text => { window.fixtureCopy = text; }},
        }));
        await copy.click();
        assert.equal(await page.evaluate(() => window.fixtureCopy), report);
        assert.equal(await page.locator('#vaft-ad-mode [role=status]').textContent(), 'Copied.');
        await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
        await copy.click();
        assert.equal(await field.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), report);
        await page.keyboard.press('Escape');
        assert.ok(await summary.evaluate(el => document.activeElement === el && !el.parentElement.open));

        // A userscript manager can inject after DOMContentLoaded or run a second copy.
        const late = await browser.newPage({locale: 'de-DE'});
        late.on('pageerror', error => errors.push(error.message));
        await late.setContent('<button data-a-target="share-button">Teilen</button>');
        await late.evaluate(() => Object.defineProperty(window, 'localStorage', {
            get() { throw new DOMException('Storage unavailable', 'SecurityError'); },
        }));
        await late.addScriptTag({content: src});
        await late.addScriptTag({content: src});
        const toolbar = late.locator('#vaft-ad-mode');
        await toolbar.waitFor();
        assert.equal(await toolbar.evaluate(el => getComputedStyle(el).display), 'inline-flex');
        await toolbar.getByRole('button', {name:'Aus', exact:true}).click();
        assert.equal(await late.evaluate(() => vaftStatus().autoQuality), 'off');
        await toolbar.getByRole('button', {name:'Quelle', exact:true}).click();
        assert.equal(await late.evaluate(() => vaftStatus().backupMode), 'source');
        assert.equal(await late.locator('style').count(), 1);
        await late.close();
        assert.deepEqual(errors, []);
        console.log(name + ': quality, visibility, player replacement, controls, tab sync, XHR, HLS worker and redacted diagnostics passed');
    } finally {
        await browser.close();
    }
}
