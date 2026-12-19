const assert = require('node:assert/strict');
const vm = require('node:vm');

async function runQualityChecks(src) {
    const start = src.indexOf('function pickPreferredPlayerQuality(');
    const end = src.indexOf('function doTwitchPlayerTask(', start);
    const ui = src.indexOf('function startAutoQuality(');
    assert(start >= 0 && end > start && ui > end);
    const qualities = [{name: '1080p60', height: 1080}, {name: '1440p60', height: 1440}, {name: '2160p60', height: 2160}];
    for (const current of [...qualities, {name: 'Source', videoHeight: 2160}]) {
        const calls = [], timers = [], prefs = new Map([['video-quality', 'manual']]);
        let mode = 'on';
        const video = {readyState: 4, videoHeight: current.videoHeight ?? current.height};
        const window = {
            getAutoQuality: () => mode,
        };
        const context = vm.createContext({
            window,
            isDocumentActuallyHidden: () => false,
            vaftRuntimeStatus: {showingAd: false},
            getPlayerVideoElement: () => video,
            location: {href: 'https://www.twitch.tv/fixture'},
            localStorage: {getItem: key => prefs.get(key), setItem: (key, value) => prefs.set(key, value)},
            setInterval: callback => timers.push(callback),
            getPlayerAndState: () => ({player: {
                getQualities: () => qualities, getQuality: () => ({...current}),
                setQuality: quality => calls.push(quality.name),
            }}),
        });
        vm.runInContext(src.slice(start, end), context);
        vm.runInContext(src.slice(ui, src.lastIndexOf('})();')) + ';startAutoQuality()', context);
        assert.equal(prefs.get('video-quality'), 'manual');
        mode = 'off';
        await timers.at(-1)();
        assert.deepEqual(calls, []);
        mode = 'on';
        await timers.at(-1)();
        await timers.at(-1)();
        assert.deepEqual(calls, current === qualities[0] ? ['1440p60'] : []);
    }
}

module.exports = {runQualityChecks};
