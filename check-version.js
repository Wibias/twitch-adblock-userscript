const {execFileSync} = require('node:child_process');

const path = 'twitch-adblock.user.js';
function git(...args) {
    return execFileSync('git', args, {encoding: 'utf8'});
}
function readVersion(source) {
    const matches = [...source.matchAll(/^\/\/ @version\s+([^\s]+)[ \t]*\r?$/gm)];
    if (matches.length !== 1 || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(matches[0][1])) {
        throw new Error('Expected exactly one @version in major.minor.patch format');
    }
    return matches[0][1];
}
function increases(previous, next) {
    const a = previous.split('.').map(BigInt), b = next.split('.').map(BigInt);
    const i = a.findIndex((part, idx) => part !== b[idx]);
    return i !== -1 && b[i] > a[i];
}
if (require.main === module) {
    const {BASE_SHA: base, HEAD_SHA: head} = process.env;
    if (![base, head].every(value => /^[a-f0-9]{40}$/.test(value ?? ''))) throw new Error('Expected exact base and head commit SHAs');
    const changed = git('diff', '--name-only', base + '...' + head, '--', path).trim();
    if (changed) {
        const previous = readVersion(git('show', base + ':' + path));
        const next = readVersion(git('show', head + ':' + path));
        if (!increases(previous, next)) throw new Error('Userscript version must increase: ' + previous + ' → ' + next);
        console.log('Userscript version:', previous, '→', next);
    }
}
module.exports = {readVersion, increases};
