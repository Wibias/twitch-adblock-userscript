const assert = require('node:assert/strict');
const vm = require('node:vm');

async function runQualityChecks(src) {
    const start = src.indexOf('function pickPreferredPlayerQuality(');
    const end = src.indexOf('function doTwitchPlayerTask(', start);
    const ui = src.lastIndexOf('(() => {');
    assert(start >= 0 && end > start && ui > end);
    const qualities = [{name: '1080p60', height: 1080}, {name: '1440p60', height: 1440}];
    for (const current of qualities) {
        const calls = [], timers = [], prefs = new Map([['video-quality', 'manual']]);
        let mode = 'on';
        const window = {
            setAdBackupMode() {},
            getAutoQuality: () => mode,
            vaftGetPlayerVideoElement: () => ({readyState: 4, videoHeight: current.height}),
            addEventListener() {},
        };
        window.top = window.self = window;
        const context = vm.createContext({
            window,
            document: {addEventListener() {}, querySelector: () => null},
            location: {href: 'https://www.twitch.tv/fixture'},
            localStorage: {getItem: key => prefs.get(key), setItem: (key, value) => prefs.set(key, value)},
            setInterval: callback => timers.push(callback),
            getPlayerAndState: () => ({player: {
                getQualities: () => qualities, getQuality: () => ({...current}),
                setQuality: quality => calls.push(quality.name),
            }}),
        });
        vm.runInContext(src.slice(start, end), context);
        vm.runInContext(src.slice(ui), context);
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
