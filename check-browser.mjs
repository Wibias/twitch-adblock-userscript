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
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
            if (route.request().isNavigationRequest()) {
                return route.fulfill({contentType: 'text/html', body: '<div id="root"></div>'});
            }
            return route.abort();
        });
        await page.addInitScript({content:
            "localStorage.setItem('vaftNativeVisibility','on');localStorage.setItem('video-quality','manual');\n" + src});
        await page.goto('https://www.twitch.tv/fixture', {waitUntil:'domcontentloaded'});
        await page.evaluate(() => {
            window.fixtureQualities = ['1080p60', '1440p60'].map(name => ({name}));
            window.fixtureCalls = [];
            window.mountFixture = () => {
                const root = document.querySelector('#root');
                root.innerHTML = '<video></video><button data-a-target="share-button">Share</button>';
                const video = root.querySelector('video');
                Object.defineProperty(video, 'readyState', {value: 4});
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
        await page.evaluate(() => {
            window.vaftStatus = () => ({
                version: '37.6.4', workerCount: 2, showingAd: true, lastUpdate: 1,
                backupMode: 'source', backupPlayerType: 'fixture-private-value',
                authorization: 'private-test-token', channel: 'private-test-channel',
                url: 'https://example.test/private',
            });
        });
        await page.locator('#vaft-ad-mode details summary').click();
        await page.waitForFunction(() => document.querySelector('#vaft-ad-mode textarea')?.value.includes('Twitch workers seen: 2'));
        const report = await page.locator('#vaft-ad-mode textarea').inputValue();
        assert.match(report, /Player activity: ad break/);
        assert.doesNotMatch(report, /private|https?:|token/);
        assert.deepEqual(errors, []);
        console.log(name + ': quality, native visibility, and channel/player replacement passed');
    } finally {
        await browser.close();
    }
}
