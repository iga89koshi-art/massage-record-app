// 確認用の「にせサーバー」。
//
// code.gs（Apps Script）をそのまま読み込み、スプレッドシート・ロック・Notion を
// メモリ上のにせ物に差し替えて動かす。本番のシートや Notion には一切つながらない。
// 患者名などは全て架空。
//
// 使い方（単体）:   const gas = require('./fake-gas').createFakeGas();
//                   gas.doPost({ action: 'saveTreatment', data: {...} })
// 使い方（サーバー）: node tests/fake-gas.js [ポート番号]
//                   → http://localhost:8791/ でアプリ本体、/exec がにせサーバー

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const http = require('http');

const ROOT = path.join(__dirname, '..');

// ---- にせスプレッドシート -------------------------------------------------

class FakeRange {
    constructor(sheet, row, col, numRows, numCols) {
        Object.assign(this, { sheet, row, col, numRows: numRows || 1, numCols: numCols || 1 });
    }
    getValues() {
        const out = [];
        for (let r = 0; r < this.numRows; r++) {
            const line = [];
            for (let c = 0; c < this.numCols; c++) {
                const src = this.sheet.rows[this.row - 1 + r] || [];
                const v = src[this.col - 1 + c];
                line.push(v === undefined ? '' : v);
            }
            out.push(line);
        }
        return out;
    }
    setValue(value) {
        while (this.sheet.rows.length < this.row) this.sheet.rows.push([]);
        const line = this.sheet.rows[this.row - 1];
        while (line.length < this.col) line.push('');
        line[this.col - 1] = value;
        return this;
    }
    setValues(values) {
        values.forEach((vals, r) => vals.forEach((v, c) =>
            new FakeRange(this.sheet, this.row + r, this.col + c).setValue(v)));
        return this;
    }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
    setBackground() { return this; }
    setFontColor() { return this; }
}

class FakeSheet {
    constructor(name, rows) { this.name = name; this.rows = rows || []; }
    getLastRow() { return this.rows.length; }
    getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); }
    getMaxRows() { return Math.max(this.rows.length, 1000); }
    getRange(row, col, numRows, numCols) { return new FakeRange(this, row, col, numRows, numCols); }
    getDataRange() {
        return new FakeRange(this, 1, 1, Math.max(this.rows.length, 1), Math.max(this.getLastColumn(), 1));
    }
    appendRow(row) { this.rows.push(row.slice()); return this; }
    setFrozenRows() { return this; }
    autoResizeColumns() { return this; }
}

// ---- にせ Notion（患者DBと訪問予定DB） ------------------------------------

const PATIENT_DB = 'test-patient-db';
const VISIT_DB = 'test-visit-db';

function notionPatient(id, name, parts, consent) {
    return {
        id,
        properties: {
            '患者名': { type: 'title', title: [{ plain_text: name }] },
            'フリガナ': { rich_text: [{ plain_text: name }] },
            '基本施術部位': { multi_select: (parts || []).map(n => ({ name: n })) },
            '基本施術内容': { multi_select: [] },
            '同意書種類': { multi_select: (consent || []).map(n => ({ name: n })) }
        }
    };
}

function notionVisit(staff, day, time, patientId, title) {
    return {
        id: 'visit-' + title,
        properties: {
            '非継続': { checkbox: false },
            '施術担当者': { select: { name: staff } },
            '曜日': { select: { name: day } },
            '開始時刻': { rich_text: [{ plain_text: time }] },
            '患者': { relation: patientId ? [{ id: patientId }] : [] },
            '訪問': { title: [{ plain_text: `${day} ${time} ${title}` }] },
            '所要時間(分)': { number: 30 },
            '備考': { rich_text: [] }
        }
    };
}

// ---- 本体 -----------------------------------------------------------------

function createFakeGas(options) {
    const opts = options || {};
    const codePath = opts.codePath || path.join(ROOT, 'code.gs');

    const sheets = {
        '施術記録': new FakeSheet('施術記録', [
            ['日付', '患者ID', '患者名', '担当者', 'メモ', 'タイムスタンプ', 'Notion送信済み', '区分', '休みの理由']
        ]),
        '担当者マスタ': new FakeSheet('担当者マスタ', [
            ['担当者', 'ステータス', '種別'],
            ['見本スタッフ', '稼働中', '施術']
        ])
    };

    // Notion の中身。テストから書き換えられる（新しい患者を足す、など）
    const notion = {
        patients: [
            notionPatient('p-1', '見本 太郎', ['腰部', '下肢'], ['はり・きゅう']),
            notionPatient('p-2', '見本 花子', ['肩部'], ['あんま・マッサージ']),
            notionPatient('p-3', '見本 次郎', ['頸部'], ['はり・きゅう'])
        ],
        visits: [
            notionVisit('見本スタッフ', '月', '09:00', 'p-1', '見本 太郎'),
            notionVisit('見本スタッフ', '月', '10:00', 'p-2', '見本 花子'),
            notionVisit('見本スタッフ', '月', '11:00', 'p-3', '見本 次郎')
        ]
    };

    const lock = { held: false, acquired: 0, released: 0, failNext: false };
    const props = Object.assign({ APP_TOKEN: 'test-token', NOTION_API_KEY: 'test-key' }, opts.props || {});

    const sandbox = {
        console,
        SpreadsheetApp: {
            getActiveSpreadsheet: () => ({
                getSheetByName: name => sheets[name] || null,
                insertSheet: name => (sheets[name] = new FakeSheet(name))
            }),
            flush: () => { }
        },
        LockService: {
            getScriptLock: () => ({
                waitLock() {
                    if (lock.failNext) {
                        lock.failNext = false;
                        throw new Error('Lock timeout: another process was holding the lock for too long.');
                    }
                    if (lock.held) throw new Error('テストの不備：ロックが二重に取られた');
                    lock.held = true;
                    lock.acquired++;
                },
                releaseLock() { lock.held = false; lock.released++; }
            })
        },
        PropertiesService: {
            getScriptProperties: () => ({ getProperty: key => props[key] || null })
        },
        ContentService: {
            MimeType: { JSON: 'json' },
            createTextOutput: text => ({ text, setMimeType() { return this; } })
        },
        Utilities: {
            formatDate: date => new Date(date.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10)
        },
        UrlFetchApp: {
            fetch: url => {
                const rows = url.indexOf(VISIT_DB) !== -1 ? notion.visits
                    : url.indexOf(PATIENT_DB) !== -1 ? notion.patients : [];
                return {
                    getResponseCode: () => 200,
                    getContentText: () => JSON.stringify({ results: rows, has_more: false })
                };
            }
        }
    };

    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(codePath, 'utf8'), sandbox, { filename: 'code.gs' });

    function doPost(params) {
        const body = Object.assign({ token: props.APP_TOKEN }, params);
        const out = vm.runInContext('doPost', sandbox)({ postData: { contents: JSON.stringify(body) } });
        return JSON.parse(out.text);
    }

    return { sheets, notion, lock, props, doPost, notionPatient, notionVisit, PATIENT_DB, VISIT_DB };
}

module.exports = { createFakeGas };

// ---- サーバーとして起動（画面からの確認用） --------------------------------

if (require.main === module) {
    const port = Number(process.argv[2]) || 8791;
    const gas = createFakeGas();

    // 通信の不調を作るための設定。/__control で切り替える
    const control = {
        delayMs: 200,          // 1回の処理にかかる時間（同時に何本来たかを数えるため）
        cutBeforeSave: 0,      // 次のN回の書き込みは、処理する前に通信を切る（圏内だが届かない）
        cutAfterSave: 0,       // 次のN回の書き込みは、保存した後で返事を返さず切る
        cutAction: '',         // 上の2つを特定の操作だけに絞る（例 saveOperation）。空なら全ての書き込み
        log: [],
        inFlightWrites: 0,
        maxInFlightWrites: 0
    };
    const WRITE_ACTIONS = ['saveTreatment', 'saveOperation'];

    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
        '.json': 'application/json', '.png': 'image/png' };

    http.createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost');

        if (url.pathname === '/__control') {
            url.searchParams.forEach((value, key) => {
                if (key === 'reset') {
                    Object.assign(control, { cutBeforeSave: 0, cutAfterSave: 0, cutAction: '',
                        log: [], inFlightWrites: 0, maxInFlightWrites: 0 });
                } else if (key === 'cutAction') {
                    control.cutAction = value;
                } else if (key === 'token') {
                    gas.props.APP_TOKEN = value;
                } else if (key === 'addPatient') {
                    // 新しい患者を Notion に足す（患者DBと月曜の訪問予定）
                    const id = 'p-new-' + gas.notion.patients.length;
                    gas.notion.patients.push(gas.notionPatient(id, value, ['背部'], ['はり・きゅう']));
                    gas.notion.visits.push(gas.notionVisit('見本スタッフ', '月', '13:00', id, value));
                } else if (key in control) {
                    control[key] = Number(value);
                }
            });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(control));
            return;
        }

        if (url.pathname === '/__sheets') {
            const dump = {};
            Object.keys(gas.sheets).forEach(name => { dump[name] = gas.sheets[name].rows; });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ sheets: dump, control, lock: gas.lock }));
            return;
        }

        if (url.pathname === '/exec' && req.method === 'POST') {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                let params = {};
                try { params = JSON.parse(body); } catch (e) { /* そのまま doPost に任せる */ }
                const isWrite = WRITE_ACTIONS.indexOf(params.action) !== -1;
                const targeted = isWrite && (!control.cutAction || control.cutAction === params.action);

                if (targeted && control.cutBeforeSave > 0) {
                    control.cutBeforeSave--;
                    control.log.push(params.action + ': 処理前に切断');
                    req.socket.destroy();
                    return;
                }

                if (isWrite) {
                    control.inFlightWrites++;
                    control.maxInFlightWrites = Math.max(control.maxInFlightWrites, control.inFlightWrites);
                }

                setTimeout(() => {
                    let result;
                    try {
                        // 送られてきた合言葉をそのまま使う（合言葉違いも試せるように）
                        result = gas.doPost(params);
                    } catch (e) {
                        result = { success: false, error: String(e) };
                    }
                    if (isWrite) control.inFlightWrites--;

                    if (targeted && control.cutAfterSave > 0) {
                        control.cutAfterSave--;
                        control.log.push(params.action + ': 保存後に返事を返さず切断');
                        req.socket.destroy();
                        return;
                    }

                    control.log.push(params.action + ': ' + (result.error ? 'エラー ' + result.error
                        : result.duplicate ? '保存済み（二重は作らず）' : 'OK'));
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(result));
                }, control.delayMs);
            });
            return;
        }

        // それ以外はアプリ本体のファイルを返す（tests/ の外には出さない）
        let file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
        if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!fs.existsSync(file) || path.basename(file) === 'service-worker.js') {
            // 確認中に Service Worker が古いファイルを握らないよう、あえて配らない
            res.writeHead(404); res.end('not found'); return;
        }
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream',
            'Cache-Control': 'no-store' });
        fs.createReadStream(file).pipe(res);
    }).listen(port, '127.0.0.1', () => {
        console.log(`にせサーバー: http://localhost:${port}/  （/exec が保存先、/__sheets で中身を確認）`);
    });
}
