// ZØX小本 · 表格接收器（整份贴进这份表格的「扩展程序 → Apps Script」）
// App 通过它把资料写进表格、从表格读回来。
// 第一次设定：把下面引号里的内容换成 6 位数密码，选 setPin 运行一次。之后不用再跑。
function setPin() {
  PropertiesService.getScriptProperties().setProperty('PIN', '请改成你的6位数');
}

var SHEET_ID = '17iKwIKJPN5V9iLajnbUzKBpFqosLcHenXoOAcFGKwg4';
function sh_(name) { return SpreadsheetApp.openById(SHEET_ID).getSheetByName(name); }

function doPost(e) {
  try {
    var b = JSON.parse(e.postData.contents);
    var pin = PropertiesService.getScriptProperties().getProperty('PIN');
    if (!pin || String(b.pin) !== pin) return json_({ ok: false, error: '密码错误' });
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      switch (b.action) {
        case 'ping':      return json_({ ok: true });
        case 'load':      return json_(loadAll_());                      // 一次读回全部资料
        case 'add':       return json_(append_('流水', b.rows, ['date', 'account', 'category', 'amount', 'note', 'id', 'void'], 6));
        case 'void':      return json_(setById_('流水', 6, b.id, 7, true));
        case 'jarMove':   return json_(append_('存取记录', b.rows, ['date', 'jarId', 'jarName', 'amount', 'action', 'reason', 'id'], 7));
        case 'jarSave':   return json_(saveJar_(b.jar));                 // 开新罐 / 修改罐子
        case 'jarRenew':  return json_(renewJar_(b.jarId, b.newJar));    // 换新罐：旧罐标记已完成，开同名新罐
        case 'salary':    return json_(saveSalary_(b.month, b.rows));    // 整个月的工资分配一次存
        case 'setting':   return json_(setById_('设置', 1, b.key, 2, b.value));
      }
      return json_({ ok: false, error: '未知操作' });
    } finally { lock.releaseLock(); }
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

// 读某一页（不含表头），每行转成物件
// 最后一笔资料的行号：只看第一栏（勾选框的 FALSE 不算）
function lastRow_(s) {
  var top = s.getLastRow(); if (top < 2) return 1;
  var col = s.getRange(1, 1, top, 1).getValues();
  for (var i = col.length - 1; i >= 1; i--) if (col[i][0] !== '') return i + 1;
  return 1;
}

function rows_(name, keys) {
  var s = sh_(name), last = lastRow_(s);
  if (last < 2) return [];
  var tz = Session.getScriptTimeZone();
  return s.getRange(2, 1, last - 1, keys.length).getValues()
    .filter(function (r) { return r[0] !== ''; })
    .map(function (r) {
      var o = {};
      keys.forEach(function (k, i) { o[k] = r[i] instanceof Date ? Utilities.formatDate(r[i], tz, 'yyyy-MM-dd') : r[i]; });
      return o;
    });
}

function loadAll_() {
  var set = {};
  rows_('设置', ['key', 'value']).forEach(function (r) { set[r.key] = r.value; });
  return {
    ok: true,
    records: rows_('流水', ['date', 'account', 'category', 'amount', 'note', 'id', 'void']),
    jars: rows_('存钱罐', ['id', 'name', 'goal', 'saved', 'due', 'fixed', 'who', 'status', 'opened']),
    jarMoves: rows_('存取记录', ['date', 'jarId', 'jarName', 'amount', 'action', 'reason', 'id']),
    salary: rows_('工资', ['month', 'item', 'amount', 'paid', 'note', 'id']),
    settings: set,
    summary: rows_('总览', ['key', 'value'])
  };
}

// 新增多行；同一个记录编号不会写两次（离线重传也安全）
function append_(name, rows, keys, idCol) {
  var s = sh_(name), last = lastRow_(s), seen = {};
  if (last > 1) s.getRange(2, idCol, last - 1, 1).getValues().forEach(function (r) { seen[r[0]] = true; });
  var out = (rows || []).filter(function (r) { return !(r.id && seen[r.id]); })
    .map(function (r) { return keys.map(function (k) { return r[k] === undefined ? '' : r[k]; }); });
  if (out.length) s.getRange(last + 1, 1, out.length, keys.length).setValues(out);
  return { ok: true, written: out.length };
}

function findRow_(s, idCol, id) {
  var last = lastRow_(s); if (last < 2) return -1;
  var ids = s.getRange(2, idCol, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function setById_(name, idCol, id, col, value) {
  var s = sh_(name), row = findRow_(s, idCol, id);
  if (row < 0) { if (name !== '设置') return { ok: false, error: '找不到 ' + id }; row = lastRow_(s) + 1; s.getRange(row, 1).setValue(id); }
  s.getRange(row, col).setValue(value);
  return { ok: true };
}

// 存钱罐：已存金额由公式从「存取记录」加总
function saveJar_(j) {
  var s = sh_('存钱罐'), row = findRow_(s, 1, j.id);
  if (row < 0) row = lastRow_(s) + 1;
  s.getRange(row, 1, 1, 9).setValues([[j.id, j.name, j.goal || '', '=SUMIFS(存取记录!D:D,存取记录!B:B,A' + row + ')',
    j.due || '', j.fixed || '', j.who || '', j.status || '进行中', j.opened || '']]);
  return { ok: true };
}

function renewJar_(oldId, nj) {
  var s = sh_('存钱罐'), row = findRow_(s, 1, oldId);
  if (row < 0) return { ok: false, error: '找不到存钱罐' };
  s.getRange(row, 8).setValue('已完成');
  return saveJar_(nj);
}

// 工资：先删掉这个月的旧资料，再整个月写入
function saveSalary_(month, rows) {
  var s = sh_('工资'), last = lastRow_(s);
  for (var r = last; r >= 2; r--) {
    var v = s.getRange(r, 1).getValue();
    var m = v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM') : String(v);
    if (m === month) s.deleteRow(r);
  }
  var out = (rows || []).map(function (x) { return [month, x.item, x.amount, !!x.paid, x.note || '', x.id || '']; });
  if (out.length) s.getRange(lastRow_(s) + 1, 1, out.length, 6).setValues(out);
  return { ok: true, written: out.length };
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ===== 每晚 9 点邮件提醒 =====
// 第一次设定：选 setupRemind 运行一次（会要邮件权限，按允许）。之后每天自动检查。
// 想关掉：选 stopRemind 运行一次。
var APP_URL = 'https://ted0510.github.io/zox-xiaoben/#add';
function setupRemind() {
  stopRemind();
  ScriptApp.newTrigger('nightlyRemind').timeBased().everyDays(1).atHour(21).inTimezone('Asia/Kuala_Lumpur').create();
}
function stopRemind() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'nightlyRemind') ScriptApp.deleteTrigger(t); });
}
function nightlyRemind() {
  var today = Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd');
  var done = rows_('流水', ['date', 'account', 'category', 'amount', 'note', 'id', 'void']).some(function (r) { return r.date === today; })
    || rows_('存取记录', ['date']).some(function (r) { return r.date === today; });
  if (done) return;                                   // 今天记过了，不打扰
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: '🚪 Any 在等你记账～',
    htmlBody: '<div style="font-family:sans-serif;font-size:16px;line-height:1.6">' +
      '今天还没记账哦！花一分钟记一笔，连续记账的 🔥 才不会断～<br><br>' +
      '<a href="' + APP_URL + '" style="display:inline-block;background:#FF8A3D;color:#fff;padding:12px 22px;border-radius:14px;text-decoration:none;font-weight:bold">马上记一笔 ✏️</a>' +
      '<br><br><small style="color:#888">ZØX小本 · 不想收到的话，在 Apps Script 运行 stopRemind</small></div>'
  });
}
