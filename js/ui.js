// UI制御・画面遷移

let currentScreen = 'home';
let passwordAttempts = 0;
let passwordLockUntil = null;

// 一括入力用のエントリーカウンター
let treatmentEntryCounter = 0;

// 施術録のチェック項目（並び順がそのまま記録文の語順になる）
const OPERATION_PARTS = ['頸部', '肩部', '背部', '腰部', '上肢', '下肢'];
// はりきゅう同意の患者に出す手技。施術録は監査対応の保険記録なので、
// 同意書の種類に無い文言を混ぜてはいけない（2026-08-19 オーナー）
const OPERATION_TREATMENTS = ['刺鍼', 'てい鍼', '電子温灸器'];
// あんま・マッサージ同意の患者にだけ出す
const MASSAGE_TREATMENT = 'マッサージ';
const CONSENT_MASSAGE = 'あんま・マッサージ';
const CONSENT_ACUPUNCTURE = 'はり・きゅう';

/**
 * その患者に出してよい施術内容の選択肢。
 * 同意書の種類が未登録なら、これまで通り鍼の手技だけを出す（勝手に増やさない）。
 */
function getTreatmentOptionsFor(patientName) {
    const patient = findPatientRecordByName(patientName);
    const types = (patient && patient.consentTypes) || [];

    const options = [];
    if (!types.length || types.indexOf(CONSENT_ACUPUNCTURE) !== -1) {
        options.push.apply(options, OPERATION_TREATMENTS);
    }
    if (types.indexOf(CONSENT_MASSAGE) !== -1) {
        options.push(MASSAGE_TREATMENT);
    }
    return options;
}

/**
 * 患者名から患者データそのものを引く。
 * 既に名前だけを返す findPatientByName があるので、名前を分けている。
 */
function findPatientRecordByName(name) {
    const key = normalizePatientName(name || '');
    if (!key) return null;
    return getPatients().find(p => normalizePatientName(p.name) === key) || null;
}

// スタッフ用端末では開かせない画面（ホームのボタンも出さない）
// 指示の一覧・作成はオーナーの画面。スタッフはホームのカードでチェックするだけ。
const OWNER_ONLY_SCREENS = ['label-print', 'instructions'];

/**
 * 画面遷移
 */
function showScreen(screenId) {
    // ボタンを隠すだけでなく、画面そのものにも入れないようにしておく
    if (isStaffDevice() && OWNER_ONLY_SCREENS.indexOf(screenId) !== -1) {
        screenId = 'home';
    }

    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.remove('active');
    });

    const screen = document.getElementById(screenId);
    if (screen) {
        screen.classList.add('active');
        currentScreen = screenId;
        initScreen(screenId);
    }
}

/**
 * 画面初期化
 */
function initScreen(screenId) {
    switch (screenId) {
        case 'home':
            initHomeScreen();
            break;
        case 'treatment':
            initTreatmentScreen();
            break;
        case 'patient-info':
            initPatientInfoScreen();
            break;
        case 'instructions':
            initInstructionsScreen();
            break;
        case 'schedule-view':
            initScheduleScreen();
            break;
        case 'label-print':
            initLabelScreen();
            break;
        case 'view':
            initViewScreen();
            break;
        case 'settings':
            initSettingsScreen();
            break;
    }
}

// =============================================
// 端末の役割による表示の出し分け
//
// 役割の判定は storage.js の isStaffDevice()（中身は getRole()）だけを見る。
// 画面ごとに条件を書き散らさず、出し入れはこの applyRoleToUi() にまとめる。
// 将来サーバー側で権限を見るようにしたときも、直すのはここと storage.js だけで済む。
//
// これは暗号的な権限分離ではなく画面上の仕切り。合言葉は全端末共通なので、
// 通信を直接叩けばデータは取れる（「目に入って諍いになる」のを防ぐのが目的）。
// =============================================

function toggleHidden(id, hidden) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !!hidden);
}

/**
 * 今の役割に合わせて画面の要素を出し入れする。
 * 起動時と、設定を保存したとき・設定コードを読み込んだ後に呼ぶ。
 */
function applyRoleToUi() {
    const staffDevice = isStaffDevice();
    const myName = getStaffName();
    const nameLabel = myName || '（施術者名が未設定です）';

    // ホーム：宛名ラベルはスタッフ用端末には出さない
    toggleHidden('btn-labels', staffDevice);
    // 指示は「出す側」の画面なのでオーナーだけ。スタッフはホームのカードで受け取る
    toggleHidden('btn-instructions', staffDevice);

    // 患者情報：スタッフ用端末では自分が関わる患者だけになる旨を出す
    toggleHidden('patient-info-staff-note', !staffDevice);

    // 施術記録入力：担当者は自分に固定（selectは値を使うので隠すだけ）
    toggleHidden('treatment-staff-group', staffDevice);
    toggleHidden('treatment-staff-fixed-group', !staffDevice);
    const treatmentFixed = document.getElementById('treatment-staff-fixed');
    if (treatmentFixed) treatmentFixed.textContent = nameLabel;

    // 訪問スケジュール：施術者の切替を出さない
    toggleHidden('schedule-staff-group', staffDevice);
    toggleHidden('schedule-staff-fixed-group', !staffDevice);
    const scheduleFixed = document.getElementById('schedule-staff-fixed');
    if (scheduleFixed) scheduleFixed.textContent = nameLabel;
    // 予定の直し方（Notionへの案内）はオーナー用端末だけ
    toggleHidden('schedule-edit-section', staffDevice);

    toggleHidden('view-staff-note', !staffDevice);

    // 設定：オーナー用の項目を隠す（残るのは合言葉と設定コードの読み込み）
    toggleHidden('settings-section-notion', staffDevice);
    toggleHidden('settings-gas-urls', staffDevice);
    toggleHidden('btn-test-gas', staffDevice);
    toggleHidden('settings-section-password', staffDevice);
    toggleHidden('btn-export-config', staffDevice);
    toggleHidden('btn-reset-all', staffDevice);
    if (staffDevice) toggleHidden('config-export-panel', true);

    // 役割の選択そのもの。スタッフ用として配った端末では触らせない
    toggleHidden('settings-section-role', !isRoleEditable());
}

/**
 * この端末のスタッフが関わる患者名の一覧。
 * 訪問予定データベース（getVisitPlans）で自分が施術担当者になっている予定の患者を集める。
 * 兼務の患者は複数の担当者の予定に出るので、どちらの端末からも見える。
 * 施術者名が未設定なら空（＝何も見えない）を返す。
 */
function getMyPatientNames() {
    const me = getStaffName();
    if (!me) return [];

    const names = [];
    getVisitPlans().forEach(plan => {
        if (!plan || plan.staff !== me) return;
        if (plan.type && plan.type !== 'treatment') return;

        // 「越谷太郎 / 見本 次郎」のように1件に複数人入っていることがある
        splitScheduleNames(plan.name).forEach(rawName => {
            // 患者リストの表記に寄せる（一致しなければ予定の表記のまま持つ）
            const name = findPatientByName(rawName) || String(rawName).trim();
            if (name && names.indexOf(name) === -1) names.push(name);
        });
    });

    return sortJapanese(names);
}

/**
 * 突き合わせ用に正規化した「自分の患者」の一覧
 */
function getMyPatientKeys() {
    return getMyPatientNames().map(normalizePatientName).filter(Boolean);
}

/**
 * その患者名が「自分の患者」に当たるか。
 * 患者名は「A / B」のように連結されていることがあるので分解して見る
 * （1人でも自分の担当なら見せる）。
 */
function matchesMyPatients(name, myKeys) {
    return splitScheduleNames(name).some(part => {
        const key = normalizePatientName(part);
        return key && myKeys.indexOf(key) !== -1;
    });
}

/**
 * 一覧（患者・施術記録）を、この端末で見てよいものだけに絞る。
 * オーナー用端末ではそのまま返す。
 */
function filterByMyPatients(list, getName) {
    if (!isStaffDevice()) return list;

    const myKeys = getMyPatientKeys();
    return (list || []).filter(item => matchesMyPatients(getName(item), myKeys));
}

// === ホーム画面 ===

function setupHomeScreen() {
    document.getElementById('btn-treatment').addEventListener('click', () => {
        showScreen('treatment');
    });

    document.getElementById('btn-schedule').addEventListener('click', () => {
        showScreen('schedule-view');
    });

    document.getElementById('btn-patient-info').addEventListener('click', () => {
        showScreen('patient-info');
    });

    document.getElementById('btn-instructions').addEventListener('click', () => {
        showScreen('instructions');
    });

    document.getElementById('btn-labels').addEventListener('click', () => {
        showScreen('label-print');
    });

    document.getElementById('btn-view').addEventListener('click', () => {
        showScreen('view');
    });

    document.getElementById('btn-settings').addEventListener('click', () => {
        showScreen('settings');
    });

    const syncBtn = document.getElementById('btn-sync-now');
    if (syncBtn) {
        syncBtn.addEventListener('click', manualSyncNow);
    }
}

// =============================================
// 未送信データ（オフラインキュー）の表示・手動同期
// =============================================

/**
 * ホーム画面・設定画面の未送信件数表示を更新
 */
function updateSyncBadge() {
    const count = getOfflineQueueCount();

    const banner = document.getElementById('sync-banner');
    const countEl = document.getElementById('sync-pending-count');
    if (banner && countEl) {
        countEl.textContent = count;
        banner.classList.toggle('hidden', count === 0);
    }

    const settingsCountEl = document.getElementById('settings-sync-count');
    if (settingsCountEl) {
        settingsCountEl.textContent = count;
    }
}

/**
 * 未送信データを今すぐ同期する（手動トリガー）
 */
async function manualSyncNow() {
    if (!navigator.onLine) {
        showError('オフラインです。電波の良い場所で再度お試しください');
        return;
    }

    try {
        showLoading('未送信データを送信中...');
        const result = await syncOfflineQueue();
        hideLoading();

        if (result.synced > 0) {
            showToast(`${result.synced}件を送信しました`);
        }
        if (result.failed > 0) {
            showError(`${result.failed}件の送信に失敗しました。時間をおいて再度お試しください`);
        }
        if (!result.synced && !result.failed) {
            showToast('未送信のデータはありません');
        }

        updateSyncBadge();
    } catch (error) {
        hideLoading();
        console.error('Manual sync failed:', error);
        showError('同期に失敗しました');
    }
}

// =============================================
// 施術記録入力画面（一括入力）
// =============================================

function initTreatmentScreen() {
    // 日付をデフォルト設定
    document.getElementById('treatment-date').value = getToday();

    // 担当者プルダウンを設定
    populateTreatmentStaffSelect();

    // 一時保存データの復元を試みる
    const draft = getTreatmentDraft();
    if (draft) {
        if (draft.date) document.getElementById('treatment-date').value = draft.date;
        if (draft.staff) document.getElementById('treatment-staff').value = draft.staff;
        if (draft.entries && draft.entries.length > 0) {
            // 一旦リストを空にする（重複追加防止）
            document.getElementById('treatment-batch-list').innerHTML = '';
            treatmentEntryCounter = 0;

            let addedCount = 0;
            draft.entries.forEach(entry => {
                // 患者名もメモも空のものは復元しない（無限増え防止）
                if (entry.patient || entry.memo) {
                    addTreatmentEntry(entry.patient, entry.memo, '', {
                        parts: entry.parts,
                        treatments: entry.treatments,
                        status: entry.status,
                        absenceReason: entry.absenceReason
                    });
                    addedCount++;
                }
            });

            // もし有効なエントリーが1つもなかったら空の枠を1つ追加
            if (addedCount === 0) {
                addTreatmentEntry();
            }
        }
    }

    // エントリーがなければ1つ追加
    if (document.querySelectorAll('#treatment-batch-list .batch-entry').length === 0) {
        addTreatmentEntry();
    }

    // 一時保存に他人の名前が入っていても、スタッフ用端末では自分に戻す
    applyFixedTreatmentStaff();

    // 患者リストと訪問予定を裏で取り直す。
    // この画面は控え（キャッシュ）しか見ていなかったため、後から足された患者が
    // 選べず、「患者リストに一致する名前がありません」で記録できなかった（2026-12-02）
    refreshTreatmentMastersInBackground(false);
}

// 記録入力画面のための取り直し。開くたびに毎回は通信しない（数分に1回まで）
// 起動時・スケジュール画面・記録閲覧の画面もここを通す（2026-12-07）。
// 取り直しの最中に重ねて呼ばれたら、走っている1回に相乗りする（二重に問い合わせない）
const TREATMENT_MASTER_REFRESH_INTERVAL_MS = 5 * 60 * 1000;
let treatmentMastersRefreshedAt = 0;
let treatmentMastersRefreshing = null;
// 直近の取り直しで訪問予定まで取れたか（スケジュール画面の「最新を取得できませんでした」に使う）
let visitPlansRefreshedOk = false;

/**
 * 患者リスト→訪問予定の順に裏で取り直し、取れたら入力中のカードの
 * 患者の選択肢を作り直す。失敗したら控えのまま（黙って諦める）。
 * @param {boolean} force - true なら間隔に関係なく取り直す
 */
function refreshTreatmentMastersInBackground(force) {
    if (!navigator.onLine) return Promise.resolve(false);
    if (treatmentMastersRefreshing) return treatmentMastersRefreshing;
    if (!force && Date.now() - treatmentMastersRefreshedAt < TREATMENT_MASTER_REFRESH_INTERVAL_MS) {
        return Promise.resolve(false);
    }

    treatmentMastersRefreshing = (async () => {
        let refreshed = false;

        // 訪問予定は患者の名前を患者リストから引くので、患者リストを先に取る
        try {
            if (getNotionPatientDb()) {
                await fetchPatientsFromNotion();
                refreshed = true;
            }
        } catch (error) {
            console.warn('Background refresh of patients failed:', error);
        }

        let plansOk = false;
        try {
            if (getNotionVisitPlanDb()) {
                await fetchVisitPlansFromNotion();
                saveVisitPlansFetchedAt(getTimestamp());
                refreshed = true;
                plansOk = true;
            }
        } catch (error) {
            console.warn('Background refresh of visit plans failed:', error);
        }
        visitPlansRefreshedOk = plansOk;

        if (refreshed) {
            treatmentMastersRefreshedAt = Date.now();
            refreshTreatmentPatientSelects();
            refreshViewPatientFilter();
        }
        return refreshed;
    })();

    const done = () => { treatmentMastersRefreshing = null; };
    treatmentMastersRefreshing.then(done, done);
    return treatmentMastersRefreshing;
}

/**
 * 入力中のカードの患者プルダウンを、今の患者リストで作り直す。
 * 選んである患者と入力内容はそのまま残す。
 * 予定から読み込んだときに一致しなかった名前は、ここで照合し直す。
 * @returns {number} 照合し直して一致した件数
 */
function refreshTreatmentPatientSelects() {
    let rematched = 0;

    document.querySelectorAll('#treatment-batch-list .batch-entry').forEach(entry => {
        const select = entry.querySelector('.entry-patient');
        if (!select) return;

        const current = select.value;
        select.innerHTML = createPatientSelectHtml(current);

        // 選んであった患者が新しい一覧に無くても、入力中の選択は消さない
        if (current && select.value !== current) {
            const option = document.createElement('option');
            option.value = current;
            option.textContent = current;
            select.appendChild(option);
            select.value = current;
        }

        const rawName = entry.dataset.unmatchedName || '';
        if (!current && rawName) {
            const matched = findPatientByName(rawName);
            const selectable = matched && Array.prototype.some.call(
                select.options, option => option.value === matched);

            if (selectable) {
                select.value = matched;
                delete entry.dataset.unmatchedName;

                const hint = entry.querySelector('.entry-unmatched-hint');
                if (hint) hint.remove();

                // 患者が決まったので、基本施術のチェックと前回の記録も合わせる
                applyPatientBaseTreatmentById(entry.id);
                updateOperationSummary(entry);
                refreshLastRecordBlock(entry);
                rematched++;
            }
        }
    });

    if (rematched > 0) {
        autoSaveTreatmentDraft();
        showToast(`患者リストを取り直して、${rematched}件の患者が一致しました`, 3000);
    }

    return rematched;
}

/**
 * 予定から読み込んだ名前が患者リストに無かったとき、
 * 患者リストを取り直してもう一度照合する。
 */
function retryUnmatchedPatientsAfterRefresh() {
    refreshTreatmentMastersInBackground(true);
}

/**
 * スタッフ用端末の担当者は自分で固定。
 * （プルダウンは画面に出さないが、保存処理はこのselectの値を見る）
 */
function applyFixedTreatmentStaff() {
    if (!isStaffDevice()) return;

    const select = document.getElementById('treatment-staff');
    if (select) select.value = getStaffName();
}

function populateTreatmentStaffSelect() {
    const select = document.getElementById('treatment-staff');

    // スタッフ用端末は自分だけを入れて選べないようにする
    if (isStaffDevice()) {
        const me = escapeHtml(getStaffName());
        select.innerHTML = `<option value="${me}">${me}</option>`;
        return;
    }

    const staff = getTreatmentStaff();

    select.innerHTML = '<option value="">選択してください</option>';

    staff.forEach(s => {
        const option = document.createElement('option');
        option.value = s.name;
        option.textContent = s.name;
        select.appendChild(option);
    });
}

/**
 * 患者選択プルダウンのHTMLを生成
 */
function createPatientSelectHtml(selectedValue) {
    // スタッフ用端末では自分が関わる患者だけを選べるようにする
    const patients = filterByMyPatients(getPatients(), p => p.name);
    let html = '<option value="">選択してください</option>';
    patients.forEach(patient => {
        const selected = patient.name === selectedValue ? ' selected' : '';
        const name = escapeHtml(patient.name);
        html += `<option value="${name}"${selected}>${name}</option>`;
    });
    return html;
}

/**
 * 患者名の表記ゆれを吸収するための正規化。
 * スケジュール表には「草加 花子(9:40)」のように時刻メモが付いていたり、
 * 「春日四郎」のようにスペースが省かれていることがあるため、
 * 括弧書きとスペースを落としてから突き合わせる。
 */
function normalizePatientName(name) {
    return String(name || '')
        .replace(/[（(][^）)]*[）)]/g, '')
        .replace(/[\s　]/g, '')
        .trim();
}

/**
 * スケジュール表の1マスを患者名の配列に分解する。
 * 「越谷太郎 / 見本 次郎(8:30)」のように複数人が入っている場合に対応。
 */
function splitScheduleNames(cell) {
    return String(cell || '')
        .split(/[\/／、,]/)
        .map(s => s.trim())
        .filter(Boolean);
}

/**
 * 患者リストから該当者を探す。見つからなければ空文字を返す。
 */
function findPatientByName(name) {
    const target = normalizePatientName(name);
    if (!target) return '';

    const hit = getPatients().find(p => normalizePatientName(p.name) === target);
    return hit ? hit.name : '';
}

/**
 * 施術記録エントリーを追加
 */
// 施術記録の区分。code.gs 側の TREATMENT_STATUS_* と同じ文字列にすること。
const TREATMENT_STATUS_DONE = '施術';
const TREATMENT_STATUS_ABSENT = 'お休み・振替';

/**
 * 「施術」と「お休み・振替」は同時に選べない。
 * お休みのときは部位・施術内容を隠し、理由の欄を出す。
 */
function onTreatmentStatusChange(entryId, picked) {
    const entry = document.getElementById(entryId);
    if (!entry) return;

    const done = entry.querySelector('.entry-status-done');
    const absent = entry.querySelector('.entry-status-absent');

    // 両方外した状態は作らない。押した方を必ず選択状態にする
    if (picked === 'absent') {
        absent.checked = true;
        done.checked = false;
    } else {
        done.checked = true;
        absent.checked = false;
    }

    entry.querySelectorAll('.entry-treatment-fields').forEach(el => {
        el.classList.toggle('hidden', absent.checked);
    });
    const reason = entry.querySelector('.entry-absence-group');
    if (reason) reason.classList.toggle('hidden', !absent.checked);

    autoSaveTreatmentDraft();
}

function addTreatmentEntry(patient, memo, time, options) {
    const opts = options || {};
    treatmentEntryCounter++;
    const list = document.getElementById('treatment-batch-list');
    const entryId = `treatment-entry-${treatmentEntryCounter}`;

    const numLabel = list.children.length + 1;
    let headerText = String(numLabel);
    if (time) {
        headerText += opts.duration ? ` (${time}〜 ${opts.duration}分)` : ` (${time}〜)`;
    }

    // 患者リストと一致しなかった場合、元の表記を出して手動で選べるようにする
    // 一致しなかった注意書きは、後で照合し直して一致したら消せるよう別の枠にする
    let hintHtml = '';
    if (opts.unmatchedName) {
        hintHtml += `<div class="entry-hint entry-unmatched-hint">予定の記載：${escapeHtml(opts.unmatchedName)}`
            + '<br>患者リストに一致する名前がありません。選び直してください</div>';
    }
    if (opts.note) {
        hintHtml += `<div class="entry-hint">備考：${escapeHtml(opts.note)}</div>`;
    }

    // 部位・施術内容の初期チェック。
    // 一時保存からの復元ならその状態を、それ以外は患者DBの基本施術を使う。
    const base = getPatientBaseTreatment(patient || '');
    const parts = Array.isArray(opts.parts) ? opts.parts : base.parts;
    const treatments = Array.isArray(opts.treatments) ? opts.treatments : base.treatments;

    // 区分の初期値は「施術」。一時保存からの復元のときだけ、その状態を引き継ぐ
    const absent = opts.status === TREATMENT_STATUS_ABSENT;

    const entry = document.createElement('div');
    entry.className = 'batch-entry';
    entry.id = entryId;
    if (opts.unmatchedName) entry.dataset.unmatchedName = opts.unmatchedName;
    entry.innerHTML = `
        <div class="batch-entry-header">
            <span class="batch-entry-number">${headerText}</span>
            <button type="button" class="btn-remove-entry" onclick="removeTreatmentEntry('${entryId}')">✕</button>
        </div>
        <div class="form-group">
            <label>患者 <span class="required">*</span></label>
            ${hintHtml}
            <select class="form-control entry-patient" onchange="onTreatmentPatientChange('${entryId}')">
                ${createPatientSelectHtml(patient || '')}
            </select>
        </div>
        <div class="form-group">
            <label>区分</label>
            <div class="status-grid">
                <label class="check-item">
                    <input type="checkbox" class="entry-status-done"${absent ? '' : ' checked'}
                        onchange="onTreatmentStatusChange('${entryId}', 'done')"> 施術
                </label>
                <label class="check-item">
                    <input type="checkbox" class="entry-status-absent"${absent ? ' checked' : ''}
                        onchange="onTreatmentStatusChange('${entryId}', 'absent')"> お休み・振替
                </label>
            </div>
        </div>
        <div class="form-group entry-absence-group${absent ? '' : ' hidden'}">
            <label>お休み・振替の理由</label>
            <input type="text" class="form-control entry-absence-reason"
                placeholder="例：発熱のため／デイの行事と重なったため"
                value="${escapeHtml(opts.absenceReason || '')}"
                oninput="autoSaveTreatmentDraft()">
        </div>
        <div class="form-group entry-last-record-group">
            <label>前回の記録</label>
            <div class="entry-last-record is-loading">前回の記録を読み込み中…</div>
        </div>
        <div class="form-group entry-treatment-fields entry-operation-section${absent ? ' hidden' : ''}">
            <div class="operation-toggle-header">
                <div class="operation-toggle-text">
                    <span class="operation-toggle-label">部位・施術内容</span>
                    <span class="operation-toggle-summary"></span>
                </div>
                <button type="button" class="btn-operation-toggle"
                    aria-expanded="false"
                    onclick="toggleOperationSection('${entryId}')">開く</button>
            </div>
            <div class="operation-toggle-body hidden">
                <div class="form-group">
                    <label>部位</label>
                    <div class="check-grid">
                        ${createCheckboxesHtml(OPERATION_PARTS, 'entry-part', parts)}
                    </div>
                </div>
                <div class="form-group">
                    <label>施術内容</label>
                    <div class="check-grid">
                        ${createCheckboxesHtml(getTreatmentOptionsFor(patient), 'entry-treatment', treatments)}
                    </div>
                </div>
            </div>
        </div>
        <div class="form-group">
            <label>メモ</label>
            <textarea class="form-control entry-memo" rows="2" placeholder="メモを入力..." oninput="autoSaveTreatmentDraft()">${memo || ''}</textarea>
        </div>
    `;

    list.appendChild(entry);
    updateOperationSummary(entry);
    refreshLastRecordBlock(entry);
    autoSaveTreatmentDraft();
}

/**
 * 部位・施術内容のまとめ表示を開け閉めする。
 * チェック欄はCSSで隠すだけで、DOMからは絶対に外さない
 * （保存処理はカード内のチェックボックスをそのまま読んでいるため）。
 */
function toggleOperationSection(entryId) {
    const entry = document.getElementById(entryId);
    if (!entry) return;

    const body = entry.querySelector('.operation-toggle-body');
    const button = entry.querySelector('.btn-operation-toggle');
    if (!body || !button) return;

    const willOpen = body.classList.contains('hidden');
    body.classList.toggle('hidden', !willOpen);
    button.textContent = willOpen ? '閉じる' : '開く';
    button.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
}

/**
 * 閉じているときに中身が分かるよう、選択中の部位・施術内容を1行にまとめる。
 * 例：肩部・背部・腰部・下肢 ／ てい鍼・電子温灸器
 */
function buildOperationSummaryText(entry) {
    const parts = getCheckedValues(entry, '.entry-part');
    const treatments = getCheckedValues(entry, '.entry-treatment');

    if (!parts.length && !treatments.length) return '未選択';

    const left = parts.length ? parts.join('・') : '部位なし';
    const right = treatments.length ? treatments.join('・') : '施術内容なし';
    return `${left} ／ ${right}`;
}

function updateOperationSummary(entry) {
    if (!entry) return;
    const box = entry.querySelector('.operation-toggle-summary');
    if (!box) return;

    const text = buildOperationSummaryText(entry);
    box.textContent = text;
    box.classList.toggle('is-empty', text === '未選択');
}

function updateAllOperationSummaries() {
    document.querySelectorAll('#treatment-batch-list .batch-entry')
        .forEach(entry => updateOperationSummary(entry));
}

// =============================================
// 前回の記録（カード内に出す参考表示）
//
// 誰が担当した回でも、その患者の直近1回分を出す。
// あくまで参考なので、取れなくても入力・保存は一切止めない。
// 1日分のカードをまとめて1回の通信で取り、セッション中はメモリに持つ。
// =============================================

// 正規化した患者名 → 記録オブジェクト（記録が無い患者は null）
const latestRecordsCache = new Map();
// これから問い合わせる患者名。カードを何枚追加しても1回の通信にまとめる
let latestRecordsQueue = new Set();
let latestRecordsTimer = null;
// 通信中の患者名（二重に投げない）
const latestRecordsInFlight = new Set();

/**
 * 保存後など、次の入力で最新の内容が出るように取り直す
 */
function clearLatestRecordsCache() {
    latestRecordsCache.clear();
    latestRecordsInFlight.clear();
    document.querySelectorAll('#treatment-batch-list .batch-entry')
        .forEach(entry => refreshLastRecordBlock(entry));
}

/**
 * カード1枚分の「前回の記録」を描き直す
 */
function refreshLastRecordBlock(entry) {
    if (!entry) return;

    const box = entry.querySelector('.entry-last-record');
    if (!box) return;

    const select = entry.querySelector('.entry-patient');
    const name = select ? select.value : '';
    const key = normalizePatientName(name || '');

    if (!key) {
        renderLastRecordState(box, 'empty', '患者を選ぶと前回の記録が出ます');
        return;
    }

    if (latestRecordsCache.has(key)) {
        const record = latestRecordsCache.get(key);
        if (record) {
            renderLastRecord(box, record);
        } else {
            renderLastRecordState(box, 'none', '前回の記録なし');
        }
        return;
    }

    renderLastRecordState(box, 'loading', '前回の記録を読み込み中…');
    queueLatestRecordFetch(name);
}

function queueLatestRecordFetch(name) {
    const key = normalizePatientName(name || '');
    if (!key || latestRecordsInFlight.has(key)) return;

    latestRecordsQueue.add(name);

    // カードを1枚ずつ追加していく作りなので、少し待って1回にまとめる
    if (latestRecordsTimer) return;
    latestRecordsTimer = setTimeout(() => {
        latestRecordsTimer = null;
        flushLatestRecordFetch();
    }, 300);
}

async function flushLatestRecordFetch() {
    const names = Array.from(latestRecordsQueue);
    latestRecordsQueue = new Set();

    const targets = names.filter(name => {
        const key = normalizePatientName(name || '');
        return key && !latestRecordsCache.has(key) && !latestRecordsInFlight.has(key);
    });
    if (!targets.length) return;

    targets.forEach(name => latestRecordsInFlight.add(normalizePatientName(name)));

    const payload = targets.map(name => {
        const patient = findPatientRecordByName(name);
        return { name: name, id: (patient && patient.id) || '' };
    });

    try {
        const result = await fetchLatestRecords(payload);
        const map = (result && result.data) || {};

        targets.forEach(name => {
            const key = normalizePatientName(name);
            const record = map[name] || map[key] || null;
            latestRecordsCache.set(key, record || null);
            latestRecordsInFlight.delete(key);
        });

        document.querySelectorAll('#treatment-batch-list .batch-entry')
            .forEach(entry => refreshLastRecordBlock(entry));
    } catch (error) {
        // 参考表示なので、失敗しても入力・保存は止めない
        console.warn('Fetch latest records failed:', error);

        targets.forEach(name => latestRecordsInFlight.delete(normalizePatientName(name)));

        const failed = new Set(targets.map(name => normalizePatientName(name)));
        document.querySelectorAll('#treatment-batch-list .batch-entry').forEach(entry => {
            const select = entry.querySelector('.entry-patient');
            const key = normalizePatientName(select ? select.value : '');
            if (!key || !failed.has(key)) return;
            const box = entry.querySelector('.entry-last-record');
            if (box) renderLastRecordState(box, 'error', '前回の記録を取得できませんでした');
        });
    }
}

function renderLastRecordState(box, state, message) {
    box.className = `entry-last-record is-${state}`;
    box.textContent = message;
}

/**
 * 「2026-08-20（2日前）」の形にする。日付が読めなければそのまま出す
 */
function formatLastRecordDate(dateText) {
    const raw = String(dateText || '').trim();
    if (!raw) return '日付不明';

    const parsed = new Date(`${raw}T00:00:00`);
    if (isNaN(parsed.getTime())) return raw;

    const today = new Date(`${getToday()}T00:00:00`);
    const days = Math.round((today.getTime() - parsed.getTime()) / 86400000);

    if (days === 0) return `${raw}（今日）`;
    if (days < 0) return raw;
    return `${raw}（${days}日前）`;
}

function renderLastRecord(box, record) {
    const status = record.status || TREATMENT_STATUS_DONE;
    const isAbsent = status === TREATMENT_STATUS_ABSENT;

    const rows = [];
    rows.push(['日付', formatLastRecordDate(record.date)]);
    rows.push(['担当者', record.staff || '（記載なし）']);

    const statusText = isAbsent
        ? (record.absenceReason ? `${status}（${record.absenceReason}）` : status)
        : status;
    rows.push(['区分', statusText]);

    if (!isAbsent) {
        const parts = (record.parts || []).join('・');
        const treatments = (record.treatments || []).join('・');
        rows.push(['部位', parts || '（記載なし）']);
        rows.push(['施術内容', treatments || '（記載なし）']);
    }

    rows.push(['メモ', record.memo || '（記載なし）']);

    box.className = 'entry-last-record';
    box.innerHTML = rows.map(([label, value]) => `
        <div class="last-record-row">
            <span class="last-record-label">${escapeHtml(label)}</span>
            <span class="last-record-value">${escapeHtml(String(value))}</span>
        </div>
    `).join('');
}

/**
 * 患者を選び直したら、その患者の基本施術にチェックを合わせ直す
 */
function onTreatmentPatientChange(entryId) {
    applyPatientBaseTreatmentById(entryId);

    const entry = document.getElementById(entryId);
    updateOperationSummary(entry);
    refreshLastRecordBlock(entry);

    autoSaveTreatmentDraft();
}

/**
 * 施術記録エントリーを削除
 */
function removeTreatmentEntry(entryId) {
    const entry = document.getElementById(entryId);
    if (entry) {
        entry.remove();
        renumberEntries('treatment-batch-list');
        autoSaveTreatmentDraft();
    }
}

/**
 * 施術記録を一括保存
 */
async function saveBatchTreatment() {
    const date = document.getElementById('treatment-date').value;
    const staff = document.getElementById('treatment-staff').value;

    if (!date || !staff) {
        showError('日付と担当者を選択してください');
        return;
    }

    const entryEls = Array.from(document.querySelectorAll('#treatment-batch-list .batch-entry'));
    if (entryEls.length === 0) {
        showError('記録を追加してください');
        return;
    }

    // バリデーション。
    // 部位・施術内容は未選択でもエラーにしない（メモだけ残したい日があるため）。
    // その場合は施術記録シートにだけ保存し、施術録シートには書かない。
    const items = [];
    let hasError = false;
    // タイムスタンプは記録1件ごとに必ず違う値にする（サーバーが送り直しを見分ける目印）
    const batchTime = Date.now();
    entryEls.forEach((entry, index) => {
        const patient = entry.querySelector('.entry-patient').value;
        const memo = entry.querySelector('.entry-memo').value;
        const parts = getCheckedValues(entry, '.entry-part');
        const treatments = getCheckedValues(entry, '.entry-treatment');

        const absentEl = entry.querySelector('.entry-status-absent');
        const isAbsent = !!(absentEl && absentEl.checked);
        const reasonEl = entry.querySelector('.entry-absence-reason');
        const absenceReason = reasonEl ? reasonEl.value.trim() : '';

        if (!patient) {
            showError(`記録${index + 1}: 患者を選択してください`);
            hasError = true;
            return;
        }

        if (isAbsent && !absenceReason) {
            showError(`記録${index + 1}: お休み・振替の理由を入れてください`);
            hasError = true;
            return;
        }

        // 施術した日は、部位と施術内容が無いと施術録（療養費の裏付け）が作られない。
        // 空のまま保存できてしまい、記録はあるのに裏付けだけ無い状態になっていた。
        // 施術していない日は「お休み・振替」を選ぶ運用なので、ここは必須にする。
        // 施術した日は部位が要る。無いと施術録（療養費の裏付け）が作られない。
        // 施術内容は必須にしない。選択肢が鍼の手技しかないため、マッサージ同意の患者に
        // 無理に選ばせると、やっていない施術を記録することになる（2026-08-19 オーナー指摘）
        if (!isAbsent && !parts.length) {
            showError(`記録${index + 1}（${patient}）: 部位を選んでください。`
                + '施術していない日は「お休み・振替」を選びます');
            hasError = true;
            return;
        }

        const timestamp = new Date(batchTime + index).toISOString();

        items.push({
            el: entry,
            record: {
                date,
                patientId: '',
                patientName: patient,
                staff,
                memo,
                timestamp,
                notionSynced: '',
                status: isAbsent ? TREATMENT_STATUS_ABSENT : TREATMENT_STATUS_DONE,
                absenceReason: isAbsent ? absenceReason : ''
            },
            // 施術録は療養費の裏付けなので、お休み・振替の日は絶対に書かない。
            // 施術した日で、部位と施術内容が両方選ばれているときだけ残す
            operationRecord: (!isAbsent && parts.length) ? {
                date,
                patientId: '',
                patientName: patient,
                staff,
                parts,
                treatments,
                note: buildOperationNote(parts, treatments),
                timestamp
            } : null
        });
    });

    if (hasError) return;

    // 保存中にもう一度押されても二重に送らない
    if (isSavingTreatmentBatch) return;
    isSavingTreatmentBatch = true;

    let offlineCount = 0;
    let successCount = 0;
    let failCount = 0;
    const savedOperations = [];

    try {
        // 1件ずつ順番に送る。
        // 以前は全件を同時に送っていたが、同時に届いた書き込みがサーバー側で消え、
        // 画面は「保存しました」なのにシートに行が無い、ということが起きていた
        // （2026-12-02 実データで確認）。
        // 施術録も、施術記録のすぐ後に続けて送り、終わるまで「保存しました」を出さない
        // （以前は裏で送っていたので、表示を見てすぐアプリを閉じると施術録だけ欠けた）。
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            showLoading(items.length > 1
                ? `${items.length}件中${i + 1}件目を保存中...`
                : '保存中...');

            let kept = false;

            try {
                const result = await saveTreatmentRecord(item.record);
                if (result && result.offline) kept = true;
            } catch (error) {
                failCount++;
                console.error('Save failed for entry', item.record, error);
                markEntrySaveError(item.el, error);
                continue;
            }

            if (item.operationRecord) {
                try {
                    // 送れなかったときは saveOperationRecord が端末に預ける
                    const result = await saveOperationRecord(item.operationRecord);
                    if (result && result.offline) kept = true;
                    savedOperations.push(item.operationRecord);
                } catch (error) {
                    // 端末にも預けられなかった（ほぼ起きない）。黙って流さない
                    console.error('Save operation record failed:', item.operationRecord, error);
                    showError(`${item.operationRecord.patientName} の施術録を保存できませんでした。`
                        + 'この画面を院長に見せてください');
                }
            }

            if (kept) {
                offlineCount++;
            } else {
                successCount++;
            }

            // 保存できた分は、その場で画面と一時保存から外す
            // （途中でアプリが閉じても、開き直したときに保存済みの分が戻ってこないように）
            item.el.remove();
            autoSaveTreatmentDraft();
        }

        hideLoading();

        if (failCount > 0) {
            showError(`${failCount}件を保存できませんでした。赤い注意書きを確認して「まとめて保存」を再度押してください`);
        } else if (offlineCount > 0) {
            showToast(`${offlineCount}件を端末に預かりました（電波の良い場所で自動送信されます。`
                + 'ホームの「未送信」が0になれば送信済みです）', 4500);
        } else if (successCount > 0) {
            showToast(`${successCount}件を保存しました`, 2000);
        }

        renumberEntries('treatment-batch-list');

        // 保存した内容が次の入力の「前回の記録」に出るよう、取り直させる
        if (successCount > 0) {
            clearLatestRecordsCache();
        }

        // 残っているのは失敗分のみ。空になったら入力枠を1つ用意
        if (document.querySelectorAll('#treatment-batch-list .batch-entry').length === 0) {
            addTreatmentEntry();
        }

        if (failCount === 0) {
            clearTreatmentDraft();
        } else {
            autoSaveTreatmentDraft();
        }

        // 患者DBの基本施術（次回の既定値）の更新。記録そのものではないので裏で流す
        updatePatientBasesInBackground(savedOperations);

    } catch (error) {
        hideLoading();
        console.error('Batch save failed:', error);
        showError('保存に失敗しました');
    } finally {
        isSavingTreatmentBatch = false;
    }
}

// 「まとめて保存」の処理中かどうか（二重押しで同じ記録を2回送らないため）
let isSavingTreatmentBatch = false;

/**
 * 保存できなかったカードに、消えない注意書きを付ける。
 * エラーは3秒で消える表示だけだったので、見逃すと「保存できた」と思ったまま
 * 画面を離れてしまっていた。
 */
function markEntrySaveError(entry, error) {
    if (!entry) return;

    let box = entry.querySelector('.entry-save-error');
    if (!box) {
        box = document.createElement('div');
        box.className = 'entry-hint entry-save-error';
        box.style.color = '#c62828';
        const header = entry.querySelector('.batch-entry-header');
        if (header && header.nextSibling) {
            entry.insertBefore(box, header.nextSibling);
        } else {
            entry.appendChild(box);
        }
    }

    let reason = (error && error.message) ? String(error.message) : '原因不明のエラー';
    if (reason === 'unauthorized') {
        reason = 'この端末の合言葉がサーバーと合っていません（院長に伝えてください）';
    }

    box.textContent = `この記録はまだ保存できていません（${reason}）。`
        + 'もう一度「まとめて保存」を押してください';
}

/**
 * 保存した内容が患者DBの基本施術と違っていたら、次回の既定値として書き戻す。
 * 記録の保存とは切り離した「おまけ」なので、待たずに裏で流し、失敗しても知らせない
 * （syncPatientBaseTreatment の中で握りつぶしている）。
 */
function updatePatientBasesInBackground(operationRecords) {
    (operationRecords || []).reduce(
        (chain, record) => chain.then(() => syncPatientBaseTreatment(record)),
        Promise.resolve()
    );
}

/**
 * 施術記録をクリア
 */
function clearTreatmentBatch() {
    if (window.confirm('入力中のデータを削除しますか？')) {
        document.getElementById('treatment-batch-list').innerHTML = '';
        treatmentEntryCounter = 0;
        addTreatmentEntry();
        clearTreatmentDraft();
    }
}

/**
 * 施術記録の一時保存（自動）
 */
function autoSaveTreatmentDraft() {
    const date = document.getElementById('treatment-date').value;
    const staff = document.getElementById('treatment-staff').value;

    const entries = [];
    document.querySelectorAll('#treatment-batch-list .batch-entry').forEach(entry => {
        const absent = entry.querySelector('.entry-status-absent');
        const reason = entry.querySelector('.entry-absence-reason');

        entries.push({
            patient: entry.querySelector('.entry-patient').value,
            memo: entry.querySelector('.entry-memo').value,
            parts: getCheckedValues(entry, '.entry-part'),
            treatments: getCheckedValues(entry, '.entry-treatment'),
            status: (absent && absent.checked) ? TREATMENT_STATUS_ABSENT : TREATMENT_STATUS_DONE,
            absenceReason: reason ? reason.value : ''
        });
    });

    saveTreatmentDraft({ date, staff, entries });
}

/**
 * 曜日を取得するヘルパー関数
 */
function getDayOfWeek(dateString) {
    const d = new Date(dateString);
    const dayIndex = d.getDay(); // 0: 日, 1: 月...
    const days = ['日', '月', '火', '水', '木', '金', '土'];
    return days[dayIndex];
}

/**
 * 施術スケジュールの取得元。
 * Notionの訪問予定データベースが設定されていればそちらを使い、
 * 未設定のときだけ従来のスプレッドシート側を見る。
 */
async function getTreatmentSchedules() {
    const useNotion = !!getNotionVisitPlanDb();

    let schedules = useNotion ? getVisitPlans() : getSchedules();

    if (!schedules || schedules.length === 0) {
        showLoading('訪問予定を取得中...');
        try {
            schedules = useNotion
                ? await fetchVisitPlansFromNotion()
                : await fetchSchedulesFromGas();
        } finally {
            hideLoading();
        }
    }

    return schedules;
}

async function loadScheduleTreatment() {
    const staff = document.getElementById('treatment-staff').value;
    const baseDate = document.getElementById('treatment-date').value;

    if (!staff || !baseDate) {
        showError('日付と担当者を選択してください');
        return;
    }

    try {
        const schedules = await getTreatmentSchedules();

        const dayName = getDayOfWeek(baseDate);

        // 該当のスケジュールを抽出（施術、担当者、曜日一致）
        const targetSchedules = schedules.filter(s =>
            s.type === 'treatment' &&
            s.staff === staff &&
            s.day === dayName
        );

        if (targetSchedules.length === 0) {
            showToast('この日のスケジュールはありません', 3000);
            return;
        }

        // 時間順（昇順）にソート
        targetSchedules.sort((a, b) => a.time.localeCompare(b.time));

        // 既存エントリーが空の1件だけなら削除
        const existingEntries = document.querySelectorAll('#treatment-batch-list .batch-entry');
        if (existingEntries.length === 1) {
            const firstPatient = existingEntries[0].querySelector('.entry-patient').value;
            if (!firstPatient) {
                existingEntries[0].remove();
            }
        }

        // 1マスに複数人が入っている場合は分けて追加する
        let addedCount = 0;
        let unmatchedCount = 0;

        targetSchedules.forEach(item => {
            splitScheduleNames(item.name).forEach(rawName => {
                const matched = findPatientByName(rawName);
                if (!matched) unmatchedCount++;
                addTreatmentEntry(matched, '', item.time, {
                    unmatchedName: matched ? '' : rawName,
                    duration: item.duration,
                    note: item.note
                });
                addedCount++;
            });
        });

        if (unmatchedCount > 0) {
            showToast(`${addedCount}件追加（うち${unmatchedCount}件は患者を選び直してください）`, 4000);
            // 患者リストの控えが古いだけかもしれないので、取り直して照合し直す
            retryUnmatchedPatientsAfterRefresh();
        } else {
            showToast(`${addedCount}件のスケジュールを追加しました`, 2000);
        }
    } catch (error) {
        hideLoading();
        console.error('Load schedule failed:', error);
        showError('スケジュールの取得に失敗しました');
    }
}

function setupTreatmentScreen() {
    document.getElementById('btn-add-treatment-entry').addEventListener('click', () => addTreatmentEntry());
    document.getElementById('btn-save-batch-treatment').addEventListener('click', saveBatchTreatment);
    document.getElementById('btn-clear-treatment').addEventListener('click', clearTreatmentBatch);
    document.getElementById('btn-load-schedule-treatment').addEventListener('click', loadScheduleTreatment);
    document.getElementById('btn-back-treatment').addEventListener('click', () => {
        showScreen('home');
    });

    // 共通項目変更時に自動保存
    document.getElementById('treatment-date').addEventListener('change', autoSaveTreatmentDraft);
    document.getElementById('treatment-staff').addEventListener('change', autoSaveTreatmentDraft);

    // 部位・施術内容のチェックも一時保存に含める。
    // 併せて、閉じているときのまとめ表示もその場で書き換える
    document.getElementById('treatment-batch-list').addEventListener('change', event => {
        const entry = event.target.closest && event.target.closest('.batch-entry');
        if (entry) updateOperationSummary(entry);
        autoSaveTreatmentDraft();
    });
}

// =============================================
// 施術録の部品（療養費の保険記録）
//
// 画面は施術記録入力に統合済み。ここにあるのはその部品。
// 施術録は部位と施術内容のチェックだけを機械的に残す帳票なので、
// 患者の主観や会話内容（メモ欄の内容）は一切入れない。
// =============================================

/**
 * チェックボックス群のHTMLを生成
 */
function createCheckboxesHtml(names, itemClass, checkedNames) {
    const checked = checkedNames || [];

    return names.map(name => {
        const label = escapeHtml(name);
        const isChecked = checked.indexOf(name) !== -1 ? ' checked' : '';
        return `<label class="check-item">
                    <input type="checkbox" class="${itemClass}" value="${label}"${isChecked}>
                    <span>${label}</span>
                </label>`;
    }).join('');
}

/**
 * 患者キャッシュに入っている基本施術（Notion患者DBの「基本施術部位」「基本施術内容」）を引く。
 * 起動時に取得済みのキャッシュを見るだけなので通信は発生しない。
 */
function getPatientBaseTreatment(patientName) {
    const patient = getPatients().find(p => p.name === patientName);

    if (!patient) {
        return { parts: [], treatments: [] };
    }

    // 患者DB側の並び順に関わらず、部位・施術内容の定義順に揃える
    return {
        parts: sortCheckList(patient.baseParts, OPERATION_PARTS),
        treatments: sortCheckList(patient.baseTreatments, OPERATION_TREATMENTS)
    };
}

/**
 * チェック項目を定義順に並べ直す（記録文の語順と比較のため）
 */
function sortCheckList(names, order) {
    return order.filter(name => (names || []).indexOf(name) !== -1);
}

/**
 * カード内のチェック状態を取り出す
 */
function getCheckedValues(entry, selector) {
    return Array.from(entry.querySelectorAll(selector))
        .filter(input => input.checked)
        .map(input => input.value);
}

/**
 * カードのチェックを指定の内容に合わせる
 */
function applyOperationChecks(entry, parts, treatments) {
    entry.querySelectorAll('.entry-part').forEach(input => {
        input.checked = (parts || []).indexOf(input.value) !== -1;
    });
    entry.querySelectorAll('.entry-treatment').forEach(input => {
        input.checked = (treatments || []).indexOf(input.value) !== -1;
    });
}

/**
 * 患者を選び直したとき、その患者の基本施術にチェックを合わせ直す
 */
function applyPatientBaseTreatmentById(entryId) {
    const entry = document.getElementById(entryId);

    if (!entry) return;

    const patient = entry.querySelector('.entry-patient').value;

    // 患者が変われば出してよい手技も変わる（はりきゅう／マッサージ）ので、
    // チェック欄そのものを作り直す
    const box = entry.querySelectorAll('.check-grid')[1];
    if (box) {
        box.innerHTML = createCheckboxesHtml(getTreatmentOptionsFor(patient), 'entry-treatment', []);
    }

    const base = getPatientBaseTreatment(patient);
    applyOperationChecks(entry, base.parts, base.treatments);
}

/**
 * 保存した内容が患者DBの基本施術と違っていたら、患者DB側を書き換えて次回の既定値にする。
 * 「1度入力したら覚える」ための処理。
 *
 * 同じ内容なら書き込まない（無駄な更新を避けるため）。
 * また、施術録は既に保存できているので、ここが失敗しても
 * ユーザーにはエラーを見せずコンソールに出すだけにする。
 */
async function syncPatientBaseTreatment(record) {
    const patients = getPatients();
    const patient = patients.find(p => p.name === record.patientName);

    if (!patient || !patient.id) return;

    const sameParts = isSameCheckList(patient.baseParts, record.parts);
    const sameTreatments = isSameCheckList(patient.baseTreatments, record.treatments);

    if (sameParts && sameTreatments) return;

    try {
        await updatePatientBaseTreatment(patient.id, record.parts, record.treatments);

        // 次に開いたときすぐ新しい既定値になるよう、手元のキャッシュも合わせる
        patient.baseParts = record.parts;
        patient.baseTreatments = record.treatments;
        savePatients(patients);
    } catch (error) {
        console.warn('Update patient base treatment failed:', record.patientName, error);
    }
}

/**
 * チェック内容が同じかどうか（並び順の違いは無視する）
 */
function isSameCheckList(a, b) {
    return sortCheckList(a, OPERATION_PARTS.concat(OPERATION_TREATMENTS)).join(',') ===
        sortCheckList(b, OPERATION_PARTS.concat(OPERATION_TREATMENTS)).join(',');
}

/**
 * 記録文を組み立てる
 * 例：腰部、下肢に刺鍼、電子温灸器を施術
 */
function buildOperationNote(parts, treatments) {
    // 施術内容が未選択のときは手技を書かない。
    // 選択肢が鍼の手技しかないので、埋めると事実と違う記録になりうる
    if (!treatments.length) return `${parts.join('、')}に施術`;
    return `${parts.join('、')}に${treatments.join('、')}を施術`;
}

// =============================================
// 共通ユーティリティ
// =============================================

/**
 * エントリーの番号を振り直す
 */
function renumberEntries(listId) {
    const entries = document.querySelectorAll(`#${listId} .batch-entry`);
    entries.forEach((entry, index) => {
        const numEl = entry.querySelector('.batch-entry-number');
        if (numEl) numEl.textContent = index + 1;
    });
}

// =============================================
// 訪問スケジュール画面
//
// スマホの縦画面で「自分の今日の訪問」を操作なしで見るための画面。
// 表（縦=時刻・横=曜日）ではなく、1画面=1人の1日のリストで見せる。
// =============================================

// 訪問予定データベースの「曜日」に合わせた月曜始まりの並び
const SCHEDULE_DAYS = ['月', '火', '水', '木', '金', '土', '日'];

let scheduleDayIndex = 0;
let scheduleMode = 'day';
// 取得を試したかどうか（キャッシュが空でも取得は1回だけにする）
let scheduleFetchTried = false;
// いま画面に出ている予定。カードのタップからは並び順の番号で引く
let scheduleVisiblePlans = [];

/**
 * 今日の曜日を月曜始まりの 0〜6 に直す（getDay() は 日=0 なので +6 して回す）
 */
function getTodayScheduleDayIndex() {
    return (new Date().getDay() + 6) % 7;
}

/**
 * 訪問予定キャッシュのうち、施術の予定だけを返す（通信なし）
 */
function getTreatmentVisitPlans() {
    return getVisitPlans().filter(plan => plan && plan.type === 'treatment' && plan.day);
}

/**
 * 予定に実際に登場する施術者だけを重複なしで取り出す
 */
function getScheduleStaffList(plans) {
    const names = [];
    plans.forEach(plan => {
        if (plan.staff && names.indexOf(plan.staff) === -1) {
            names.push(plan.staff);
        }
    });
    return sortJapanese(names);
}

/**
 * 初期表示の施術者。前回選んだ人を優先し、無ければ予定件数が最多の人。
 */
function getDefaultScheduleStaff(plans, staffList) {
    const remembered = getScheduleStaff();
    if (remembered && staffList.indexOf(remembered) !== -1) {
        return remembered;
    }

    let best = '';
    let bestCount = -1;
    staffList.forEach(name => {
        const count = plans.filter(plan => plan.staff === name).length;
        if (count > bestCount) {
            best = name;
            bestCount = count;
        }
    });
    return best;
}

/**
 * 時刻順に並べる。同じ時刻に複数人いる場合は患者名順。
 */
function sortSchedulePlans(plans) {
    return plans.slice().sort((a, b) => {
        const byTime = String(a.time || '').localeCompare(String(b.time || ''));
        if (byTime !== 0) return byTime;
        return String(a.name || '').localeCompare(String(b.name || ''), 'ja');
    });
}

function initScheduleScreen() {
    scheduleDayIndex = getTodayScheduleDayIndex();
    scheduleMode = 'day';

    // まずキャッシュで描く（待たせない）
    renderScheduleScreen();

    // そのうえで毎回、裏でNotionから取り直して差し替える。
    // キャッシュがあるときは取りに行かない作りだったため、
    // 予定を直しても各端末が古いまま表示し続けていた（2026-08-18 実害）
    refreshVisitPlansInBackground();

    // 他サービスの併記用。無くてもスケジュールは出せるので黙って裏で取る
    loadServicePlansIfEmpty(renderScheduleScreen);
}

/**
 * 画面を出したまま裏で訪問予定を取り直す。
 * 取れたら差し替え、失敗したらキャッシュ表示のままにする（黙って諦める）。
 */
async function refreshVisitPlansInBackground() {
    if (!getNotionVisitPlanDb()) {
        // 設定が無い端末では、キャッシュが空のときだけ知らせる
        if (getTreatmentVisitPlans().length === 0) {
            showError('訪問予定データベースが設定されていません');
        }
        return;
    }

    // 訪問予定だけを取り直していたため、後から足された患者が患者リストの控えに
    // 入らず、予定には出るのに選択肢・絞り込みに出なかった（2026-12-07）。
    // 患者リスト→訪問予定の順に取り直す（この画面は開くたびに毎回）
    visitPlansRefreshedOk = false;
    await refreshTreatmentMastersInBackground(true);

    if (visitPlansRefreshedOk) {
        renderScheduleScreen();
    } else {
        // 圏外や通信断。キャッシュで表示できているので画面は触らない
        renderScheduleFreshness(true);
    }
}

/**
 * キャッシュが空の場合の初回取得。何度も叩かないよう1回だけ試す。
 */
async function loadVisitPlansIfEmpty() {
    if (scheduleFetchTried) return;
    scheduleFetchTried = true;

    if (!getNotionVisitPlanDb()) {
        showError('訪問予定データベースが設定されていません');
        return;
    }

    try {
        showLoading('訪問予定を取得中...');
        await fetchVisitPlansFromNotion();
        renderScheduleScreen();
    } catch (error) {
        console.error('Load visit plans failed:', error);
        showError('訪問予定の取得に失敗しました');
    } finally {
        hideLoading();
    }
}

/**
 * Notionから取り直して描き直す（「最新に更新」）
 */
async function refreshVisitPlans() {
    if (!getNotionVisitPlanDb()) {
        showError('訪問予定データベースが設定されていません');
        return;
    }

    try {
        showLoading('訪問予定を取得中...');
        const plans = await fetchVisitPlansFromNotion();
        hideLoading();
        renderScheduleScreen();
        showToast(`訪問予定を${plans.length}件読み込みました`);
    } catch (error) {
        hideLoading();
        console.error('Refresh visit plans failed:', error);
        showError('訪問予定の取得に失敗しました');
    }
}

/**
 * 画面全体を描き直す（曜日・施術者・表示切替のどれが変わってもここを通す）
 */
function renderScheduleScreen() {
    const staffDevice = isStaffDevice();
    const myName = getStaffName();

    // スタッフ用端末は自分の予定しか扱わない（他の施術者は候補にも出さない）
    const allPlans = getTreatmentVisitPlans();
    const plans = staffDevice
        ? allPlans.filter(plan => plan.staff === myName)
        : allPlans;
    const staffList = staffDevice
        ? (myName ? [myName] : [])
        : getScheduleStaffList(plans);
    const select = document.getElementById('schedule-staff');

    // 選択中の施術者が予定から消えた場合も含めて選び直す
    let staff = staffDevice ? myName : select.value;
    if (!staffDevice && (!staff || staffList.indexOf(staff) === -1)) {
        staff = getDefaultScheduleStaff(plans, staffList);
    }

    select.innerHTML = staffList.length
        ? staffList.map(name => {
            const label = escapeHtml(name);
            return `<option value="${label}">${label}</option>`;
        }).join('')
        : '<option value="">予定がありません</option>';
    select.value = staff;

    document.getElementById('schedule-day-label').textContent = `${SCHEDULE_DAYS[scheduleDayIndex]}曜日`;

    // タブと表示パネルの出し分け
    document.querySelectorAll('#schedule-view .tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    document.getElementById(`tab-schedule-${scheduleMode}`).classList.add('active');
    document.getElementById('schedule-day-list').classList.toggle('hidden', scheduleMode !== 'day');
    document.getElementById('schedule-week-list').classList.toggle('hidden', scheduleMode !== 'week');
    // 週表示では7日まとめて出すので曜日送りは隠す
    document.getElementById('schedule-day-nav').classList.toggle('hidden', scheduleMode === 'week');

    if (scheduleMode === 'week') {
        renderScheduleWeek(plans, staff);
    } else {
        renderScheduleDay(plans, staff);
    }

    renderScheduleFreshness();
}

/**
 * 「いつ時点の予定か」の注記。
 * 取り直せているときは何も出さない（毎回出すとうるさいだけなので）。
 * 通信に失敗して古い内容を出しているときだけ知らせる。
 */
function renderScheduleFreshness(stale) {
    const box = document.getElementById('schedule-freshness');
    if (!box) return;

    const fetchedAt = getVisitPlansFetchedAt();
    const show = stale === true && !!fetchedAt;

    box.classList.toggle('hidden', !show);
    if (show) {
        box.textContent = `⚠ 最新を取得できませんでした。${formatFetchedAt(fetchedAt)}時点の予定を表示しています`;
    }
}

/**
 * 保存してある取得時刻を「8/18 14:27」の形にする
 */
function formatFetchedAt(timestamp) {
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return timestamp;

    const pad = n => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 日表示。予定のある時間だけを時刻順のカードで詰めて並べる（空き時間は出さない）。
 */
function renderScheduleDay(plans, staff) {
    const dayName = SCHEDULE_DAYS[scheduleDayIndex];
    const items = sortSchedulePlans(
        plans.filter(plan => plan.staff === staff && plan.day === dayName)
    );
    scheduleVisiblePlans = items;

    const totalMinutes = items.reduce((sum, plan) => sum + (Number(plan.duration) || 0), 0);
    const summary = document.getElementById('schedule-summary');
    summary.textContent = totalMinutes > 0
        ? `${items.length}件 / 合計${totalMinutes}分`
        : `${items.length}件`;

    const list = document.getElementById('schedule-day-list');

    if (items.length === 0) {
        list.innerHTML = '<div class="schedule-empty">この日の訪問予定はありません</div>';
        return;
    }

    list.innerHTML = items.map((plan, index) => {
        const meta = [];
        if (plan.duration) meta.push(`${escapeHtml(plan.duration)}分`);
        if (plan.note) meta.push(escapeHtml(plan.note));
        const metaHtml = meta.length
            ? `<span class="schedule-card-meta">${meta.join('　')}</span>`
            : '';

        // その曜日に他サービスが入っていれば、予定の下に小さく併記する
        // （スケジュールを組み替えるときの制約をその場で見えるようにするため）
        const serviceHtml = findServicePlansForVisit(plan.name, dayName)
            .map(servicePlan => `<span class="schedule-card-service">⚠ ${escapeHtml(formatServicePlanLabel(servicePlan))}</span>`)
            .join('');

        return `<button type="button" class="schedule-card" onclick="openScheduleEntry(${index})">
                    <span class="schedule-card-time">${escapeHtml(plan.time || '--:--')}</span>
                    <span class="schedule-card-body">
                        <span class="schedule-card-name">${escapeHtml(plan.name)}</span>
                        ${metaHtml}
                        ${serviceHtml}
                    </span>
                </button>`;
    }).join('');
}

/**
 * 週表示。月〜日を縦に積む（横スクロールはさせない）。
 */
function renderScheduleWeek(plans, staff) {
    const weekPlans = plans.filter(plan => plan.staff === staff);
    const todayIndex = getTodayScheduleDayIndex();
    const flat = [];

    const html = SCHEDULE_DAYS.map((day, dayIndex) => {
        const items = sortSchedulePlans(weekPlans.filter(plan => plan.day === day));
        const todayClass = dayIndex === todayIndex ? ' is-today' : '';

        const body = items.length === 0
            ? '<div class="schedule-week-empty">予定なし</div>'
            : items.map(plan => {
                // 日表示と同じ番号で引けるよう、出した順に詰めていく
                const index = flat.push(plan) - 1;
                const duration = plan.duration
                    ? `<span class="schedule-week-duration">${escapeHtml(plan.duration)}分</span>`
                    : '';
                return `<button type="button" class="schedule-week-item" onclick="openScheduleEntry(${index})">
                            <span class="schedule-week-time">${escapeHtml(plan.time || '--:--')}</span>
                            <span class="schedule-week-name">${escapeHtml(plan.name)}</span>
                            ${duration}
                        </button>`;
            }).join('');

        return `<div class="schedule-week-day${todayClass}">
                    <div class="schedule-week-head">
                        <span>${day}曜日</span>
                        <span class="schedule-week-count">${items.length}件</span>
                    </div>
                    ${body}
                </div>`;
    }).join('');

    document.getElementById('schedule-week-list').innerHTML = html;
    scheduleVisiblePlans = flat;

    document.getElementById('schedule-summary').textContent = `週合計 ${weekPlans.length}件`;
}

function changeScheduleDay(delta) {
    // 月〜日を循環（月の前は日）
    scheduleDayIndex = (scheduleDayIndex + delta + SCHEDULE_DAYS.length) % SCHEDULE_DAYS.length;
    renderScheduleScreen();
}

function showScheduleMode(mode) {
    scheduleMode = mode;
    renderScheduleScreen();
}

function onScheduleStaffChange() {
    // 次に開いた時に操作なしで同じ人が出るよう覚えておく
    saveScheduleStaff(document.getElementById('schedule-staff').value);
    renderScheduleScreen();
}

/**
 * 予定のカードから施術記録の入力へ。
 * 予定を見てそのまま記録に進めるよう、患者・施術者・今日の日付を入れた枠を足す。
 */
function openScheduleEntry(index) {
    const plan = scheduleVisiblePlans[index];
    if (!plan) return;

    const staff = document.getElementById('schedule-staff').value;

    showScreen('treatment');

    // 予定は曜日しか持たないので、記録の日付は「今日」にする
    document.getElementById('treatment-date').value = getToday();

    const staffSelect = document.getElementById('treatment-staff');
    const hasStaffOption = Array.prototype.some.call(
        staffSelect.options, option => option.value === staff
    );
    if (hasStaffOption) {
        staffSelect.value = staff;
    }

    // 空の枠が1つだけなら、それを予定で置き換える
    const entries = document.querySelectorAll('#treatment-batch-list .batch-entry');
    if (entries.length === 1 && !entries[0].querySelector('.entry-patient').value) {
        entries[0].remove();
    }

    // 「越谷太郎 / 見本 次郎」のように1件に複数人入っている場合は分けて追加する
    let unmatchedCount = 0;
    splitScheduleNames(plan.name).forEach(rawName => {
        const matched = findPatientByName(rawName);
        if (!matched) unmatchedCount++;
        addTreatmentEntry(matched, '', plan.time, {
            unmatchedName: matched ? '' : rawName,
            duration: plan.duration,
            note: plan.note
        });
    });

    autoSaveTreatmentDraft();

    const list = document.getElementById('treatment-batch-list');
    if (list.lastElementChild) {
        list.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    if (unmatchedCount > 0) {
        showToast('患者リストに一致する名前がありません。選び直してください', 4000);
        // 患者リストの控えが古いだけかもしれないので、取り直して照合し直す
        retryUnmatchedPatientsAfterRefresh();
    }
}

function setupScheduleScreen() {
    document.getElementById('btn-schedule-prev-day').addEventListener('click', () => changeScheduleDay(-1));
    document.getElementById('btn-schedule-next-day').addEventListener('click', () => changeScheduleDay(1));
    document.getElementById('schedule-staff').addEventListener('change', onScheduleStaffChange);
    document.getElementById('tab-schedule-day').addEventListener('click', () => showScheduleMode('day'));
    document.getElementById('tab-schedule-week').addEventListener('click', () => showScheduleMode('week'));
    document.getElementById('btn-refresh-schedule').addEventListener('click', refreshVisitPlans);
    document.getElementById('btn-back-schedule').addEventListener('click', () => {
        showScreen('home');
    });
    // 予定の直し方（Notionの訪問予定データベースへの案内）を開け閉めする
    document.getElementById('btn-schedule-edit').addEventListener('click', () => {
        const panel = document.getElementById('schedule-edit-panel');
        const opened = panel.classList.toggle('hidden');
        document.getElementById('btn-schedule-edit').textContent = opened ? '✏️ 予定を直す' : '✏️ 予定の直し方を閉じる';
        if (!opened) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
}

// =============================================
// 宛名ラベル印刷画面
// =============================================

// タブの並び。オーナー指示で医師・ケアマネを先に、患者を最後にする
const LABEL_TABS = [
    { key: 'doctor', label: '医師' },
    { key: 'careManager', label: 'ケアマネ' },
    { key: 'patient', label: '患者' }
];

// A-one 72424（A4・24面・3列×8段）の1枚あたりの面数
const LABELS_PER_SHEET = 24;

let labelTab = 'doctor';
let labelTargets = { doctor: [], careManager: [], patient: [] };
// 取得を試したかどうか（キャッシュが空でも取得は1回だけにする）
let labelFetchTried = false;

/**
 * 住所を「〒343-0817」と「埼玉県越谷市…」の2行に分ける。
 * 住所は郵便番号込みの1つのテキストで入っているため、郵便番号の後ろで切る。
 * 郵便番号が入っていない住所はそのまま1行で返す。
 */
function splitAddressLines(address) {
    const text = String(address == null ? '' : address).replace(/\s+/g, ' ').trim();
    if (!text) return { postal: '', rest: '' };

    // 〒があればハイフン無し（〒3430845）でも拾う。
    // 〒が無い住所は、頭が「343-0817 …」の形のときだけ郵便番号とみなす
    // （番地の「10-22」を郵便番号と誤認しないよう先頭に限定する）
    const match = text.match(/〒\s*(\d{3})\s*-?\s*(\d{4})\s*(.*)$/)
        || text.match(/^(\d{3})\s*-\s*(\d{4})\s*(.*)$/);
    if (!match) return { postal: '', rest: text };

    return {
        postal: `〒${match[1]}-${match[2]}`,
        rest: match[3].trim()
    };
}

function initLabelScreen() {
    labelTab = 'doctor';
    labelTargets = getLabelTargets();

    // まずキャッシュで描く（待たせない）
    renderLabelScreen();

    // キャッシュが空のときだけ取りに行く
    if (getLabelTabTargets('doctor').length === 0) {
        loadLabelTargetsIfEmpty();
    }
}

function getLabelTabTargets(tab) {
    return labelTargets[tab] || [];
}

/**
 * キャッシュが空の場合の初回取得。何度も叩かないよう1回だけ試す。
 */
async function loadLabelTargetsIfEmpty() {
    if (labelFetchTried) return;
    labelFetchTried = true;

    try {
        showLoading('宛先を取得中...');
        labelTargets = await fetchLabelTargetsFromNotion();
        renderLabelScreen();
    } catch (error) {
        console.error('Load label targets failed:', error);
        showError('宛先の取得に失敗しました');
    } finally {
        hideLoading();
    }
}

/**
 * Notionから取り直して描き直す（「最新に更新」）
 */
async function refreshLabelTargets() {
    try {
        showLoading('宛先を取得中...');

        // 取り直す前に、選ばれている宛先を名前で覚えておく。
        // 24件積み上げた後に押しても選択が消えないようにするため。
        const checkedNames = {};
        LABEL_TABS.forEach(tab => {
            checkedNames[tab.key] = getLabelTabTargets(tab.key)
                .filter(t => t.checked)
                .map(t => t.name);
        });

        labelTargets = await fetchLabelTargetsFromNotion();

        // 取り直した宛先に選択を戻す（消えた宛先は自然に落ちる）
        let restored = 0;
        LABEL_TABS.forEach(tab => {
            const names = checkedNames[tab.key] || [];
            if (names.length === 0) return;
            getLabelTabTargets(tab.key).forEach(target => {
                if (names.indexOf(target.name) !== -1 && target.address) {
                    target.checked = true;
                    restored += 1;
                }
            });
        });
        saveLabelTargets(labelTargets);

        hideLoading();
        renderLabelScreen();
        const loaded = LABEL_TABS
            .reduce((sum, tab) => sum + getLabelTabTargets(tab.key).length, 0);
        showToast(restored > 0
            ? `宛先を${loaded}件読み込みました（選択${restored}件は維持）`
            : `宛先を${loaded}件読み込みました`);
    } catch (error) {
        hideLoading();
        console.error('Refresh label targets failed:', error);
        showError('宛先の取得に失敗しました');
    }
}

/**
 * 画面全体を描き直す（タブ・チェックのどれが変わってもここを通す）
 */
function renderLabelScreen() {
    document.querySelectorAll('#label-print .tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    document.getElementById(`tab-label-${labelTab}`).classList.add('active');

    renderLabelList();
    renderLabelSummary();
    renderLabelSheet();
}

/**
 * 宛先の一覧（チェックボックス付き）。住所が無い人は選べないようにする。
 */
function renderLabelList() {
    const targets = getLabelTabTargets(labelTab);
    const list = document.getElementById('label-list');

    if (targets.length === 0) {
        list.innerHTML = '<div class="label-empty">宛先がありません。「最新に更新」を押してください</div>';
        return;
    }

    list.innerHTML = targets.map((target, index) => {
        const hasAddress = !!target.address;
        const note = hasAddress
            ? escapeHtml([target.org, target.address].filter(Boolean).join('　'))
            : '住所未登録';
        const noteClass = hasAddress ? 'label-item-note' : 'label-item-note is-missing';

        return `<label class="label-item${hasAddress ? '' : ' is-disabled'}">
                    <input type="checkbox" ${hasAddress && target.checked ? 'checked' : ''}
                        ${hasAddress ? '' : 'disabled'}
                        onchange="toggleLabelTarget(${index}, this.checked)">
                    <span class="label-item-body">
                        <span class="label-item-name">${escapeHtml(target.name)}</span>
                        <span class="${noteClass}">${note}</span>
                    </span>
                </label>`;
    }).join('');
}

/**
 * 選択件数と必要シート数（24面で1枚）。
 * タブを跨いで積み上がるので、内訳と合計の両方を出す。
 */
function renderLabelSummary() {
    const counts = getLabelSelectionCounts();
    const total = getSelectedLabelTargets().length;
    const sheets = Math.ceil(total / LABELS_PER_SHEET);

    const breakdown = LABEL_TABS
        .map(tab => `${tab.label}${counts[tab.key]}件`)
        .join(' / ');

    document.getElementById('label-summary').textContent =
        `${breakdown} → 合計${total}件・${sheets}シート`;
}

/**
 * 種別ごとの選択件数
 */
function getLabelSelectionCounts() {
    const counts = {};
    LABEL_TABS.forEach(tab => {
        counts[tab.key] = getLabelTabTargets(tab.key)
            .filter(target => target.checked && target.address).length;
    });
    return counts;
}

/**
 * 選択中の宛先を3種別まとめて返す。
 * 今開いているタブに関係なく、医師 → ケアマネ → 患者 の順に並べる
 * （LABEL_TABS の並び順がそのまま印刷順になる）。
 * 住所が無い人は選べないが、念のためここでも外す。
 */
function getSelectedLabelTargets() {
    const selected = [];
    LABEL_TABS.forEach(tab => {
        getLabelTabTargets(tab.key).forEach(target => {
            if (target.checked && target.address) selected.push(target);
        });
    });
    return selected;
}

/**
 * 印刷される中身そのものを組む。画面ではこれを縮小プレビューとして見せ、
 * 印刷時は @media print でmm指定のラベル面付けに切り替わる。
 */
function renderLabelSheet() {
    const targets = getSelectedLabelTargets();
    const sheet = document.getElementById('label-sheet');

    if (targets.length === 0) {
        sheet.innerHTML = '<div class="label-empty">宛先を選ぶとここに並びます</div>';
        return;
    }

    // 24面ごとに1ページ。9件目からは自動で次ページに送られる
    const pages = [];
    for (let i = 0; i < targets.length; i += LABELS_PER_SHEET) {
        const cells = targets.slice(i, i + LABELS_PER_SHEET)
            .map(buildLabelCellHtml)
            .join('');
        pages.push(`<div class="label-page"><div class="label-grid">${cells}</div></div>`);
    }

    sheet.innerHTML = pages.join('');
}

// 敬称は種別で決まる。取得時にも suffix を入れているが、
// 古いキャッシュ（ケアマネが「様」のまま）でも正しく出るよう種別を優先する。
const LABEL_SUFFIX_BY_KIND = {
    doctor: ' 先生 御侍史',
    careManager: ' ケアマネジャー様',
    patient: ' 様'
};

function getLabelSuffix(target) {
    if (!target) return ' 様';
    return LABEL_SUFFIX_BY_KIND[target.kind] || target.suffix || ' 様';
}

/**
 * ラベル1片の中身。名前の行だけ大きくする（医師は「先生 御侍史」付き）。
 */
function buildLabelCellHtml(target) {
    const address = splitAddressLines(target.address);

    const addressLines = [];
    if (address.postal) {
        addressLines.push(`<span class="label-address-line">${escapeHtml(address.postal)}</span>`);
    }
    if (address.rest) {
        addressLines.push(`<span class="label-address-line">${escapeHtml(address.rest)}</span>`);
    }

    const org = target.org
        ? `<div class="label-org">${escapeHtml(target.org)}</div>`
        : '';

    return `<div class="label-cell">
                <div class="label-address">${addressLines.join('')}</div>
                ${org}
                <div class="label-name">　${escapeHtml(target.name)}${escapeHtml(getLabelSuffix(target))}</div>
            </div>`;
}

function toggleLabelTarget(index, checked) {
    const target = getLabelTabTargets(labelTab)[index];
    if (!target) return;

    target.checked = checked;
    saveLabelTargets(labelTargets);

    // 一覧は触らずに済むので、件数とプレビューだけ描き直す
    renderLabelSummary();
    renderLabelSheet();
}

/**
 * 全選択 / 全解除。今開いているタブにだけ効かせる。
 * （他のタブで選んだ分を巻き込まないこと。まとめて外したいときは
 *  clearAllLabelChecks の「すべての選択を解除」を使う）
 * 住所が無い人は選択対象にしない。
 */
function setAllLabelChecks(checked) {
    getLabelTabTargets(labelTab).forEach(target => {
        target.checked = checked && !!target.address;
    });
    saveLabelTargets(labelTargets);
    renderLabelScreen();
}

/**
 * 3種別すべての選択を解除する
 */
function clearAllLabelChecks() {
    LABEL_TABS.forEach(tab => {
        getLabelTabTargets(tab.key).forEach(target => {
            target.checked = false;
        });
    });
    saveLabelTargets(labelTargets);
    renderLabelScreen();
    showToast('すべての選択を解除しました');
}

function showLabelTab(tab) {
    labelTab = tab;
    renderLabelScreen();
}

/**
 * 位置合わせ用の枠線。試し刷りのときだけ枠を出して紙とのズレを見る。
 */
function toggleLabelFrame() {
    const sheet = document.getElementById('label-sheet');
    const on = sheet.classList.toggle('is-debug');
    showToast(on ? '枠線ありで印刷します' : '枠線なしで印刷します');
}

function printLabels() {
    const targets = getSelectedLabelTargets();

    if (targets.length === 0) {
        showError('印刷する宛先を選んでください');
        return;
    }

    renderLabelSheet();
    window.print();
}

function setupLabelScreen() {
    LABEL_TABS.forEach(tab => {
        document.getElementById(`tab-label-${tab.key}`)
            .addEventListener('click', () => showLabelTab(tab.key));
    });

    document.getElementById('btn-label-select-all').addEventListener('click', () => setAllLabelChecks(true));
    document.getElementById('btn-label-clear-all').addEventListener('click', () => setAllLabelChecks(false));
    document.getElementById('btn-label-clear-every').addEventListener('click', clearAllLabelChecks);
    document.getElementById('btn-label-frame').addEventListener('click', toggleLabelFrame);
    document.getElementById('btn-label-print').addEventListener('click', printLabels);
    document.getElementById('btn-refresh-labels').addEventListener('click', refreshLabelTargets);
    document.getElementById('btn-back-label').addEventListener('click', () => {
        showScreen('home');
    });
}

// =============================================
// 記録閲覧画面
// =============================================

let currentViewTab = 'treatment';

function initViewScreen() {
    // 患者・担当者の絞り込み候補は開くたびに作り直す（訪問予定を取り直した後も追従させる）
    populateViewPatientFilter();
    populateViewStaffFilter();
    showViewTab('treatment');

    // 患者リストと訪問予定を裏で取り直し、取れたら患者の絞り込みを作り直す。
    // 控えしか見ていなかったため、後から足された患者が絞り込みに出なかった（2026-12-07）
    refreshTreatmentMastersInBackground(false);
}

/**
 * 患者フィルタの選択肢。スタッフ用端末では自分が関わる患者だけ。
 */
function populateViewPatientFilter() {
    const filterSelect = document.getElementById('filter-treatment-patient');
    if (!filterSelect) return;

    const patients = filterByMyPatients(getPatients(), p => p.name);

    filterSelect.innerHTML = '<option value="all">全て</option>';
    patients.forEach(p => {
        const option = document.createElement('option');
        option.value = p.name;
        option.textContent = p.name;
        filterSelect.appendChild(option);
    });
}

/**
 * 患者リストを取り直したあと、患者フィルタの選択肢を作り直す。
 * 選んである患者はそのまま残す。中身が変わっていなければ触らない。
 */
function refreshViewPatientFilter() {
    const filterSelect = document.getElementById('filter-treatment-patient');
    if (!filterSelect) return;

    const names = filterByMyPatients(getPatients(), p => p.name).map(p => p.name);
    const shown = Array.prototype.slice.call(filterSelect.options, 1).map(option => option.value);
    if (names.length === shown.length && names.every((name, i) => name === shown[i])) return;

    const current = filterSelect.value;
    populateViewPatientFilter();

    if (current && current !== 'all') {
        // 選んであった患者が新しい一覧に無くても、選択は消さない
        const stillThere = Array.prototype.some.call(
            filterSelect.options, option => option.value === current);
        if (!stillThere) {
            const option = document.createElement('option');
            option.value = current;
            option.textContent = current;
            filterSelect.appendChild(option);
        }
        filterSelect.value = current;
    }
}

/**
 * 担当者フィルタの選択肢。担当者マスタのうち施術を行う人だけ。
 */
function populateViewStaffFilter() {
    const filterSelect = document.getElementById('filter-treatment-staff');
    if (!filterSelect) return;

    const previous = filterSelect.value;
    // 担当者マスタの「type」列は自由入力のため、'施術'を含む値が
    // 1件も無いとここが空になり、担当者フィルタが全く選べなくなる。
    // その場合は全担当者を出すフォールバックにする。
    let staff = getTreatmentStaff();
    if (!staff || staff.length === 0) {
        staff = getStaff();
    }

    filterSelect.innerHTML = '<option value="all">全て</option>' +
        staff.map(s => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('');

    const stillThere = staff.some(s => s.name === previous);
    filterSelect.value = stillThere ? previous : 'all';
}

// 記録閲覧は施術記録だけになったので、タブは無い。呼び出し側の互換のために残す
function showViewTab(tab) {
    currentViewTab = 'treatment';
}

async function loadTreatmentRecords() {
    const patient = document.getElementById('filter-treatment-patient').value;
    const staff = document.getElementById('filter-treatment-staff').value;
    const period = document.getElementById('filter-treatment-period').value;

    const dateRange = getDateRange(period);

    const filters = {
        patient: patient === 'all' ? '' : patient,
        startDate: dateRange.start,
        endDate: dateRange.end
    };

    try {
        showLoading('読み込み中...');
        const result = await getTreatmentRecords(filters);
        hideLoading();

        if (result.success && result.data) {
            displayTreatmentRecords(result.data, staff);
        } else {
            showError('データの取得に失敗しました');
        }
    } catch (error) {
        hideLoading();
        showError('データの取得に失敗しました');
    }
}

function displayTreatmentRecords(records, staffFilter) {
    const tbody = document.getElementById('treatment-records-body');
    tbody.innerHTML = '';

    // スタッフ用端末では自分が関わる患者の記録だけにする
    records = filterByMyPatients(records, r => r.patientName);

    if (staffFilter && staffFilter !== 'all') {
        records = records.filter(r => r.staff === staffFilter);
    }

    if (records.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align: center;">データがありません</td></tr>';
        return;
    }

    records.sort((a, b) => b.date.localeCompare(a.date));

    records.forEach(record => {
        // お休み・振替の行は、メモが空の施術記録と見分けがつくように
        // 日付のすぐ下に「お休み」の札を出し、メモ欄にも区分と理由を書く。
        // 日付は左端の列なので、表が横に流れても必ず見える。
        const isAbsent = record.status === TREATMENT_STATUS_ABSENT;

        const row = tbody.insertRow();
        const dateCell = row.insertCell(0);
        dateCell.textContent = record.date;
        row.insertCell(1).textContent = record.patientName;
        row.insertCell(2).textContent = record.staff;
        const memoCell = row.insertCell(3);

        if (!isAbsent) {
            memoCell.textContent = record.memo || '';
            return;
        }

        row.classList.add('record-absent');

        const badge = document.createElement('span');
        badge.className = 'record-absent-badge';
        badge.textContent = 'お休み';
        dateCell.appendChild(badge);

        const reason = document.createElement('span');
        reason.className = 'record-absent-reason';
        reason.textContent = record.absenceReason
            ? `${TREATMENT_STATUS_ABSENT}（${record.absenceReason}）`
            : TREATMENT_STATUS_ABSENT;
        memoCell.appendChild(reason);

        if (record.memo) {
            const memo = document.createElement('span');
            memo.className = 'record-absent-memo';
            memo.textContent = record.memo;
            memoCell.appendChild(memo);
        }
    });
}


function setupViewScreen() {
    document.getElementById('btn-load-treatment').addEventListener('click', loadTreatmentRecords);

    document.getElementById('btn-back-view').addEventListener('click', () => {
        showScreen('home');
    });

    populateViewPatientFilter();
    populateViewStaffFilter();
}

// =============================================
// 患者情報画面（患者メモ ＋ 他サービス利用予定）
//
// 患者メモ（既往歴・現在の症状・同居家族）は患者キャッシュに一緒に入っているので、
// 画面を開いた時点では通信しない。保存したときだけNotionへ書き戻す。
// =============================================

// 他サービス利用予定の取得を試したか（キャッシュが空でも取得は1回だけにする）
let servicePlanFetchTried = false;

/**
 * 他サービス利用予定のキャッシュが空なら1度だけ取りに行く。
 * 併記のための「あると嬉しい」データなので、失敗しても画面は出す。
 */
async function loadServicePlansIfEmpty(onLoaded) {
    if (servicePlanFetchTried) return;
    if (getServicePlans().length > 0) return;
    servicePlanFetchTried = true;

    try {
        await fetchServicePlansFromNotion();
        if (typeof onLoaded === 'function') onLoaded();
    } catch (error) {
        console.warn('Load service plans failed:', error);
    }
}

/**
 * 「デイサービス（午前）」「訪問看護（10:00〜11:00）」のような1行の表示にする
 */
function formatServicePlanLabel(plan) {
    const service = plan.service || 'その他';

    let when = plan.band || '';
    if (plan.startTime) {
        when = plan.endTime ? `${plan.startTime}〜${plan.endTime}` : plan.startTime;
    }

    return when ? `${service}（${when}）` : service;
}

/**
 * 訪問予定の患者が、その曜日に使っている他サービスを探す。
 * 予定の患者名は「越谷太郎 / 見本 次郎」のように連結されていることがあるので分解して見る。
 */
function findServicePlansForVisit(visitName, dayName) {
    const keys = splitScheduleNames(visitName).map(normalizePatientName).filter(Boolean);
    if (!keys.length) return [];

    return getServicePlans().filter(plan => {
        if (!plan || (plan.days || []).indexOf(dayName) === -1) return false;
        return (plan.patientNames || []).some(name => keys.indexOf(normalizePatientName(name)) !== -1);
    });
}

/**
 * その患者の他サービス利用予定。患者IDで引き、リレーションが解決できない分は名前で拾う。
 */
function getServicePlansForPatient(patient) {
    if (!patient) return [];

    const id = normalizeNotionId(patient.id);
    const key = normalizePatientName(patient.name);

    return getServicePlans().filter(plan =>
        (plan.patientIds || []).indexOf(id) !== -1 ||
        (plan.patientNames || []).some(name => normalizePatientName(name) === key)
    );
}

function initPatientInfoScreen() {
    populatePatientInfoSelect();
    populateServicePlanForm();
    togglePanel('service-plan-form', false);
    renderPatientInfo();

    // 他サービスがまだ無ければ取りに行き、取れたら描き直す
    loadServicePlansIfEmpty(renderPatientInfo);

    // 患者の追加や担当替えを拾うため、裏で患者データも取り直す。
    // 訪問予定と同じく、キャッシュがあると取りに行かない作りだった
    refreshPatientsInBackground();
}

/**
 * 画面を出したまま裏で患者データを取り直す。
 * 失敗したらキャッシュ表示のままにする（黙って諦める）。
 */
async function refreshPatientsInBackground() {
    if (!getNotionPatientDb()) return;

    try {
        await fetchPatientsFromNotion();
        populatePatientInfoSelect();
        renderPatientInfo();
    } catch (error) {
        console.warn('Background refresh of patients failed:', error);
    }
}

/**
 * 患者のプルダウン。スタッフ用端末では自分が関わる患者だけにする。
 */
function populatePatientInfoSelect() {
    const select = document.getElementById('patient-info-select');
    if (!select) return;

    const previous = select.value;
    const patients = filterByMyPatients(getPatients(), p => p.name);

    select.innerHTML = '<option value="">選択してください</option>' +
        patients.map(patient => {
            const id = escapeHtml(patient.id);
            const name = escapeHtml(patient.name);
            return `<option value="${id}">${name}</option>`;
        }).join('');

    // 開き直しても同じ患者が出るようにする
    const stillThere = patients.some(p => p.id === previous);
    select.value = stillThere ? previous : '';
}

/**
 * いま選ばれている患者（キャッシュの患者オブジェクト）
 */
function getSelectedPatientInfo() {
    const select = document.getElementById('patient-info-select');
    const id = select ? select.value : '';
    if (!id) return null;

    return getPatients().find(p => p.id === id) || null;
}

function renderPatientInfo() {
    const patient = getSelectedPatientInfo();

    toggleHidden('patient-info-body', !patient);
    if (!patient) return;

    document.getElementById('patient-info-history').value = patient.history || '';
    document.getElementById('patient-info-symptoms').value = patient.symptoms || '';
    document.getElementById('patient-info-family').value = patient.family || '';

    document.getElementById('patient-info-updated').textContent = patient.notesUpdated
        ? `最終更新：${patient.notesUpdated}`
        : 'まだ保存されていません';

    renderServicePlanList(patient);
}

function onPatientInfoSelectChange() {
    togglePanel('service-plan-form', false);
    renderPatientInfo();
}

function renderServicePlanList(patient) {
    const list = document.getElementById('service-plan-list');
    if (!list) return;

    const plans = getServicePlansForPatient(patient);

    if (plans.length === 0) {
        list.innerHTML = '<div class="schedule-empty">登録された他サービスはありません</div>';
        return;
    }

    list.innerHTML = plans.map(plan => {
        const detail = [];
        if (plan.office) detail.push(escapeHtml(plan.office));
        if ((plan.days || []).length) detail.push(escapeHtml(plan.days.join('・')));
        if (plan.frequency) detail.push(escapeHtml(plan.frequency));

        const noteHtml = plan.note
            ? `<span class="service-plan-note">${escapeHtml(plan.note)}</span>`
            : '';

        return `<div class="service-plan-card">
                    <div class="service-plan-card-head">
                        <span class="service-plan-title">${escapeHtml(formatServicePlanLabel(plan))}</span>
                        <button type="button" class="btn-remove-entry"
                            onclick="removeServicePlan('${escapeHtml(plan.id)}')" aria-label="削除">×</button>
                    </div>
                    <span class="service-plan-detail">${detail.join('　')}</span>
                    ${noteHtml}
                </div>`;
    }).join('');
}

/**
 * 患者メモ（既往歴・現在の症状・同居家族）をNotionへ書き戻す
 */
async function savePatientNotes() {
    const patient = getSelectedPatientInfo();

    if (!patient) {
        showError('患者を選んでください');
        return;
    }

    const notes = {
        history: document.getElementById('patient-info-history').value.trim(),
        symptoms: document.getElementById('patient-info-symptoms').value.trim(),
        family: document.getElementById('patient-info-family').value.trim()
    };

    try {
        showLoading('患者情報を保存中...');
        await updatePatientNotesInNotion(patient.id, notes);
        hideLoading();
        renderPatientInfo();
        showToast('患者情報を保存しました');
    } catch (error) {
        hideLoading();
        console.error('Save patient notes failed:', error);
        showError(error.message || '患者情報の保存に失敗しました');
    }
}

// === 他サービス利用予定の追加フォーム ===

/**
 * 選択肢を1度だけ流し込む（開くたびに作り直さない）
 */
function populateServicePlanForm() {
    const serviceSelect = document.getElementById('service-plan-service');
    const bandSelect = document.getElementById('service-plan-band');
    const frequencySelect = document.getElementById('service-plan-frequency');
    const daysBox = document.getElementById('service-plan-days');
    if (!serviceSelect || !bandSelect || !frequencySelect || !daysBox) return;

    const toOptions = (names) => '<option value="">選択してください</option>' +
        names.map(name => {
            const label = escapeHtml(name);
            return `<option value="${label}">${label}</option>`;
        }).join('');

    serviceSelect.innerHTML = toOptions(SERVICE_PLAN_TYPES);
    bandSelect.innerHTML = toOptions(SERVICE_PLAN_BANDS);
    frequencySelect.innerHTML = toOptions(SERVICE_PLAN_FREQUENCIES);
    daysBox.innerHTML = createCheckboxesHtml(SERVICE_PLAN_DAYS, 'service-plan-day', []);
}

/**
 * 「時刻指定」のときだけ開始・終了時刻を出す
 */
function onServicePlanBandChange() {
    const band = document.getElementById('service-plan-band').value;
    toggleHidden('service-plan-time-group', band !== SERVICE_PLAN_EXACT_BAND);
}

function clearServicePlanForm() {
    document.getElementById('service-plan-service').value = '';
    document.getElementById('service-plan-office').value = '';
    document.getElementById('service-plan-band').value = '';
    document.getElementById('service-plan-start').value = '';
    document.getElementById('service-plan-end').value = '';
    document.getElementById('service-plan-frequency').value = '';
    document.getElementById('service-plan-note').value = '';
    document.querySelectorAll('#service-plan-days .service-plan-day').forEach(input => {
        input.checked = false;
    });
    onServicePlanBandChange();
}

function showServicePlanForm() {
    if (!getSelectedPatientInfo()) {
        showError('先に患者を選んでください');
        return;
    }

    clearServicePlanForm();
    togglePanel('service-plan-form', true);
    document.getElementById('service-plan-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function saveServicePlan() {
    const patient = getSelectedPatientInfo();

    if (!patient) {
        showError('患者を選んでください');
        return;
    }

    const service = document.getElementById('service-plan-service').value;
    if (!service) {
        showError('サービス種別を選んでください');
        return;
    }

    const band = document.getElementById('service-plan-band').value;
    const days = Array.from(document.querySelectorAll('#service-plan-days .service-plan-day'))
        .filter(input => input.checked)
        .map(input => input.value);

    const plan = {
        patientId: patient.id,
        service: service,
        office: document.getElementById('service-plan-office').value.trim(),
        days: days,
        band: band,
        startTime: band === SERVICE_PLAN_EXACT_BAND
            ? document.getElementById('service-plan-start').value : '',
        endTime: band === SERVICE_PLAN_EXACT_BAND
            ? document.getElementById('service-plan-end').value : '',
        frequency: document.getElementById('service-plan-frequency').value,
        note: document.getElementById('service-plan-note').value.trim(),
        // スタッフ用端末では施術者名。オーナー端末は名前を持たないので「オーナー」と残す
        staff: getStaffName() || 'オーナー'
    };

    try {
        showLoading('他サービスを登録中...');
        await createServicePlanInNotion(plan);
        // 登録した分を含めて取り直す（IDや表示名はNotion側の値を正とする）
        await fetchServicePlansFromNotion();
        hideLoading();

        togglePanel('service-plan-form', false);
        renderPatientInfo();
        showToast('他サービスの予定を登録しました');
    } catch (error) {
        hideLoading();
        console.error('Save service plan failed:', error);
        showError(error.message || '他サービスの登録に失敗しました');
    }
}

async function removeServicePlan(planId) {
    if (!planId) return;
    if (!window.confirm('この他サービスの予定を削除しますか?')) return;

    try {
        showLoading('削除中...');
        await deleteServicePlanInNotion(planId);
        await fetchServicePlansFromNotion();
        hideLoading();

        renderPatientInfo();
        showToast('他サービスの予定を削除しました');
    } catch (error) {
        hideLoading();
        console.error('Delete service plan failed:', error);
        showError(error.message || '他サービスの削除に失敗しました');
    }
}

/**
 * 患者リストと他サービスを取り直す（「最新に更新」）
 */
async function refreshPatientInfo() {
    try {
        showLoading('患者情報を取得中...');
        await fetchPatientsFromNotion();
        await fetchServicePlansFromNotion();
        hideLoading();

        populatePatientInfoSelect();
        renderPatientInfo();
        showToast('患者情報を更新しました');
    } catch (error) {
        hideLoading();
        console.error('Refresh patient info failed:', error);
        showError('患者情報の取得に失敗しました');
    }
}

function setupPatientInfoScreen() {
    document.getElementById('patient-info-select').addEventListener('change', onPatientInfoSelectChange);
    document.getElementById('btn-save-patient-notes').addEventListener('click', savePatientNotes);
    document.getElementById('btn-show-service-form').addEventListener('click', showServicePlanForm);
    document.getElementById('service-plan-band').addEventListener('change', onServicePlanBandChange);
    document.getElementById('btn-save-service-plan').addEventListener('click', saveServicePlan);
    document.getElementById('btn-cancel-service-plan').addEventListener('click', () => {
        togglePanel('service-plan-form', false);
    });
    document.getElementById('btn-refresh-patient-info').addEventListener('click', refreshPatientInfo);
    document.getElementById('btn-back-patient-info').addEventListener('click', () => {
        showScreen('home');
    });
}

// =============================================
// 指示チェックリスト
//
// オーナーが「指示」画面で登録し、スタッフはホームを開いたときにカードで受け取る。
// 通知はしない（オーナーが見に行く形）。
// =============================================

// 「@全員」はここで施術者全員に展開する。シートには1人1行で入るので、
// 受け取る側には自分宛ての行しか渡らない。
const INSTRUCTION_ALL_TARGET = '全員';
const INSTRUCTION_DONE = '完了';

/**
 * 未完了の指示が先、その中では期限が近い順（期限なしは後ろ）。
 */
function sortInstructions(list) {
    return (list || []).slice().sort((a, b) => {
        const aDone = a.status === INSTRUCTION_DONE ? 1 : 0;
        const bDone = b.status === INSTRUCTION_DONE ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;

        // 期限が入っていないものは末尾へ
        const aDue = a.due || '9999-12-31';
        const bDue = b.due || '9999-12-31';
        if (aDue !== bDue) return aDue.localeCompare(bDue);

        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
}

/**
 * 「@長谷川 @小幡 同意書を…」から、宛先の名前と、@を取り除いた本文に分ける。
 * @全員 は施術者全員に展開する。知らない名前は宛先にせず、本文に残す。
 */
function parseInstructionMentions(text, knownNames) {
    const names = knownNames || [];
    const targets = [];

    const body = String(text || '').replace(/@([^\s@]+)/g, (matched, name) => {
        if (name === INSTRUCTION_ALL_TARGET) {
            names.forEach(n => { if (targets.indexOf(n) === -1) targets.push(n); });
            return '';
        }
        if (names.indexOf(name) !== -1) {
            if (targets.indexOf(name) === -1) targets.push(name);
            return '';
        }
        return matched;   // 施術者に居ない名前は宛先にしない
    });

    return { targets: targets, content: body.replace(/\s+/g, ' ').trim() };
}

/**
 * この端末で受け取るべき未完了の指示。1人1行なので自分宛てだけを見る
 */
function getMyPendingInstructions() {
    const me = getStaffName();
    if (!me) return [];

    return sortInstructions(getInstructionsCache().filter(item =>
        item && item.status !== INSTRUCTION_DONE && item.target === me
    ));
}

/**
 * 期限を「期限 8/20（明日）」のような短い表示にする。
 * 過ぎているものははっきり分かるようにする。
 */
function formatInstructionDue(due) {
    if (!due) return '';

    const today = getToday();
    if (due < today) return `期限 ${due}（過ぎています）`;
    if (due === today) return `期限 ${due}（今日）`;
    return `期限 ${due}`;
}

function initHomeScreen() {
    renderHomeInstructions();

    // スタッフ用端末だけ、ホームを開くたびに裏で取り直す（開いた瞬間はキャッシュで出す）
    if (isStaffDevice()) {
        refreshHomeInstructions();
    }
}

/**
 * ホームの指示カード（スタッフ用端末のみ）
 */
function renderHomeInstructions() {
    const box = document.getElementById('home-instructions');
    if (!box) return;

    if (!isStaffDevice()) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
    }

    const items = getMyPendingInstructions();
    box.classList.toggle('hidden', items.length === 0);

    if (items.length === 0) {
        box.innerHTML = '';
        return;
    }

    box.innerHTML = items.map(item => {
        const due = formatInstructionDue(item.due);
        const overdue = item.due && item.due < getToday() ? ' is-overdue' : '';
        const dueHtml = due ? `<span class="instruction-due${overdue}">${escapeHtml(due)}</span>` : '';

        return `<div class="instruction-card">
                    <div class="instruction-card-body">
                        <span class="instruction-content">${escapeHtml(item.content)}</span>
                        ${dueHtml}
                    </div>
                    <button type="button" class="btn btn-primary instruction-done-btn"
                        onclick="completeInstructionCard('${escapeHtml(item.id)}')">✓ 完了</button>
                </div>`;
    }).join('');
}

/**
 * スタッフ用端末で、自分宛て＋全員宛ての未完了を取り直す。
 * 電波が悪いときに何度も叱られないよう、失敗しても黙って諦める。
 */
async function refreshHomeInstructions() {
    try {
        await fetchInstructionsFromGas(getStaffName(), true);
        renderHomeInstructions();
    } catch (error) {
        console.warn('Load instructions failed:', error);
    }
}

/**
 * カードのチェック。完了を書き込んで、その場で消す。
 */
async function completeInstructionCard(id) {
    if (!id) return;

    try {
        showLoading('完了にしています...');
        await completeInstructionInGas(id, getStaffName());
        hideLoading();

        // 書き込めたらキャッシュ側も直して、通信を待たずに自分の画面から消す
        const me = getStaffName();
        const list = getInstructionsCache().map(item => {
            if (item && item.id === id && item.target === me) {
                item.status = INSTRUCTION_DONE;
                item.doneBy = me;
                item.doneAt = getToday();
            }
            return item;
        });
        saveInstructions(list);

        renderHomeInstructions();
        showToast('完了にしました');
    } catch (error) {
        hideLoading();
        console.error('Complete instruction failed:', error);
        showError(error.message || '指示の更新に失敗しました');
    }
}

// === 指示画面（オーナー用） ===

function initInstructionsScreen() {
    renderInstructionMentions();
    renderInstructionList();
    refreshInstructions();
}

/**
 * 宛先はスマホで打つと面倒なので、名前を押すと本文の先頭に @名前 が入るようにする。
 */
function renderInstructionMentions() {
    const box = document.getElementById('instruction-mentions');
    if (!box) return;

    const names = [INSTRUCTION_ALL_TARGET].concat(getTreatmentStaffNamesForConfig());

    box.innerHTML = names.map(name =>
        `<button type="button" class="instruction-mention"
            onclick="insertInstructionMention('${escapeHtml(name)}')">@${escapeHtml(name)}</button>`
    ).join('');
}

function insertInstructionMention(name) {
    const box = document.getElementById('instruction-content');
    if (!box || !name) return;

    const mention = `@${name}`;
    if (box.value.indexOf(mention) === -1) {
        box.value = box.value ? `${mention} ${box.value}` : `${mention} `;
    }
    box.focus();
}

/**
 * 同じIDの行（＝同じ指示を複数人に送ったもの）を1つにまとめる。
 * 並び順は未完了が先、その中では期限が近い順。
 */
function groupInstructionsById(list) {
    const order = [];
    const byId = {};

    sortInstructions(list).forEach(item => {
        if (!item || !item.id) return;
        if (!byId[item.id]) {
            byId[item.id] = { id: item.id, rows: [] };
            order.push(item.id);
        }
        byId[item.id].rows.push(item);
    });

    return order.map(id => byId[id]);
}

function renderInstructionList() {
    const list = document.getElementById('instruction-list');
    if (!list) return;

    // 複数人に送った指示は同じIDの行が人数ぶんある。1枚のカードにまとめて出す
    const groups = groupInstructionsById(getInstructionsCache());

    if (groups.length === 0) {
        list.innerHTML = '<div class="schedule-empty">まだ指示はありません</div>';
        return;
    }

    list.innerHTML = groups.map(group => {
        const done = group.rows.every(row => row.status === INSTRUCTION_DONE);
        const doneClass = done ? ' is-done' : '';
        const head = group.rows[0];

        const meta = [];
        if (head.due) meta.push(formatInstructionDue(head.due));
        if (head.createdAt) meta.push(`作成 ${head.createdAt}`);

        // 誰が済んで誰が残っているかを名前ごとに出す
        const chips = group.rows.map(row => {
            const rowDone = row.status === INSTRUCTION_DONE;
            return `<span class="instruction-person${rowDone ? ' is-done' : ''}">${
                escapeHtml(row.target)}${rowDone ? ' ✓' : ''}</span>`;
        }).join('');

        const doneCount = group.rows.filter(row => row.status === INSTRUCTION_DONE).length;
        const statusText = `${doneCount}/${group.rows.length} 完了`;

        return `<div class="instruction-card${doneClass}">
                    <div class="instruction-card-body">
                        <span class="instruction-content">${escapeHtml(head.content)}</span>
                        <span class="instruction-people">${chips}</span>
                        ${meta.length ? `<span class="instruction-meta">${escapeHtml(meta.join('　'))}</span>` : ''}
                    </div>
                    <span class="instruction-status${doneClass}">${escapeHtml(statusText)}</span>
                </div>`;
    }).join('');
}

/**
 * 全員宛ての指示をオーナーが閉じる（全員がチェックしたとき、または不要になったとき）
 */
async function refreshInstructions() {
    try {
        // オーナーは全員分（完了済みも含めて）見る
        await fetchInstructionsFromGas('', false);
        renderInstructionList();
    } catch (error) {
        console.error('Load instructions failed:', error);
        showError('指示の取得に失敗しました');
    }
}

async function createInstruction() {
    const raw = document.getElementById('instruction-content').value;
    const due = document.getElementById('instruction-due').value;

    const parsed = parseInstructionMentions(raw, getTreatmentStaffNamesForConfig());

    if (parsed.targets.length === 0) {
        showError('宛先が入っていません。@長谷川 のように先頭に名前を書いてください');
        return;
    }
    if (!parsed.content) {
        showError('指示の内容を入力してください');
        return;
    }

    try {
        showLoading('指示を登録中...');
        await saveInstructionToGas({
            targets: parsed.targets,
            content: parsed.content,
            due: due
        });
        await fetchInstructionsFromGas('', false);
        hideLoading();

        document.getElementById('instruction-content').value = '';
        document.getElementById('instruction-due').value = '';
        renderInstructionList();
        showToast(`${parsed.targets.join('・')} に送りました`);
    } catch (error) {
        hideLoading();
        console.error('Save instruction failed:', error);
        showError(error.message || '指示の登録に失敗しました');
    }
}

function setupInstructionsScreen() {
    document.getElementById('btn-save-instruction').addEventListener('click', createInstruction);
    document.getElementById('btn-refresh-instructions').addEventListener('click', refreshInstructions);
    document.getElementById('btn-back-instructions').addEventListener('click', () => {
        showScreen('home');
    });
}

// =============================================
// 設定画面
// =============================================

function initSettingsScreen() {
    document.getElementById('setting-notion-api-key').value = getNotionApiKey();
    document.getElementById('setting-notion-patient-db').value = getNotionPatientDb();
    document.getElementById('setting-notion-visit-plan-db').value = getNotionVisitPlanDb();
    document.getElementById('setting-notion-care-manager-db').value = getNotionCareManagerDb();
    document.getElementById('setting-gas-spreadsheet-url').value = getGasSpreadsheetUrl();
    document.getElementById('setting-gas-api-url').value = getGasApiUrl();
    document.getElementById('setting-gas-schedule-url').value = getGasScheduleUrl();
    document.getElementById('setting-app-token').value = getAppToken();
    populateRoleSettings();
    applyRoleToUi();
    updateSyncBadge();
}

/**
 * 「この端末の役割」の選択と施術者名プルダウンを今の設定に合わせる。
 * 施術者名は担当者マスタ（getStaff）から出す。
 */
/**
 * 設定コードを配る相手の候補。担当者マスタの名前を並べる。
 * 訪問予定に出てくる施術者を先に出す（実際に配る相手はほぼこちらのため）。
 */
function getTreatmentStaffNamesForConfig() {
    const fromMaster = getStaff().map(s => s && s.name).filter(Boolean);
    const fromPlans = getScheduleStaffList(getVisitPlans() || []);
    const ordered = fromPlans.slice();
    fromMaster.forEach(name => {
        if (ordered.indexOf(name) === -1) ordered.push(name);
    });
    return ordered;
}

function populateRoleSettings() {
    const roleSelect = document.getElementById('setting-role');
    const nameSelect = document.getElementById('setting-staff-name');
    if (!roleSelect || !nameSelect) return;

    roleSelect.value = getRole();

    const current = getStaffName();
    const names = getStaff().map(s => s && s.name).filter(Boolean);
    // マスタから消えた人が設定されている場合も、選択が飛ばないように残す
    if (current && names.indexOf(current) === -1) names.push(current);

    nameSelect.innerHTML = '<option value="">選択してください</option>' +
        names.map(name => {
            const label = escapeHtml(name);
            return `<option value="${label}">${label}</option>`;
        }).join('');
    nameSelect.value = current;

    toggleHidden('setting-staff-name-group', roleSelect.value !== ROLE_STAFF);
}

/**
 * 役割を切り替えたときに施術者名の欄を出し入れする（保存はまだしない）
 */
function onRoleSelectChange() {
    const roleSelect = document.getElementById('setting-role');
    toggleHidden('setting-staff-name-group', roleSelect.value !== ROLE_STAFF);
}

/**
 * 役割の保存。スタッフ用として配られた端末では何もしない。
 * 保存してよければ true、入力が足りない・取り消された場合は false を返す。
 */
function saveRoleSetting() {
    if (!isRoleEditable()) return true;

    const role = document.getElementById('setting-role').value;
    const staffName = document.getElementById('setting-staff-name').value;

    if (role === ROLE_STAFF && !staffName) {
        showError('スタッフ用にするには施術者名を選んでください');
        return false;
    }

    if (role === ROLE_STAFF && !isStaffDevice()) {
        const message = `この端末を「${staffName}」のスタッフ用にします。\n`
            + '他の施術者の予定・担当外の患者・宛名ラベルは表示されなくなります。\n'
            + 'よろしいですか？';
        if (!window.confirm(message)) return false;
    }

    saveRole(role);
    saveStaffName(role === ROLE_STAFF ? staffName : '');
    // 手元で切り替えただけの端末は後から戻せるようにしておく
    // （スタッフ用の設定コードを読み込んだ端末は戻せない）
    saveRoleLocked(false);
    return true;
}

function saveSettings() {
    const notionApiKey = document.getElementById('setting-notion-api-key').value;
    const notionPatientDb = document.getElementById('setting-notion-patient-db').value;
    const notionVisitPlanDb = document.getElementById('setting-notion-visit-plan-db').value.trim();
    const notionCareManagerDb = document.getElementById('setting-notion-care-manager-db').value;
    const gasSpreadsheetUrl = document.getElementById('setting-gas-spreadsheet-url').value;
    const gasApiUrl = document.getElementById('setting-gas-api-url').value;
    const gasScheduleUrl = document.getElementById('setting-gas-schedule-url').value;
    const appToken = document.getElementById('setting-app-token').value;

    // 役割の保存は他の設定より先に確認する（取り消されたら何も保存しない）
    if (!saveRoleSetting()) return;

    saveNotionApiKey(notionApiKey);
    saveNotionPatientDb(notionPatientDb);
    saveNotionVisitPlanDb(notionVisitPlanDb);
    saveNotionCareManagerDb(notionCareManagerDb);
    saveGasSpreadsheetUrl(gasSpreadsheetUrl);
    saveGasApiUrl(gasApiUrl);
    saveGasScheduleUrl(gasScheduleUrl);
    saveAppToken(appToken);

    // 役割が変わっていれば画面の出し分けをその場で反映する
    applyRoleToUi();
    populateRoleSettings();

    showToast('設定を保存しました');
}

function changePassword() {
    const newPassword = prompt('新しいパスワードを入力してください:');

    if (newPassword === null || newPassword === '') {
        return;
    }

    savePassword(newPassword);
    showToast('パスワードを変更しました');
}

async function testGas() {
    // 保存前でも試せるよう、入力欄の値をそのまま使う
    const url = document.getElementById('setting-gas-api-url').value.trim();

    if (!url) {
        showError('Apps Script URLを入力してください');
        return;
    }

    try {
        showLoading('接続テスト中...');
        const result = await testGasConnection(url);
        hideLoading();

        if (result && result.success) {
            showToast('接続成功しました');
        } else {
            const msg = result && result.error ? result.error : '不明なエラー';
            const time = new Date().toLocaleTimeString();
            showError(`[${time}] 失敗: ${msg}`);
        }
    } catch (error) {
        hideLoading();
        const time = new Date().toLocaleTimeString();
        showError(`[${time}] エラー: ${error.message}`);
    }
}

async function testNotion() {
    try {
        showLoading('接続テスト中...');
        const success = await testNotionConnection();
        hideLoading();

        if (success) {
            showToast('接続成功しました');
        } else {
            showError('接続に失敗しました');
        }
    } catch (error) {
        hideLoading();
        showError('接続に失敗しました');
    }
}

async function reloadPatients() {
    const failed = [];

    showLoading('データ再取得中...');

    // 担当者マスタ（スタッフを追加してもここで取り直さないと反映されない）
    try {
        await fetchStaffFromGas();
    } catch (e) {
        console.warn('Staff reload failed:', e);
        failed.push('担当者');
    }

    // 患者リスト（Notion）
    try {
        await fetchPatientsFromNotion();
    } catch (e) {
        console.warn('Patient reload failed:', e);
        failed.push('患者リスト');
    }

    // 訪問予定（患者リレーションを名前に直すため、患者リストの後に取得する）
    try {
        if (getNotionVisitPlanDb()) {
            await fetchVisitPlansFromNotion();
        } else {
            await fetchSchedulesFromGas();
        }
    } catch (e) {
        console.warn('Schedule reload failed:', e);
        failed.push('訪問予定');
    }

    // 他サービス利用予定（患者リレーションを名前に直すため、患者リストの後に取得する）
    try {
        await fetchServicePlansFromNotion();
    } catch (e) {
        console.warn('Service plan reload failed:', e);
        failed.push('他サービス');
    }

    hideLoading();

    if (failed.length === 0) {
        showToast('各種データを更新しました');
    } else {
        showError(`${failed.join('・')}の取得に失敗しました`);
    }
}

// === 設定の共有 ===

function togglePanel(id, show) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !show);
}

/**
 * 今の設定をパスワード付きのコードにする
 */
async function exportConfig() {
    if (!getGasApiUrl()) {
        showError('先に設定を保存してください');
        return;
    }

    // 誰に渡すコードかをここで決める。
    // こうしないと「スタッフの端末を借りて、その場で役割を切り替える」手作業が毎回要る。
    const staffNames = getTreatmentStaffNamesForConfig();
    const menu = ['0: 自分用（オーナー）']
        .concat(staffNames.map((n, i) => `${i + 1}: ${n}さん用（スタッフ）`))
        .join('\n');
    const picked = prompt(`誰に渡す設定コードですか。番号を入れてください。\n\n${menu}`, '0');
    if (picked === null) return;

    const idx = Number(String(picked).trim());
    if (!Number.isInteger(idx) || idx < 0 || idx > staffNames.length) {
        showError('番号が正しくありません');
        return;
    }
    const targetRole = idx === 0 ? ROLE_OWNER : ROLE_STAFF;
    const targetStaff = idx === 0 ? '' : staffNames[idx - 1];

    const password = prompt('設定コードを開くためのパスワードを決めてください:');
    if (password === null || password === '') return;

    const confirmation = prompt('確認のため、もう一度同じパスワードを入力してください:');
    if (confirmation !== password) {
        showError('パスワードが一致しません');
        return;
    }

    try {
        showLoading('設定コードを作成中...');
        // 自分の役割ではなく、渡す相手の役割を埋め込む
        const bundle = collectShareableSettings();
        bundle.role = targetRole;
        bundle.staffName = targetStaff;
        const code = await encodeConfigBundle(bundle, password);
        hideLoading();

        showToast(targetRole === ROLE_STAFF
            ? `${targetStaff}さん用の設定コードを作りました`
            : 'オーナー用の設定コードを作りました');

        document.getElementById('config-export-code').value = code;
        togglePanel('config-export-panel', true);
        togglePanel('config-import-panel', false);
        showToast('設定コードを作成しました', 3000);
    } catch (error) {
        hideLoading();
        console.error('Export config failed:', error);
        showError(error.message || '設定コードの作成に失敗しました');
    }
}

async function copyToClipboard(text, message) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(message);
    } catch (e) {
        // クリップボードが使えない場合は選択状態にして手動コピーしてもらう
        const area = document.getElementById('config-export-code');
        area.focus();
        area.select();
        showToast('コピーできませんでした。長押しでコピーしてください', 4000);
    }
}

function copyConfigCode() {
    const code = document.getElementById('config-export-code').value;
    if (code) copyToClipboard(code, 'コードをコピーしました');
}

function copyConfigLink() {
    const code = document.getElementById('config-export-code').value;
    if (code) copyToClipboard(buildConfigShareLink(code), 'リンクをコピーしました');
}

/**
 * 受け取ったコードから設定を反映する
 */
async function applyConfigCode() {
    const code = document.getElementById('config-import-code').value.trim();
    const password = document.getElementById('config-import-password').value;

    if (!code) {
        showError('設定コードを貼り付けてください');
        return;
    }
    if (!password) {
        showError('パスワードを入力してください');
        return;
    }

    try {
        showLoading('設定を読み込み中...');
        const settings = await decodeConfigBundle(code, password);
        applyShareableSettings(settings);
        hideLoading();

        document.getElementById('config-import-code').value = '';
        document.getElementById('config-import-password').value = '';
        togglePanel('config-import-panel', false);

        initSettingsScreen();
        showToast('設定を読み込みました', 3000);

        // 反映した設定で各種データを取り直す
        await reloadPatients();
    } catch (error) {
        hideLoading();
        console.error('Apply config failed:', error);
        showError(error.message || '設定の読み込みに失敗しました');
    }
}

/**
 * リンク経由で開かれた場合、読み込み欄にコードを入れて設定画面を出す
 */
function handleSharedConfigLink() {
    const code = takeConfigCodeFromUrl();
    if (!code) return;

    showScreen('settings');
    document.getElementById('config-import-code').value = code;
    togglePanel('config-import-panel', true);
    document.getElementById('config-import-panel').scrollIntoView({ behavior: 'smooth' });
    showToast('パスワードを入力して設定を読み込んでください', 5000);
}

function clearCacheData() {
    if (window.confirm('キャッシュをクリアしますか?')) {
        clearCache();
    }
}

function resetAllData() {
    const pendingCount = getOfflineQueueCount();
    let message = '全データをリセットしますか?\nこの操作は取り消せません。';

    if (pendingCount > 0) {
        message = `⚠️ 未送信の記録が${pendingCount}件あります。\n全データをリセットすると、これらの記録は完全に失われます。\n\n本当にリセットしますか?`;
    }

    if (window.confirm(message)) {
        clearAllStorage();
        showToast('全データをリセットしました');
        setTimeout(() => {
            location.reload();
        }, 1000);
    }
}

function setupSettingsScreen() {
    document.getElementById('btn-save-settings').addEventListener('click', saveSettings);
    document.getElementById('btn-change-password').addEventListener('click', changePassword);
    document.getElementById('btn-test-gas').addEventListener('click', testGas);
    document.getElementById('btn-test-notion').addEventListener('click', testNotion);
    document.getElementById('btn-reload-patients').addEventListener('click', reloadPatients);
    document.getElementById('btn-clear-cache').addEventListener('click', clearCacheData);
    document.getElementById('btn-reset-all').addEventListener('click', resetAllData);
    document.getElementById('btn-settings-sync-now').addEventListener('click', manualSyncNow);
    document.getElementById('setting-role').addEventListener('change', onRoleSelectChange);
    document.getElementById('btn-export-config').addEventListener('click', exportConfig);
    document.getElementById('btn-copy-config-code').addEventListener('click', copyConfigCode);
    document.getElementById('btn-copy-config-link').addEventListener('click', copyConfigLink);
    document.getElementById('btn-apply-config').addEventListener('click', applyConfigCode);
    document.getElementById('btn-show-import-config').addEventListener('click', () => {
        const panel = document.getElementById('config-import-panel');
        const willShow = panel.classList.contains('hidden');
        togglePanel('config-import-panel', willShow);
        togglePanel('config-export-panel', false);
    });
    document.getElementById('btn-back-settings').addEventListener('click', () => {
        showScreen('home');
    });
}

// === 初期化 ===

function initUI() {
    setupHomeScreen();
    setupTreatmentScreen();
    setupScheduleScreen();
    setupPatientInfoScreen();
    setupInstructionsScreen();
    setupLabelScreen();
    setupViewScreen();
    setupSettingsScreen();
    setupHomeButtons();

    // 役割による表示の出し分け（未設定の端末はオーナー扱いなので今まで通り）
    applyRoleToUi();
}

/**
 * 各画面のヘッダーに「ホームへ」ボタンを差し込む。
 * 下部の「戻る」まで届かない長い画面（記録閲覧・訪問スケジュール等）でも
 * スクロールせずにホームへ戻れるようにする。ヘッダー自体は上部に固定表示する。
 */
function setupHomeButtons() {
    document.querySelectorAll('.screen-header').forEach(header => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-home-header';
        btn.setAttribute('aria-label', 'ホームへ戻る');
        btn.textContent = '🏠 ホーム';
        btn.addEventListener('click', () => showScreen('home'));
        header.appendChild(btn);
    });
}
