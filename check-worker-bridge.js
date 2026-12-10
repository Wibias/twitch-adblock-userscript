const assert = require('node:assert/strict');
const vm = require('node:vm');

async function runWorkerBridgeChecks(src) {
    const start = src.indexOf('async function handleWorkerFetchRequest(');
    const end = src.indexOf('function hookFetch(', start);
    assert(start >= 0 && end > start);
    const calls = [];
    const scope = vm.createContext({
        AbortSignal, Headers, WorkerFetchTimeoutMs: 2000,
        window: {realFetch: async (url, options) => {
            calls.push([url, options]);
            if (options.signal?.aborted) throw options.signal.reason;
            return new Response('fixture', {status: 200});
        }},
    });
    const handle = vm.runInContext(src.slice(start, end) + ';handleWorkerFetchRequest', scope);
    const payload = {
        id: 'fixture', url: 'https://gql.twitch.tv/gql',
        options: {method: 'POST', body: JSON.stringify({operationName: 'PlaybackAccessToken'})},
    };
    assert.equal((await handle(payload)).body, 'fixture');
    assert.equal(calls[0][1].redirect, 'error');
    assert.equal(calls[0][1].credentials, 'omit');
    const worker = new AbortController();
    worker.abort();
    assert.equal((await handle(payload, worker.signal)).error, 'Worker request failed');
    assert.equal(calls[1][1].signal.aborted, true);
}

module.exports = {runWorkerBridgeChecks};
