// サーバー側（code.gs）の保存の確認。
// 実行:  node tests/test-server.js
// 本番のシートにはつながらない（tests/fake-gas.js のにせ物を使う）。

const assert = require('assert');
const { createFakeGas } = require('./fake-gas');

let passed = 0;
function check(name, fn) {
    fn();
    passed++;
    console.log('  OK  ' + name);
}

const treatment = (name, memo, timestamp, extra) => Object.assign({
    date: '2026-12-01', patientId: '', patientName: name, staff: '見本スタッフ',
    memo: memo, timestamp: timestamp, notionSynced: '', status: '施術', absenceReason: ''
}, extra || {});

const operation = (name, parts, timestamp) => ({
    date: '2026-12-01', patientId: '', patientName: name, staff: '見本スタッフ',
    parts: parts, treatments: ['刺鍼'], note: '', timestamp: timestamp
});

console.log('サーバー側（code.gs）');

check('施術記録が1行ずつ足される', () => {
    const gas = createFakeGas();
    assert.strictEqual(gas.doPost({ action: 'saveTreatment', data: treatment('見本 太郎', 'メモ1', 'T1') }).success, true);
    assert.strictEqual(gas.doPost({ action: 'saveTreatment', data: treatment('見本 花子', 'メモ2', 'T2') }).success, true);
    assert.strictEqual(gas.sheets['施術記録'].rows.length, 3); // 見出し＋2行
    assert.strictEqual(gas.sheets['施術記録'].rows[2][2], '見本 花子');
});

check('同じ記録の送り直しでは2行目を作らない（保存済みと返す）', () => {
    const gas = createFakeGas();
    const record = treatment('見本 太郎', 'メモ', '2026-12-01T01:00:00.000Z');
    gas.doPost({ action: 'saveTreatment', data: record });
    const again = gas.doPost({ action: 'saveTreatment', data: record });
    assert.strictEqual(again.success, true);
    assert.strictEqual(again.duplicate, true);
    assert.strictEqual(gas.sheets['施術記録'].rows.length, 2);
});

check('時刻と患者が同じでも中身が違えば別の記録として残す（消す側に倒さない）', () => {
    const gas = createFakeGas();
    gas.doPost({ action: 'saveTreatment', data: treatment('見本 太郎', '午前', 'T1') });
    gas.doPost({ action: 'saveTreatment', data: treatment('見本 太郎', '午後', 'T1') });
    assert.strictEqual(gas.sheets['施術記録'].rows.length, 3);
});

check('お休み・振替は区分と理由が入る', () => {
    const gas = createFakeGas();
    gas.doPost({ action: 'saveTreatment', data: treatment('見本 太郎', '', 'T1',
        { status: 'お休み・振替', absenceReason: '発熱のため' }) });
    const row = gas.sheets['施術記録'].rows[1];
    assert.strictEqual(row[7], 'お休み・振替');
    assert.strictEqual(row[8], '発熱のため');
});

check('施術録が足され、送り直しでは2行目を作らない', () => {
    const gas = createFakeGas();
    const record = operation('見本 太郎', ['腰部', '下肢'], 'T1');
    assert.strictEqual(gas.doPost({ action: 'saveOperation', data: record }).success, true);
    const again = gas.doPost({ action: 'saveOperation', data: record });
    assert.strictEqual(again.duplicate, true);
    assert.strictEqual(gas.sheets['施術録'].rows.length, 2); // 見出し＋1行
    assert.strictEqual(gas.sheets['施術録'].rows[1][0], '2026-12-01');
    assert.strictEqual(gas.sheets['施術録'].rows[1][4], '腰部,下肢');
});

check('書き込みのたびに順番待ち（ロック）を取り、必ず離す', () => {
    const gas = createFakeGas();
    gas.doPost({ action: 'saveTreatment', data: treatment('見本 太郎', '', 'T1') });
    gas.doPost({ action: 'saveOperation', data: operation('見本 太郎', ['腰部'], 'T1') });
    assert.strictEqual(gas.lock.acquired, 2);
    assert.strictEqual(gas.lock.released, 2);
    assert.strictEqual(gas.lock.held, false);
});

check('途中でエラーになってもロックを離す（次の保存が止まらない）', () => {
    const gas = createFakeGas();
    const bad = gas.doPost({ action: 'saveOperation', data: operation('見本 太郎', [], 'T1') });
    assert.strictEqual(bad.success, false); // 部位なしはエラー
    assert.strictEqual(gas.lock.held, false);
    assert.strictEqual(gas.doPost({ action: 'saveOperation', data: operation('見本 太郎', ['腰部'], 'T2') }).success, true);
});

check('順番が30秒来なければ「保存していない」と返す（黙って捨てない）', () => {
    const gas = createFakeGas();
    gas.lock.failNext = true;
    const result = gas.doPost({ action: 'saveTreatment', data: treatment('見本 太郎', '', 'T1') });
    assert.strictEqual(result.success, false);
    assert.ok(result.error);
    assert.strictEqual(gas.sheets['施術記録'].rows.length, 1);
});

check('合言葉が違えば保存しない', () => {
    const gas = createFakeGas();
    const result = gas.doPost({ action: 'saveTreatment', token: 'wrong', data: treatment('見本 太郎', '', 'T1') });
    assert.strictEqual(result.error, 'unauthorized');
    assert.strictEqual(gas.sheets['施術記録'].rows.length, 1);
});

console.log(`サーバー側 ${passed}件 すべてOK`);
