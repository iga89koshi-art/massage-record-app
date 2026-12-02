// アプリ側（js/api.js）の保存の確認。
// 実行:  node tests/test-client.js
// 通信の相手は tests/fake-gas.js のにせサーバー。本番にはつながらない。
//
// 引数に別の api.js を渡すと、そのファイルで同じ確認を回せる
// （直す前の版がどこで落ちるかを見るため）:  node tests/test-client.js 旧api.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createFakeGas } = require('./fake-gas');

const ROOT = path.join(__dirname, '..');
const API_FILE = process.argv[2] || path.join(ROOT, 'js', 'api.js');

/**
 * アプリの通信部分だけを、にせの端末（保存領域・電波・通信）の上で動かす
 */
function createDevice() {
    const gas = createFakeGas();

    const net = {
        online: true,          // 端末が「圏内」と思っているか
        failBefore: 0,         // 次のN回は、サーバーに届く前に通信が切れる
        failAfter: 0,          // 次のN回は、サーバーが保存した後で返事が届かない
        hang: 0,               // 次のN回は、返事がいつまでも返らない
        storageBroken: false,  // 端末の保存領域に書けない
        calls: [],
        inFlight: 0,
        maxInFlight: 0
    };

    const store = {};
    const sandbox = {
        console: { log() { }, warn() { }, error() { } },
        navigator: { get onLine() { return net.online; } },
        localStorage: {
            getItem: key => (key in store ? store[key] : null),
            setItem: (key, value) => {
                if (net.storageBroken) throw new Error('QuotaExceededError');
                store[key] = String(value);
            },
            removeItem: key => { delete store[key]; },
            clear: () => { Object.keys(store).forEach(key => delete store[key]); }
        },
        document: { getElementById: () => null, addEventListener() { }, visibilityState: 'visible' },
        AbortController,
        // 待ち時間を縮める（やり直しの間隔は数ミリ秒、返事待ちの上限は50ミリ秒に）
        setTimeout: (fn, ms) => setTimeout(fn, ms >= 10000 ? 50 : Math.min(ms, 3)),
        clearTimeout,
        setInterval: () => 0,
        btoa: text => Buffer.from(text, 'binary').toString('base64'),
        atob: text => Buffer.from(text, 'base64').toString('binary'),
        escape, unescape, encodeURIComponent, decodeURIComponent,
        Promise, Date, Math, JSON, Error, String, Array, Object, Set, Map
    };
    sandbox.window = sandbox;

    sandbox.fetch = (url, init) => new Promise((resolve, reject) => {
        const params = JSON.parse(init.body);
        net.calls.push(params.action);

        if (init.signal) {
            init.signal.addEventListener('abort', () => {
                const error = new Error('aborted');
                error.name = 'AbortError';
                reject(error);
            });
        }

        if (net.hang > 0) { net.hang--; return; }
        if (net.failBefore > 0) { net.failBefore--; reject(new TypeError('Failed to fetch')); return; }

        net.inFlight++;
        net.maxInFlight = Math.max(net.maxInFlight, net.inFlight);

        setTimeout(() => {
            const result = gas.doPost(params);
            net.inFlight--;
            if (net.failAfter > 0) { net.failAfter--; reject(new TypeError('Load failed')); return; }
            resolve({ ok: true, status: 200, json: async () => result });
        }, 5);
    });

    vm.createContext(sandbox);
    ['js/utils.js', 'js/storage.js'].forEach(file =>
        vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file }));
    vm.runInContext(fs.readFileSync(API_FILE, 'utf8'), sandbox, { filename: 'api.js' });

    const call = code => vm.runInContext(code, sandbox);
    call(`saveGasApiUrl('http://fake/exec'); saveAppToken('test-token');`);

    return {
        gas, net, sandbox, call,
        treatmentRows: () => gas.sheets['施術記録'].rows.length - 1,
        operationRows: () => (gas.sheets['施術録'] ? gas.sheets['施術録'].rows.length - 1 : 0),
        pending: () => call('getOfflineQueueCount()')
    };
}

const treatment = (name, timestamp) => ({
    date: '2026-12-01', patientId: '', patientName: name, staff: '見本スタッフ',
    memo: 'メモ', timestamp: timestamp, notionSynced: '', status: '施術', absenceReason: ''
});
const operation = (name, timestamp) => ({
    date: '2026-12-01', patientId: '', patientName: name, staff: '見本スタッフ',
    parts: ['腰部'], treatments: [], note: '腰部に施術', timestamp: timestamp
});

const results = [];
async function check(name, fn) {
    try {
        await fn();
        results.push(true);
        console.log('  OK  ' + name);
    } catch (error) {
        results.push(false);
        console.log('  NG  ' + name + '\n        ' + String(error.message).split('\n')[0]);
    }
}

(async () => {
    console.log('アプリ側（' + path.relative(ROOT, API_FILE) + '）');

    await check('ふつうに保存できる（施術記録1行・施術録1行、未送信0）', async () => {
        const d = createDevice();
        const r = await d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1'));
        await d.sandbox.saveOperationRecord(operation('見本 太郎', 'T1'));
        assert.strictEqual(r.success, true);
        assert.strictEqual(d.treatmentRows(), 1);
        assert.strictEqual(d.operationRows(), 1);
        assert.strictEqual(d.pending(), 0);
    });

    await check('5件を一度に頼んでも、サーバーへは1本ずつ順番に送る', async () => {
        const d = createDevice();
        const names = ['見本 一', '見本 二', '見本 三', '見本 四', '見本 五'];
        await Promise.all(names.map((name, i) => d.sandbox.saveTreatmentRecord(treatment(name, 'T' + i))
            .then(() => d.sandbox.saveOperationRecord(operation(name, 'T' + i)))));
        assert.strictEqual(d.treatmentRows(), 5);
        assert.strictEqual(d.operationRows(), 5);
        assert.strictEqual(d.net.maxInFlight, 1, `同時に ${d.net.maxInFlight} 本送っていた`);
    });

    await check('電波が悪くて届かない → 端末に預かり、後で自動で送って1行だけ残る', async () => {
        const d = createDevice();
        d.net.failBefore = 99;
        const r = await d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1'));
        assert.strictEqual(r.offline, true, '失敗のまま終わっている');
        assert.strictEqual(d.treatmentRows(), 0);
        assert.strictEqual(d.pending(), 1);

        d.net.failBefore = 0;
        const sync = await d.sandbox.syncOfflineQueue();
        assert.strictEqual(sync.synced, 1);
        assert.strictEqual(d.treatmentRows(), 1);
        assert.strictEqual(d.pending(), 0);
    });

    await check('保存はできたが返事だけ届かない → 送り直しても行は1つ', async () => {
        const d = createDevice();
        d.net.failAfter = 1;
        const r = await d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1'));
        assert.strictEqual(r.success, true);
        assert.strictEqual(d.treatmentRows(), 1, `行が ${d.treatmentRows()} つできた`);
        assert.strictEqual(d.pending(), 0);
    });

    await check('返事がいつまでも返らない → 待ち続けず端末に預かる', async () => {
        const d = createDevice();
        d.net.hang = 1;
        const r = await Promise.race([
            d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1')),
            new Promise(resolve => setTimeout(() => resolve('まだ待っている'), 1500))
        ]);
        assert.notStrictEqual(r, 'まだ待っている', '時間で打ち切られず待ち続けている');
        assert.strictEqual(r.offline, true);
        assert.strictEqual(d.pending(), 1);
        assert.strictEqual(d.net.calls.length, 1, 'その場で送り直している');

        await d.sandbox.syncOfflineQueue();
        assert.strictEqual(d.treatmentRows(), 1);
        assert.strictEqual(d.pending(), 0);
    });

    await check('サーバーがはっきり断った（合言葉違い）→ 失敗として返し、預からない', async () => {
        const d = createDevice();
        d.call(`saveAppToken('wrong')`);
        let thrown = null;
        try { await d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1')); } catch (e) { thrown = e; }
        assert.ok(thrown, '成功扱いになっている');
        assert.strictEqual(thrown.message, 'unauthorized');
        assert.strictEqual(d.pending(), 0);
        assert.strictEqual(d.net.calls.length, 1, '同じ結果なのに送り直している');
    });

    await check('施術録だけ送れなかった → 端末に預かり、後で自動で送る（再入力させない）', async () => {
        const d = createDevice();
        await d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1'));
        d.net.failBefore = 99;
        const r = await d.sandbox.saveOperationRecord(operation('見本 太郎', 'T1'));
        assert.strictEqual(r.offline, true);
        assert.strictEqual(d.operationRows(), 0);
        assert.strictEqual(d.pending(), 1);

        d.net.failBefore = 0;
        await d.sandbox.syncOfflineQueue();
        assert.strictEqual(d.operationRows(), 1);
        assert.strictEqual(d.treatmentRows(), 1);
        assert.strictEqual(d.pending(), 0);
    });

    await check('圏外 → 端末に預かり、圏内に戻ったら送る', async () => {
        const d = createDevice();
        d.net.online = false;
        const r = await d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1'));
        await d.sandbox.saveOperationRecord(operation('見本 太郎', 'T1'));
        assert.strictEqual(r.offline, true);
        assert.strictEqual(d.pending(), 2);
        assert.strictEqual(d.net.calls.length, 0);

        d.net.online = true;
        await d.sandbox.syncOfflineQueue();
        assert.strictEqual(d.treatmentRows(), 1);
        assert.strictEqual(d.operationRows(), 1);
        assert.strictEqual(d.pending(), 0);
    });

    await check('送り直しの途中でまた失敗しても、預かった記録は消えない', async () => {
        const d = createDevice();
        d.net.online = false;
        await d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1'));
        await d.sandbox.saveTreatmentRecord(treatment('見本 花子', 'T2'));
        d.net.online = true;
        d.net.failBefore = 2; // 1件目の送り直し（2回試す）が失敗する
        const sync = await d.sandbox.syncOfflineQueue();
        assert.strictEqual(sync.failed, 1);
        assert.strictEqual(d.pending(), 1);
        assert.strictEqual(d.treatmentRows(), 1);

        await d.sandbox.syncOfflineQueue();
        assert.strictEqual(d.pending(), 0);
        assert.strictEqual(d.treatmentRows(), 2);
    });

    await check('端末に預けられなかったら「保存できた」ことにしない', async () => {
        const d = createDevice();
        d.net.online = false;
        d.net.storageBroken = true;
        let thrown = null;
        let result = null;
        try { result = await d.sandbox.saveTreatmentRecord(treatment('見本 太郎', 'T1')); } catch (e) { thrown = e; }
        assert.ok(thrown, '記録がどこにも無いのに成功と返した: ' + JSON.stringify(result));
    });

    const ng = results.filter(ok => !ok).length;
    console.log(ng === 0 ? `アプリ側 ${results.length}件 すべてOK` : `アプリ側 ${results.length}件中 ${ng}件 NG`);
    process.exit(ng === 0 ? 0 : 1);
})();
