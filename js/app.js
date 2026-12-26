/*
 * 仁義教會出席管理 V0.1
 * 純 HTML5 + 原生 JavaScript（無框架、無建置工具）
 * 資料以 localStorage 保存於此瀏覽器；正式多人版本需改接後端 API。
 */
(function () {
  'use strict';

  // 正式資料使用新的儲存鍵；舊的測試資料（church-attendance-v01-data）不會被讀取，也不會被刪除
  var STORAGE_KEY = 'church-attendance-data';
  var ADMIN_KEY = 'church-attendance-admin';       // 目前登入的管理員
  var ADMINS_KEY = 'church-attendance-admins';     // 此裝置登入過的管理員名單

  function pad2(n) { return String(n).padStart(2, '0'); }
  function pad3(n) { return String(n).padStart(3, '0'); }

  var now = new Date();
  // 使用本地日期；toISOString() 是 UTC，台灣時間 00:00–08:00 會少一天
  var today = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());

  var STATUS_CYCLE = ['unmarked', 'present', 'late', 'absent', 'leave'];
  var STATUS_FILTERS = [
    ['all', '全部'], ['unmarked', '未點名'], ['present', '出席'],
    ['late', '遲到'], ['absent', '缺席'], ['leave', '請假']
  ];
  var NAV = [
    { id: 'dashboard', label: '總覽', icon: 'church' },
    { id: 'members', label: '會友管理', icon: 'people' },
    { id: 'groups', label: '團契／小組', icon: 'bible' },
    { id: 'events', label: '聚會管理', icon: 'calendar' },
    { id: 'attendance', label: '出席點名', icon: 'bell' },
    { id: 'checkin', label: 'QR 報到', icon: 'qr' },
    { id: 'statistics', label: '統計報表', icon: 'candles' }
  ];

  /* ---------- 資料 ---------- */

  // 由 js/seed-data.js 的正式名冊與 2026-12-20 出席紀錄建立初始資料
  function makeInitialData() {
    var members = [];
    var groups = [];
    var records = {};
    ROSTER_SEED.zones.forEach(function (zone) {
      groups.push({ id: groups.length + 1, name: zone.group, leader: '', description: zone.description || '' });
      zone.families.forEach(function (family) {
        family[1].forEach(function (raw) {
          var present = /✓$/.test(raw);
          var id = members.length + 1;
          members.push({
            id: id,
            code: 'M' + pad3(id),
            name: raw.replace(/✓$/, '').trim(),
            token: QR.newToken(),
            phone: '',
            status: 'active',
            groups: [zone.group],
            family: family[0]
          });
          records[id] = { status: present ? 'present' : 'absent' };
        });
      });
    });
    var attendance = {};
    attendance[1] = records;
    return {
      createdAt: new Date().toISOString(),
      members: members,
      groups: groups,
      events: [Object.assign({ id: 1 }, ROSTER_SEED.event)],
      attendance: attendance
    };
  }

  // 聚會的「日期・時間・對象」說明文字（沒有填時間就略過）
  function eventMeta(e) {
    return [e.date, e.start, e.group].filter(Boolean).map(esc).join('・');
  }

  function normalize(d) {
    d.members = Array.isArray(d.members) ? d.members : [];
    d.groups = Array.isArray(d.groups) ? d.groups : [];
    d.events = Array.isArray(d.events) ? d.events : [];
    if (!d.attendance || typeof d.attendance !== 'object') d.attendance = {};
    // 舊資料沒有 QR 識別代碼的會友，自動補上
    d.members.forEach(function (m) { if (!m.token) m.token = QR.newToken(); });
    return d;
  }

  function loadData() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      return normalize(saved ? JSON.parse(saved) : makeInitialData());
    } catch (e) {
      return normalize(makeInitialData());
    }
  }

  var data = loadData();

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      showNotice('無法儲存資料，請檢查瀏覽器儲存空間');
    }
  }

  // 立即存檔：初始名冊與自動補上的 QR 識別代碼都是隨機產生的，若不存下來，每次重新整理代碼都會變，QR Code 就會失效
  save();

  var state = {
    view: 'dashboard',
    memberSearch: '',
    memberStatus: 'all',
    selectedEventId: data.events.length ? data.events[0].id : null,
    attSearch: '',
    attGroup: 'all',
    attFilter: 'all',
    editingMemberId: null,
    checkinEventId: null,
    scanBusy: false
  };

  /* ---------- 管理員 ---------- */

  function readJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
  }

  var admin = localStorage.getItem(ADMIN_KEY) || '';
  var scanner = null;

  /* ---------- 工具函式 ---------- */

  function esc(v) {
    return String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function $(id) { return document.getElementById(id); }

  function activeMembers() {
    return data.members.filter(function (m) { return m.status === 'active'; });
  }

  function rosterFor(event) {
    if (!event) return [];
    if (event.group === '全教會') return activeMembers();
    return activeMembers().filter(function (m) { return m.groups.indexOf(event.group) !== -1; });
  }

  function currentEvent() {
    var id = Number(state.selectedEventId);
    return data.events.find(function (e) { return e.id === id; });
  }

  function recordsFor(eventId) {
    return data.attendance[eventId] || {};
  }

  function statusOf(eventId, memberId) {
    var rec = recordsFor(eventId)[memberId];
    return (rec && rec.status) || 'unmarked';
  }

  function ensureRecords(eventId) {
    if (!data.attendance[eventId]) data.attendance[eventId] = {};
    return data.attendance[eventId];
  }

  function setStatus(memberId, status) {
    var ev = currentEvent();
    if (!ev) return;
    var recs = ensureRecords(ev.id);
    recs[memberId] = Object.assign({}, recs[memberId] || {}, { status: status });
    save();
  }

  function statusLabel(status) {
    return ({ present: '出席', late: '遲到', absent: '缺席', leave: '請假', unmarked: '未點名' })[status] || '未點名';
  }

  // 格子上只顯示「出席」或「未點名」；遲到、缺席、請假仍顯示原字樣
  function tileStatusLabel(status) {
    if (status === 'present') return '出席';
    if (status === 'unmarked') return '未點名';
    return statusLabel(status);
  }

  function eventStatusLabel(status) {
    return ({ planned: '預定', open: '點名中', completed: '已完成', cancelled: '已取消' })[status] || status;
  }

  function dashboardRate() {
    var total = 0, attended = 0;
    data.events.filter(function (e) { return e.status === 'completed'; }).forEach(function (e) {
      var recs = recordsFor(e.id);
      rosterFor(e).forEach(function (m) {
        var st = (recs[m.id] || {}).status;
        if (st === 'leave') return;
        total++;
        if (st === 'present' || st === 'late') attended++;
      });
    });
    return total ? Math.round(attended / total * 100) : 0;
  }

  function showNotice(message) {
    var el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(showNotice.timer);
    showNotice.timer = setTimeout(function () { el.hidden = true; }, 2600);
  }

  function download(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 0);
  }

  /* ---------- 導覽列 ---------- */

  function renderNav() {
    $('nav').innerHTML = NAV.map(function (item) {
      var active = state.view === item.id ? ' active' : '';
      return '<button class="nav-item' + active + '" data-action="nav" data-view="' + item.id + '">' +
        '<span class="nav-icon">' + ICONS[item.icon] + '</span><span>' + esc(item.label) + '</span></button>';
    }).join('');
    var current = NAV.find(function (n) { return n.id === state.view; });
    $('page-title').textContent = current ? current.label : '總覽';
  }

  /* ---------- 各頁面 ---------- */

  var VIEWS = {
    dashboard: viewDashboard,
    members: viewMembers,
    groups: viewGroups,
    events: viewEvents,
    attendance: viewAttendance,
    checkin: viewCheckin,
    statistics: viewStatistics
  };

  function renderView() {
    stopScanner();
    $('view').innerHTML = VIEWS[state.view]();
    if (state.view === 'members') {
      $('member-status').value = state.memberStatus;
      renderMemberRows();
    }
    if (state.view === 'attendance') refreshAttendance();
  }

  function stopScanner() {
    if (scanner) { scanner.stop(); scanner = null; }
  }

  function statCard(iconClass, icon, label, value, unit, foot) {
    return '<article class="stat-card"><div class="stat-icon ' + iconClass + '">' + ICONS[icon] + '</div>' +
      '<div class="stat-label">' + label + '</div>' +
      '<div class="stat-number">' + value + '<small>' + unit + '</small></div>' +
      (foot ? '<div class="stat-foot">' + foot + '</div>' : '') + '</article>';
  }

  function eventRow(event) {
    return '<div class="event-row"><div class="date-tile"><b>' + esc(String(event.date || '').slice(8)) + '</b>' +
      '<small>' + esc(String(event.date || '').slice(5, 7)) + '月</small></div>' +
      '<div class="event-info"><b>' + esc(event.title) + '</b><small>' + eventMeta(event) + '</small></div>' +
      '<span class="pill ' + esc(event.status) + '">' + eventStatusLabel(event.status) + '</span></div>';
  }

  function viewDashboard() {
    var recent = data.events.slice().sort(function (a, b) {
      return (a.date + a.start).localeCompare(b.date + b.start);
    }).slice(0, 5);
    return '<section class="page-content">' +
      '<div class="welcome-row"><div><h2>平安，歡迎回來</h2><p>以下是目前教會出席管理概況。</p></div>' +
      '<button class="button button-primary" data-action="nav" data-view="attendance">開始點名 <span>' + ICONS.arrow + '</span></button></div>' +
      '<div class="stat-grid">' +
      statCard('mint', 'people', '啟用會友', activeMembers().length, '人', '會友資料總覽') +
      statCard('peach', 'calendar', '聚會活動', data.events.length, '場', '目前建立的聚會') +
      statCard('blue', 'bible', '團契／小組', data.groups.length, '組', '已建立的群組') +
      statCard('lavender', 'percent', '已完成聚會平均出席率', dashboardRate(), '%', '僅計入已完成聚會') +
      '</div>' +
      '<div class="content-grid">' +
      '<article class="panel"><div class="panel-heading"><div><h3>近期聚會</h3><p>已建立的聚會活動</p></div>' +
      '<button class="text-button" data-action="nav" data-view="events">查看全部 →</button></div>' +
      (recent.length ? recent.map(eventRow).join('') : '<div class="empty-state">尚未建立聚會</div>') +
      '</article>' +
      '<article class="panel quick-panel"><div class="panel-heading"><div><h3>快速操作</h3><p>常用管理功能</p></div></div>' +
      '<button class="quick-action" data-action="new-member"><span class="quick-icon">' + ICONS.plus + '</span><span><b>新增會友</b><small>建立新的會友資料</small></span><i>' + ICONS.arrow + '</i></button>' +
      '<button class="quick-action" data-action="new-event"><span class="quick-icon">' + ICONS.calendar + '</span><span><b>新增聚會</b><small>建立主日或團契活動</small></span><i>' + ICONS.arrow + '</i></button>' +
      '<button class="quick-action" data-action="nav" data-view="attendance"><span class="quick-icon">' + ICONS.bell + '</span><span><b>出席點名</b><small>進入名單進行點名</small></span><i>' + ICONS.arrow + '</i></button>' +
      '</article></div>' +
      '<div class="notice-banner"><span class="notice-icon">' + ICONS.info + '</span><div><b>V0.1 原型提醒</b><p>目前資料保存在這台裝置的瀏覽器中。請定期下載備份；清除瀏覽器資料可能造成資料遺失。</p></div></div>' +
      '</section>';
  }

  function viewMembers() {
    return '<section class="page-content">' +
      '<div class="toolbar"><div><h2>會友名冊</h2><p>管理會友基本資料及所屬團契／小組。</p></div>' +
      '<div class="toolbar-actions"><button class="button button-light" data-action="import-csv">匯入 CSV</button>' +
      '<button class="button button-light" data-action="export-csv">匯出 CSV</button>' +
      '<button class="button button-light" data-action="print-cards">列印會員卡</button>' +
      '<button class="button button-primary" data-action="new-member"><span class="btn-ico">' + ICONS.plus + '</span>新增會友</button></div></div>' +
      '<div class="filter-bar"><div class="search-box"><span>' + ICONS.search + '</span>' +
      '<input id="member-search" placeholder="搜尋姓名、編號或電話..." value="' + esc(state.memberSearch) + '" /></div>' +
      '<select id="member-status"><option value="all">全部狀態</option><option value="active">啟用</option><option value="inactive">停用</option></select>' +
      '<span class="result-count" id="member-count"></span></div>' +
      '<div class="panel table-panel"><div class="table-wrap"><table><thead><tr>' +
      '<th>會友編號</th><th>姓名</th><th>聯絡電話</th><th>所屬團契／小組</th><th>家庭</th><th>狀態</th><th>操作</th>' +
      '</tr></thead><tbody id="member-tbody"></tbody></table></div></div>' +
      '</section>';
  }

  function filteredMembers() {
    var q = state.memberSearch.trim().toLowerCase();
    return data.members.filter(function (m) {
      var matchText = !q || String(m.name).toLowerCase().indexOf(q) !== -1 ||
        String(m.code).toLowerCase().indexOf(q) !== -1 || String(m.phone || '').indexOf(q) !== -1;
      var matchStatus = state.memberStatus === 'all' || m.status === state.memberStatus;
      return matchText && matchStatus;
    });
  }

  function renderMemberRows() {
    var list = filteredMembers();
    $('member-count').textContent = '共 ' + list.length + ' 筆';
    var rows = list.map(function (m) {
      var groups = m.groups.length
        ? m.groups.map(function (g) { return '<span class="tag">' + esc(g) + '</span>'; }).join('')
        : '—';
      var active = m.status === 'active';
      return '<tr><td class="code-cell">' + esc(m.code) + '</td><td><b>' + esc(m.name) + '</b></td>' +
        '<td>' + (esc(m.phone) || '—') + '</td>' +
        '<td><div class="tag-list">' + groups + '</div></td>' +
        '<td>' + (esc(m.family) || '—') + '</td>' +
        '<td><span class="member-status ' + (active ? 'active' : 'inactive') + '">' + (active ? '啟用' : '停用') + '</span></td>' +
        '<td><button class="small-action" data-action="member-card" data-id="' + m.id + '">QR 卡</button>' +
        '<button class="small-action" data-action="edit-member" data-id="' + m.id + '">編輯</button>' +
        '<button class="small-action muted-action" data-action="toggle-member" data-id="' + m.id + '">' + (active ? '停用' : '恢復') + '</button></td></tr>';
    });
    $('member-tbody').innerHTML = rows.length ? rows.join('') :
      '<tr><td colspan="7" class="empty-cell">沒有符合條件的會友資料</td></tr>';
  }

  function viewGroups() {
    var cards = data.groups.map(function (g) {
      var count = activeMembers().filter(function (m) { return m.groups.indexOf(g.name) !== -1; }).length;
      var width = Math.min(100, count / Math.max(1, activeMembers().length) * 100 * 3);
      return '<article class="panel group-card"><div class="group-card-top"><div class="group-symbol">' + ICONS.bible +
        '</div><span class="pill open">運作中</span></div><h3>' + esc(g.name) + '</h3>' +
        '<p>' + esc(g.description || '尚未填寫群組說明') + '</p>' +
        '<div class="group-meta"><span>負責人</span><b>' + esc(g.leader || '未指定') + '</b></div>' +
        '<div class="group-meta"><span>啟用會友</span><b>' + count + ' 人</b></div>' +
        '<div class="group-progress"><span style="width: ' + width + '%"></span></div></article>';
    }).join('');
    return '<section class="page-content">' +
      '<div class="toolbar"><div><h2>團契／小組</h2><p>查看各群組負責人及所屬會友人數。</p></div>' +
      '<button class="button button-primary" data-action="new-group"><span class="btn-ico">' + ICONS.plus + '</span>新增群組</button></div>' +
      '<div class="group-grid">' + cards + '</div></section>';
  }

  function viewEvents() {
    var rows = data.events.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }).map(function (e) {
      var cancel = e.status !== 'completed'
        ? '<button class="small-action muted-action" data-action="cancel-event" data-id="' + e.id + '">取消</button>' : '';
      return '<tr><td>' + esc(e.date) + '</td><td><b>' + esc(e.title) + '</b></td><td>' + esc(e.category) +
        '</td><td>' + esc(e.group) + '</td><td>' + esc(e.start) + '</td>' +
        '<td><span class="pill ' + esc(e.status) + '">' + eventStatusLabel(e.status) + '</span></td>' +
        '<td><button class="small-action" data-action="goto-attendance" data-id="' + e.id + '">前往點名</button>' + cancel + '</td></tr>';
    }).join('');
    return '<section class="page-content">' +
      '<div class="toolbar"><div><h2>聚會活動</h2><p>建立及管理主日禮拜、團契、禱告會與其他活動。</p></div>' +
      '<button class="button button-primary" data-action="new-event"><span class="btn-ico">' + ICONS.plus + '</span>新增聚會</button></div>' +
      '<div class="panel table-panel"><div class="table-wrap"><table><thead><tr>' +
      '<th>日期</th><th>聚會名稱</th><th>類別</th><th>對象</th><th>時間</th><th>狀態</th><th>操作</th>' +
      '</tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="empty-cell">尚未建立聚會</td></tr>') +
      '</tbody></table></div></div></section>';
  }

  function viewAttendance() {
    var ev = currentEvent();
    var options = data.events.filter(function (e) { return e.status !== 'cancelled'; }).map(function (e) {
      var sel = ev && e.id === ev.id ? ' selected' : '';
      return '<option value="' + e.id + '"' + sel + '>' + esc(e.date) + '｜' + esc(e.title) + '</option>';
    }).join('');
    var panel = ev
      ? '<div class="panel attendance-panel"><div class="panel-heading"><div><h3>' + esc(ev.title) + '</h3>' +
        '<p>' + eventMeta(ev) + '</p></div>' +
        '<span class="pill ' + esc(ev.status) + '">' + eventStatusLabel(ev.status) + '</span></div>' +
        '<div class="roster-tools">' +
        '<div class="search-box roster-search"><span>' + ICONS.search + '</span>' +
        '<input id="att-search" placeholder="輸入姓名、編號或電話，按 Enter 快速出席" value="' + esc(state.attSearch) + '" /></div>' +
        '<div class="chip-row" id="att-groups"></div><div class="chip-row" id="att-filters"></div></div>' +
        '<div class="roster-groups" id="att-grid"></div>' +
        '<div class="attendance-footer"><span>點名資料會自動儲存在此瀏覽器。</span><span id="att-footer"></span></div>' +
        '</div>'
      : '<div class="panel empty-state">請先建立聚會，再進行點名。</div>';
    return '<section class="page-content">' +
      '<div class="toolbar"><div><h2>出席點名</h2><p>選擇聚會後，逐一登記會友出席狀況。</p></div>' +
      '<div class="toolbar-actions"><button class="button button-light" data-action="mark-all"' + (ev ? '' : ' disabled') + '>全部標記出席</button>' +
      '<button class="button button-primary" data-action="complete-event"' + (ev ? '' : ' disabled') + '>完成本場點名</button></div></div>' +
      '<div class="attendance-selector panel"><div class="field"><label for="att-event">選擇聚會</label>' +
      '<select id="att-event">' + options + '</select></div>' +
      '<div class="attendance-summary" id="att-summary"></div></div>' +
      panel + '</section>';
  }

  // 只更新點名區的動態部分（不重建搜尋框，避免打字時失去焦點）
  function refreshAttendance() {
    var ev = currentEvent();
    if (!ev || !$('att-grid')) return;
    var roster = rosterFor(ev);
    var marked = roster.filter(function (m) { return statusOf(ev.id, m.id) !== 'unmarked'; }).length;
    var present = roster.filter(function (m) {
      var st = statusOf(ev.id, m.id);
      return st === 'present' || st === 'late';
    }).length;

    $('att-summary').innerHTML =
      '<div><b>' + roster.length + '</b><small>應到人數</small></div>' +
      '<div><b>' + marked + '</b><small>已點名</small></div>' +
      '<div><b>' + present + '</b><small>出席／遲到</small></div>' +
      '<div><b>' + Math.max(0, roster.length - marked) + '</b><small>尚未點名</small></div>';

    var groupChips = data.groups.filter(function (g) {
      return roster.some(function (m) { return m.groups.indexOf(g.name) !== -1; });
    });
    $('att-groups').innerHTML =
      '<button class="chip' + (state.attGroup === 'all' ? ' on' : '') + '" data-action="att-group" data-value="all">全部團契</button>' +
      groupChips.map(function (g) {
        return '<button class="chip' + (state.attGroup === g.name ? ' on' : '') + '" data-action="att-group" data-value="' + esc(g.name) + '">' + esc(g.name) + '</button>';
      }).join('');

    $('att-filters').innerHTML = STATUS_FILTERS.map(function (f) {
      return '<button class="chip' + (state.attFilter === f[0] ? ' on' : '') + '" data-action="att-filter" data-value="' + f[0] + '">' + f[1] + '</button>';
    }).join('');

    var list = filteredRoster(ev, roster);
    $('att-grid').innerHTML = list.length ? renderRosterGroups(ev, list) : '<div class="empty-state roster-empty">沒有符合條件的會友</div>';

    $('att-footer').textContent = '已登記 ' + marked + ' / ' + roster.length + ' 人';
  }

  function familyNames() {
    var seen = {};
    data.members.forEach(function (m) { if (m.family) seen[m.family] = true; });
    return Object.keys(seen).sort();
  }

  function tileHtml(ev, m) {
    var st = statusOf(ev.id, m.id);
    return '<div class="roster-tile ' + st + '" data-action="cycle" data-id="' + m.id + '">' +
      '<b class="tile-name">' + esc(m.name) + '</b>' +
      '<div class="tile-bottom"><span class="tile-status ' + st + '">' + tileStatusLabel(st) + '</span></div></div>';
  }

  // 同一家庭圈成一張卡片（附「全家出席」），沒有家庭的人排在下方
  function renderRosterGroups(ev, list) {
    var order = [];
    var byFamily = {};
    var singles = [];
    list.forEach(function (m) {
      if (!m.family) return singles.push(m);
      if (!byFamily[m.family]) { byFamily[m.family] = []; order.push(m.family); }
      byFamily[m.family].push(m);
    });
    var html = order.map(function (name) {
      var members = byFamily[name];
      var done = members.filter(function (m) { return statusOf(ev.id, m.id) !== 'unmarked'; }).length;
      return '<section class="family-card"><div class="family-head">' +
        '<span class="family-name"><span class="family-icon">' + ICONS.people + '</span>' + esc(name) + '</span>' +
        '<span class="family-count">已點名 ' + done + ' / ' + members.length + ' 人</span>' +
        '<button class="chip" data-action="family-present" data-family="' + esc(name) + '">全家出席</button></div>' +
        '<div class="roster-grid">' + members.map(function (m) { return tileHtml(ev, m); }).join('') + '</div></section>';
    }).join('');
    if (singles.length) {
      html += (order.length ? '<div class="singles-label">個人（未分家庭）</div>' : '') +
        '<div class="roster-grid">' + singles.map(function (m) { return tileHtml(ev, m); }).join('') + '</div>';
    }
    return html;
  }

  function filteredRoster(ev, roster) {
    var q = state.attSearch.trim().toLowerCase();
    return roster.filter(function (m) {
      var matchText = !q || String(m.name).toLowerCase().indexOf(q) !== -1 ||
        String(m.code).toLowerCase().indexOf(q) !== -1 || String(m.phone || '').indexOf(q) !== -1;
      var matchGroup = state.attGroup === 'all' || m.groups.indexOf(state.attGroup) !== -1;
      var matchStatus = state.attFilter === 'all' || statusOf(ev.id, m.id) === state.attFilter;
      return matchText && matchGroup && matchStatus;
    });
  }

  // 搜尋框按 Enter：標記第一位「未點名」的符合者為出席，並清空搜尋方便輸入下一位
  function quickCheckIn() {
    var ev = currentEvent();
    if (!ev || !state.attSearch.trim()) return;
    var list = filteredRoster(ev, rosterFor(ev));
    var target = list.find(function (m) { return statusOf(ev.id, m.id) === 'unmarked'; }) || list[0];
    if (!target) return showNotice('找不到符合的會友');
    setStatus(target.id, 'present');
    state.attSearch = '';
    $('att-search').value = '';
    refreshAttendance();
    showNotice(target.name + ' 已標記出席');
  }

  function viewStatistics() {
    var completed = data.events.filter(function (e) { return e.status === 'completed'; });
    var rows = completed.map(function (e) {
      var roster = rosterFor(e);
      var recs = recordsFor(e.id);
      var attended = roster.filter(function (m) { var s = (recs[m.id] || {}).status; return s === 'present' || s === 'late'; }).length;
      var leave = roster.filter(function (m) { return (recs[m.id] || {}).status === 'leave'; }).length;
      var unmarked = roster.filter(function (m) { var s = (recs[m.id] || {}).status; return !s || s === 'unmarked'; }).length;
      var denominator = roster.length - leave;
      var rate = denominator ? Math.round(attended / denominator * 100) + '%' : '—';
      return '<tr><td>' + esc(e.date) + '</td><td><b>' + esc(e.title) + '</b></td><td>' + roster.length +
        '</td><td>' + attended + '</td><td>' + leave + '</td><td>' + unmarked + '</td><td><b>' + rate + '</b></td></tr>';
    }).join('');
    return '<section class="page-content">' +
      '<div class="toolbar"><div><h2>統計報表</h2><p>依已完成聚會統計出席狀況。未完成聚會不列入正式統計。</p></div>' +
      '<div class="toolbar-actions"><button class="button button-light" data-action="import-backup">還原備份</button>' +
      '<button class="button button-light" data-action="export-backup">匯出完整資料備份</button></div></div>' +
      '<div class="stat-grid">' +
      '<article class="stat-card"><div class="stat-label">啟用會友</div><div class="stat-number">' + activeMembers().length + '<small>人</small></div></article>' +
      '<article class="stat-card"><div class="stat-label">已完成聚會</div><div class="stat-number">' + completed.length + '<small>場</small></div></article>' +
      '<article class="stat-card"><div class="stat-label">平均出席率</div><div class="stat-number">' + dashboardRate() + '<small>%</small></div></article>' +
      '<article class="stat-card"><div class="stat-label">團契／小組</div><div class="stat-number">' + data.groups.length + '<small>組</small></div></article>' +
      '</div>' +
      '<div class="panel report-panel"><div class="panel-heading"><div><h3>各場聚會出席統計</h3>' +
      '<p>出席率 =（出席＋遲到）÷（應到－請假）</p></div></div><div class="table-wrap"><table><thead><tr>' +
      '<th>聚會日期</th><th>聚會名稱</th><th>應到</th><th>出席／遲到</th><th>請假</th><th>未點名</th><th>出席率</th>' +
      '</tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="empty-cell">目前沒有已完成的聚會。請先完成一場點名。</td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="notice-banner"><span class="notice-icon">' + ICONS.info + '</span><div><b>統計口徑</b>' +
      '<p>請假者不列入出席率分母；未點名者仍列入分母；取消及尚未完成的聚會不納入統計。</p></div></div>' +
      '</section>';
  }

  /* ---------- 管理員登入 ---------- */

  function renderAdmin() {
    $('admin-name').textContent = admin || '未登入';
    $('admin-avatar').textContent = admin ? admin.charAt(0) : '管';
    $('admin-btn').textContent = admin ? admin + '・切換' : '登入';
  }

  function openLogin() {
    var names = readJson(ADMINS_KEY, []);
    var picks = names.map(function (n) {
      return '<button type="button" class="button button-light" data-action="admin-login" data-name="' + esc(n) + '">' + esc(n) + '</button>';
    }).join('');
    $('modal-root').innerHTML = '<div class="modal-backdrop"><form class="modal" id="login-form">' +
      '<div class="modal-heading"><div><h2>管理員登入</h2><p>請選擇或輸入管理員姓名，報到紀錄會記在您的名下。</p></div></div>' +
      (picks ? '<div class="field"><label>此裝置登入過的管理員</label><div class="admin-picks">' + picks + '</div></div>' : '') +
      '<div class="field"><label for="admin-input">新的管理員姓名</label><input id="admin-input" name="admin" placeholder="例如：王小明" /></div>' +
      '<div class="modal-actions"><button class="button button-primary" type="submit">登入</button></div></form></div>';
    var input = $('admin-input');
    if (input) input.focus();
  }

  function login(name) {
    name = String(name || '').trim();
    if (!name) return showNotice('請輸入管理員姓名');
    admin = name;
    localStorage.setItem(ADMIN_KEY, name);
    var names = readJson(ADMINS_KEY, []);
    if (names.indexOf(name) === -1) names.push(name);
    localStorage.setItem(ADMINS_KEY, JSON.stringify(names));
    $('modal-root').innerHTML = '';
    renderAdmin();
    renderView();
    showNotice('已登入：' + name);
  }

  function logout() {
    stopScanner();
    localStorage.removeItem(ADMIN_KEY);
    admin = '';
    renderAdmin();
    openLogin();
  }

  /* ---------- 會員 QR Code 卡 ---------- */

  function cardHtml(m) {
    return '<div class="member-card"><div class="card-brand">台灣基督長老教會・仁義教會</div>' +
      '<div class="card-qr">' + QR.svg(m.token) + '</div>' +
      '<b>' + esc(m.name) + '</b><small>' + esc(m.code) + '</small></div>';
  }

  function openCardModal(m) {
    openModal('<div class="modal card-modal"><div class="modal-heading"><div><h2>會員 QR Code 卡</h2>' +
      '<p>可存成圖片傳給會友，或列印成實體卡片。名冊版本碼：' + rosterVersion() + '</p></div>' +
      '<button type="button" class="close-button" data-action="close-modal">×</button></div>' +
      cardHtml(m) +
      '<div class="modal-actions"><button class="button button-light" data-action="card-png" data-id="' + m.id + '">下載圖片</button>' +
      '<button class="button button-primary" data-action="print-card" data-id="' + m.id + '">列印</button></div></div>');
  }

  function printCards(list) {
    $('print-root').innerHTML = list.map(cardHtml).join('');
    document.body.classList.add('printing');
    window.print();
  }

  /* ---------- QR 報到 ---------- */

  // 名冊版本碼：由所有 QR 識別代碼算出的 6 碼（FNV-1a）。兩台裝置的版本碼相同，代表 QR Code 可通用
  function rosterVersion() {
    var h = 0x811c9dc5;
    data.members.map(function (m) { return m.token; }).sort().join('|').split('').forEach(function (ch) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 0x01000193) >>> 0;
    });
    return h.toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
  }

  function checkinEvents() {
    return data.events.filter(function (e) { return e.status !== 'cancelled'; })
      .sort(function (a, b) { return b.date.localeCompare(a.date); });
  }

  function checkinEvent() {
    var list = checkinEvents();
    var chosen = list.find(function (e) { return e.id === Number(state.checkinEventId); });
    if (chosen) return chosen;
    return list.find(function (e) { return e.date === today && e.status !== 'completed'; }) ||
      list.find(function (e) { return e.status !== 'completed'; }) || list[0];
  }

  function timeLabel(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function checkedInList(ev) {
    var recs = recordsFor(ev.id);
    return data.members.filter(function (m) { return recs[m.id] && recs[m.id].checkedInAt; })
      .sort(function (a, b) { return recs[b.id].checkedInAt.localeCompare(recs[a.id].checkedInAt); });
  }

  function checkinSummaryHtml(ev) {
    var done = checkedInList(ev);
    var recs = recordsFor(ev.id);
    var rows = done.slice(0, 10).map(function (m) {
      return '<div class="checkin-row"><b>' + esc(m.name) + '</b><span>' + esc(timeLabel(recs[m.id].checkedInAt)) +
        (recs[m.id].by ? '・' + esc(recs[m.id].by) : '') + '</span></div>';
    }).join('');
    return '<div class="checkin-count"><b>' + done.length + '</b><small>人已報到（應到 ' + rosterFor(ev).length + ' 人）</small></div>' +
      (rows || '<div class="empty-state">尚無人報到</div>');
  }

  function refreshCheckin() {
    var ev = checkinEvent();
    if (state.view === 'checkin' && ev && $('checkin-summary')) $('checkin-summary').innerHTML = checkinSummaryHtml(ev);
  }

  function viewCheckin() {
    var ev = checkinEvent();
    if (!ev) {
      return '<section class="page-content"><div class="toolbar"><div><h2>QR Code 報到</h2></div></div>' +
        '<div class="panel"><div class="empty-state">尚無可報到的聚會，請先到「聚會管理」建立聚會。</div></div></section>';
    }
    state.checkinEventId = ev.id;
    var options = checkinEvents().map(function (e) {
      return '<option value="' + e.id + '"' + (e.id === ev.id ? ' selected' : '') + '>' + esc(e.date + '　' + e.title) + '</option>';
    }).join('');
    return '<section class="page-content">' +
      '<div class="toolbar"><div><h2>QR Code 報到</h2><p>掃描會友的專屬 QR Code，確認姓名後完成報到。</p></div>' +
      '<div class="toolbar-actions"><button class="button button-light" data-action="export-checkins">匯出我的報到紀錄</button>' +
      '<button class="button button-light" data-action="import-checkins">匯入報到紀錄</button></div></div>' +
      '<div class="content-grid"><article class="panel scan-panel">' +
      '<div class="field"><label for="ck-event">報到聚會</label><select id="ck-event">' + options + '</select></div>' +
      '<div class="scan-box" id="scan-box" hidden><video id="scan-video" muted playsinline></video><div class="scan-frame"></div></div>' +
      '<div class="scan-actions"><button class="button button-primary" data-action="scan-start" id="scan-start">開啟相機掃描</button>' +
      '<button class="button button-light" data-action="scan-stop" id="scan-stop" hidden>關閉相機</button>' +
      '<button class="button button-light" data-action="scan-photo">改用相片辨識</button></div>' +
      '<p class="hint">名冊版本碼：<b>' + rosterVersion() + '</b>（' + data.members.length + ' 人，名冊建立於 ' + esc(String(data.createdAt || '舊資料').slice(0, 16).replace('T', ' ')) + ' UTC）。手機與電腦的版本碼必須相同，QR Code 才能通用。</p>' +
      '<p class="hint">相機需要 HTTPS 網址（或 localhost）。無法開啟相機時，可拍下會員卡再選「改用相片辨識」。</p>' +
      '</article><article class="panel"><div class="panel-heading"><div><h3>報到狀況</h3><p>最近報到的 10 位</p></div></div>' +
      '<div id="checkin-summary">' + checkinSummaryHtml(ev) + '</div></article></div></section>';
  }

  function handleScan(text) {
    if (state.scanBusy) return;
    var token = String(text).trim();
    var m = data.members.find(function (x) { return x.token === token; });
    if (!m) {
      state.scanBusy = true;
      return openModal('<div class="modal confirm-modal"><h2>找不到對應的會友</h2>' +
        '<p>這支手機的名冊裡沒有這個 QR Code。最常見的原因：每台裝置的 QR 識別代碼都是各自產生的，手機還沒有載入電腦上的名冊。</p>' +
        '<p>這支手機的名冊版本碼：<b>' + rosterVersion() + '</b>。請對照電腦「QR 報到」頁的版本碼，不同就是尚未同步。</p>' +
        '<p class="confirm-warn">請先在電腦按右上角「下載備份」，再到這支手機的「統計報表」按「還原備份」，載入後重新掃描。</p>' +
        '<div class="modal-actions confirm-actions"><button class="button button-primary" data-action="close-modal">知道了</button></div></div>');
    }
    if (m.status !== 'active') return showNotice(m.name + ' 已停用，無法報到');
    if (navigator.vibrate) navigator.vibrate(80);
    openCheckinConfirm(m);
  }

  function openCheckinConfirm(m) {
    var ev = checkinEvent();
    if (!ev) return showNotice('請先選擇報到聚會');
    state.scanBusy = true;
    var rec = recordsFor(ev.id)[m.id];
    var already = rec && rec.checkedInAt;
    var inRoster = rosterFor(ev).some(function (x) { return x.id === m.id; });
    openModal('<div class="modal confirm-modal"><p class="confirm-label">請確認會友姓名</p>' +
      '<h2 class="confirm-name">' + esc(m.name) + '</h2>' +
      '<p>' + esc(ev.title) + '（' + esc(ev.date) + '）</p>' +
      (already ? '<p class="confirm-warn">此會友已於 ' + esc(timeLabel(rec.checkedInAt)) + ' 報到過了。</p>' : '') +
      (!inRoster ? '<p class="confirm-warn">此會友不在這場聚會的點名對象內，報到後不計入出席率。</p>' : '') +
      '<div class="modal-actions confirm-actions"><button class="button button-light" data-action="close-modal">取消</button>' +
      '<button class="button button-primary" data-action="confirm-checkin" data-id="' + m.id + '">' + (already ? '重新報到' : '確認報到') + '</button></div></div>');
  }

  function doCheckIn(memberId) {
    var ev = checkinEvent();
    var m = data.members.find(function (x) { return x.id === memberId; });
    if (!ev || !m) return;
    var recs = ensureRecords(ev.id);
    var prev = recs[memberId] || {};
    recs[memberId] = Object.assign({}, prev, {
      status: prev.status === 'late' ? 'late' : 'present',
      checkedInAt: new Date().toISOString(),
      by: admin
    });
    save();
    closeModal();
    showNotice(m.name + ' 報到完成');
    refreshCheckin();
  }

  function startScan() {
    stopScanner();
    $('scan-box').hidden = false;
    $('scan-start').hidden = true;
    $('scan-stop').hidden = false;
    scanner = QR.startScanner($('scan-video'), handleScan, function (msg) {
      showNotice(msg);
      endScanUi();
    });
  }

  function endScanUi() {
    stopScanner();
    if ($('scan-box')) {
      $('scan-box').hidden = true;
      $('scan-start').hidden = false;
      $('scan-stop').hidden = true;
    }
  }

  /* ---------- 報到紀錄匯出／匯入（多位管理員整合） ---------- */

  function exportCheckins() {
    var list = [];
    data.events.forEach(function (ev) {
      var recs = recordsFor(ev.id);
      data.members.forEach(function (m) {
        var r = recs[m.id];
        if (r && r.checkedInAt && r.by === admin) {
          list.push({ eventId: ev.id, eventDate: ev.date, memberCode: m.code, checkedInAt: r.checkedInAt });
        }
      });
    });
    if (!list.length) return showNotice('您目前沒有報到紀錄可匯出');
    var payload = { type: 'church-attendance-checkins', admin: admin, exportedAt: new Date().toISOString(), checkins: list };
    download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      'checkins-' + admin + '-' + today + '.json');
    showNotice('已匯出 ' + list.length + ' 筆報到紀錄');
  }

  // 合併其他管理員的報到紀錄：同一人同一場聚會保留最早的報到時間
  function importCheckinsText(text) {
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { return showNotice('報到紀錄檔格式不正確'); }
    if (!parsed || parsed.type !== 'church-attendance-checkins' || !Array.isArray(parsed.checkins)) {
      return showNotice('這不是報到紀錄檔，請使用「匯出我的報到紀錄」產生的檔案');
    }
    var added = 0, updated = 0, skipped = 0;
    parsed.checkins.forEach(function (c) {
      var ev = data.events.find(function (e) { return e.id === c.eventId && e.date === c.eventDate; });
      var m = data.members.find(function (x) { return x.code === c.memberCode; });
      if (!ev || !m || !c.checkedInAt) { skipped++; return; }
      var recs = ensureRecords(ev.id);
      var cur = recs[m.id];
      if (cur && cur.checkedInAt) {
        if (c.checkedInAt < cur.checkedInAt) {
          recs[m.id] = Object.assign({}, cur, { checkedInAt: c.checkedInAt, by: parsed.admin || '' });
          updated++;
        }
        return;
      }
      recs[m.id] = { status: 'present', checkedInAt: c.checkedInAt, by: parsed.admin || '' };
      added++;
    });
    save();
    renderView();
    showNotice('已合併：新增 ' + added + ' 筆、更新 ' + updated + ' 筆' + (skipped ? '、略過 ' + skipped + ' 筆（找不到對應聚會或會友）' : ''));
  }

  /* ---------- 對話框 ---------- */

  function openModal(html) {
    $('modal-root').innerHTML = '<div class="modal-backdrop" data-backdrop="1">' + html + '</div>';
  }

  function closeModal() {
    if (!admin) return; // 尚未登入時不能關閉登入視窗
    $('modal-root').innerHTML = '';
    state.scanBusy = false;
  }

  function openMemberForm(member) {
    state.editingMemberId = member ? member.id : null;
    var selected = member ? member.groups : [];
    var checks = data.groups.map(function (g) {
      var on = selected.indexOf(g.name) !== -1 ? ' checked' : '';
      return '<label class="check-option"><input type="checkbox" name="groups" value="' + esc(g.name) + '"' + on + ' />' + esc(g.name) + '</label>';
    }).join('');
    openModal('<form class="modal" id="member-form"><div class="modal-heading"><div>' +
      '<h2>' + (member ? '編輯會友' : '新增會友') + '</h2><p>請填寫基本資料並選擇所屬群組。</p></div>' +
      '<button type="button" class="close-button" data-action="close-modal">×</button></div>' +
      '<div class="field"><label for="m-name">姓名 *</label><input id="m-name" name="name" required placeholder="請輸入姓名" value="' + esc(member ? member.name : '') + '" /></div>' +
      '<div class="field"><label for="m-phone">聯絡電話</label><input id="m-phone" name="phone" placeholder="例如：0912345678" value="' + esc(member ? member.phone : '') + '" /></div>' +
      '<div class="field"><label for="m-family">家庭（同一家庭請填相同名稱，點名時會圈在一起）</label>' +
      '<input id="m-family" name="family" list="family-list" placeholder="例如：陳家" value="' + esc(member ? member.family : '') + '" />' +
      '<datalist id="family-list">' + familyNames().map(function (f) { return '<option value="' + esc(f) + '"></option>'; }).join('') + '</datalist></div>' +
      '<div class="field"><label>所屬團契／小組（可複選）</label><div class="checkbox-grid">' + checks + '</div></div>' +
      '<div class="modal-actions"><button type="button" class="button button-light" data-action="close-modal">取消</button>' +
      '<button class="button button-primary" type="submit">儲存資料</button></div></form>');
    $('m-name').focus();
  }

  function openEventForm() {
    var groupOptions = '<option>全教會</option>' + data.groups.map(function (g) {
      return '<option>' + esc(g.name) + '</option>';
    }).join('');
    var categories = ['主日禮拜', '團契', '禱告會', '會議', '教育訓練', '其他活動'].map(function (c) {
      return '<option>' + c + '</option>';
    }).join('');
    openModal('<form class="modal" id="event-form"><div class="modal-heading"><div>' +
      '<h2>新增聚會</h2><p>建立一場新的聚會活動。</p></div>' +
      '<button type="button" class="close-button" data-action="close-modal">×</button></div>' +
      '<div class="field"><label for="e-title">聚會名稱 *</label><input id="e-title" name="title" required placeholder="例如：主日禮拜" /></div>' +
      '<div class="form-two-col"><div class="field"><label for="e-category">類別</label><select id="e-category" name="category">' + categories + '</select></div>' +
      '<div class="field"><label for="e-date">聚會日期</label><input id="e-date" name="date" type="date" required value="' + today + '" /></div></div>' +
      '<div class="form-two-col"><div class="field"><label for="e-start">開始時間</label><input id="e-start" name="start" type="time" value="09:30" /></div>' +
      '<div class="field"><label for="e-group">點名對象</label><select id="e-group" name="group">' + groupOptions + '</select></div></div>' +
      '<div class="modal-actions"><button type="button" class="button button-light" data-action="close-modal">取消</button>' +
      '<button class="button button-primary" type="submit">建立聚會</button></div></form>');
    $('e-title').focus();
  }

  function openGroupForm() {
    openModal('<form class="modal" id="group-form"><div class="modal-heading"><div>' +
      '<h2>新增團契／小組</h2><p>建立新的群組資料。</p></div>' +
      '<button type="button" class="close-button" data-action="close-modal">×</button></div>' +
      '<div class="field"><label for="g-name">群組名稱 *</label><input id="g-name" name="name" required placeholder="例如：敬拜團" /></div>' +
      '<div class="field"><label for="g-leader">負責人</label><input id="g-leader" name="leader" placeholder="負責人姓名" /></div>' +
      '<div class="field"><label for="g-desc">群組說明</label><input id="g-desc" name="description" placeholder="簡短說明" /></div>' +
      '<div class="modal-actions"><button type="button" class="button button-light" data-action="close-modal">取消</button>' +
      '<button class="button button-primary" type="submit">建立群組</button></div></form>');
    $('g-name').focus();
  }

  /* ---------- 表單送出 ---------- */

  function submitMember(form) {
    var fd = new FormData(form);
    var name = String(fd.get('name') || '').trim();
    if (!name) return showNotice('請輸入會友姓名');
    var phone = String(fd.get('phone') || '').trim();
    var groups = fd.getAll('groups');
    var family = String(fd.get('family') || '').trim();
    if (state.editingMemberId) {
      var member = data.members.find(function (m) { return m.id === state.editingMemberId; });
      if (member) Object.assign(member, { name: name, phone: phone, groups: groups, family: family });
      showNotice('會友資料已更新');
    } else {
      var id = Math.max.apply(null, [0].concat(data.members.map(function (m) { return m.id; }))) + 1;
      data.members.push({ id: id, code: 'M' + pad3(id), token: QR.newToken(), name: name, phone: phone, status: 'active', groups: groups, family: family });
      showNotice('已新增會友');
    }
    save();
    closeModal();
    renderView();
  }

  function submitEvent(form) {
    var fd = new FormData(form);
    var title = String(fd.get('title') || '').trim();
    if (!title) return showNotice('請輸入聚會名稱');
    var id = Math.max.apply(null, [0].concat(data.events.map(function (e) { return e.id; }))) + 1;
    data.events.push({
      id: id,
      title: title,
      category: String(fd.get('category') || '主日禮拜'),
      date: String(fd.get('date') || today),
      start: String(fd.get('start') || '09:30'),
      group: String(fd.get('group') || '全教會'),
      status: 'planned'
    });
    state.selectedEventId = id;
    save();
    closeModal();
    showNotice('聚會已建立');
    renderView();
  }

  function submitGroup(form) {
    var fd = new FormData(form);
    var name = String(fd.get('name') || '').trim();
    if (!name) return showNotice('請輸入團契／小組名稱');
    if (data.groups.some(function (g) { return g.name === name; })) return showNotice('此團契／小組已存在');
    var id = Math.max.apply(null, [0].concat(data.groups.map(function (g) { return g.id; }))) + 1;
    data.groups.push({
      id: id,
      name: name,
      leader: String(fd.get('leader') || '').trim(),
      description: String(fd.get('description') || '').trim()
    });
    save();
    closeModal();
    showNotice('團契／小組已新增');
    renderView();
  }

  /* ---------- 匯出 ---------- */

  function exportMembersCsv() {
    var rows = [['編號', '姓名', '電話', '狀態', '所屬團契／小組', '家庭']].concat(data.members.map(function (m) {
      return [m.code, m.name, m.phone, m.status === 'active' ? '啟用' : '停用', m.groups.join('、'), m.family || ''];
    }));
    var csv = '\uFEFF' + rows.map(function (row) {
      return row.map(function (v) { return '"' + String(v === undefined || v === null ? '' : v).split('"').join('""') + '"'; }).join(',');
    }).join('\r\n');
    download(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), '教會會友名冊.csv');
    showNotice('已匯出 CSV 名冊');
  }

  function exportBackup() {
    var ver = rosterVersion();
    download(new Blob([JSON.stringify(Object.assign({}, data, { rosterVersion: ver }), null, 2)], { type: 'application/json' }),
      'church-attendance-backup-' + today + '-' + ver + '.json');
    showNotice('備份檔已下載（名冊版本碼 ' + ver + '）');
  }

  /* ---------- 匯入 ---------- */

  function nextId(list) {
    return Math.max.apply(null, [0].concat(list.map(function (x) { return x.id; }))) + 1;
  }

  function readFile(input, callback) {
    var file = input.files && input.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      callback(String(reader.result));
      input.value = '';
    };
    reader.onerror = function () {
      showNotice('讀取檔案失敗');
      input.value = '';
    };
    reader.readAsText(file, 'UTF-8');
  }

  // 還原完整備份（JSON）：會覆蓋目前所有資料
  function importBackupText(text) {
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { return showNotice('備份檔格式不正確，無法還原'); }
    if (!parsed || !Array.isArray(parsed.members) || !Array.isArray(parsed.groups) || !Array.isArray(parsed.events)) {
      return showNotice('備份檔格式不正確，無法還原');
    }
    var msg = '備份檔的名冊版本碼：' + (parsed.rosterVersion || '（舊版備份，未標示）') + '\n\n還原備份會覆蓋目前所有資料（目前 ' + data.members.length + ' 位會友、' + data.events.length +
      ' 場聚會），確定要還原嗎？\n建議先按「匯出完整資料備份」保留目前資料。';
    if (!window.confirm(msg)) return;
    parsed.members.forEach(function (m) { if (!Array.isArray(m.groups)) m.groups = []; });
    data = normalize(parsed);
    delete data.rosterVersion;
    state.selectedEventId = data.events.length ? data.events[0].id : null;
    state.memberSearch = ''; state.memberStatus = 'all';
    state.attSearch = ''; state.attGroup = 'all'; state.attFilter = 'all';
    save();
    renderView();
    var got = rosterVersion();
    showNotice('資料還原成功：' + data.members.length + ' 位會友；名冊版本碼 ' + got +
      (parsed.rosterVersion && parsed.rosterVersion !== got ? '（與備份檔 ' + parsed.rosterVersion + ' 不符！）' : ''));
  }

  // 解析 CSV（支援引號、欄位內逗號與換行、UTF-8 BOM）
  function parseCsv(text) {
    var rows = [], row = [], field = '', inQuotes = false;
    text = text.replace(/^\uFEFF/, '');
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      if (inQuotes) {
        if (c === '"') {
          if (text.charAt(i + 1) === '"') { field += '"'; i++; } else { inQuotes = false; }
        } else { field += c; }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === ',') {
        row.push(field); field = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text.charAt(i + 1) === '\n') i++;
        row.push(field); field = '';
        rows.push(row); row = [];
      } else {
        field += c;
      }
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
  }

  // 匯入會友名冊（CSV）：編號相同者更新，其餘新增
  function importCsvText(text) {
    var rows = parseCsv(text);
    if (rows.length < 2) return showNotice('CSV 是空的，或只有標題列');
    var head = rows[0].map(function (h) { return String(h).trim(); });
    function col(names) {
      for (var i = 0; i < names.length; i++) {
        var idx = head.indexOf(names[i]);
        if (idx !== -1) return idx;
      }
      return -1;
    }
    var iName = col(['姓名']), iCode = col(['編號', '會友編號']), iPhone = col(['電話', '聯絡電話']);
    var iStatus = col(['狀態']), iGroups = col(['所屬團契／小組', '團契／小組', '團契']), iFamily = col(['家庭']);
    if (iName === -1) return showNotice('CSV 缺少「姓名」欄位，請使用「匯出 CSV」產生的格式');

    var list = rows.slice(1).filter(function (r) { return String(r[iName] || '').trim(); });
    if (!list.length) return showNotice('CSV 裡沒有可匯入的會友');
    if (!window.confirm('即將匯入 ' + list.length + ' 筆會友資料（編號相同者會更新，其餘新增），確定要匯入嗎？')) return;

    var added = 0, updated = 0, newGroups = 0;
    list.forEach(function (r) {
      function cell(i) { return i === -1 ? '' : String(r[i] === undefined ? '' : r[i]).trim(); }
      var name = cell(iName), code = cell(iCode), phone = cell(iPhone);
      if (/^9\d{8}$/.test(phone)) phone = '0' + phone; // Excel 會吃掉開頭的 0
      var status = cell(iStatus) === '停用' ? 'inactive' : 'active';
      var groups = cell(iGroups)
        ? cell(iGroups).split(/[、,，;；]/).map(function (g) { return g.trim(); }).filter(Boolean) : [];
      groups.forEach(function (gn) {
        if (!data.groups.some(function (g) { return g.name === gn; })) {
          data.groups.push({ id: nextId(data.groups), name: gn, leader: '', description: '' });
          newGroups++;
        }
      });
      var family = cell(iFamily);
      var existing = code ? data.members.find(function (m) { return m.code === code; }) : null;
      if (existing) {
        Object.assign(existing, { name: name, phone: phone, status: status, groups: groups, family: family });
        updated++;
      } else {
        var id = nextId(data.members);
        var n = id, newCode = code;
        if (!newCode) {
          do { newCode = 'M' + pad3(n); n++; } while (data.members.some(function (m) { return m.code === newCode; }));
        }
        data.members.push({ id: id, code: newCode, token: QR.newToken(), name: name, phone: phone, status: status, groups: groups, family: family });
        added++;
      }
    });
    save();
    renderView();
    showNotice('匯入完成：新增 ' + added + ' 位、更新 ' + updated + ' 位' + (newGroups ? '、新增 ' + newGroups + ' 個團契' : ''));
  }

  /* ---------- 事件委派 ---------- */

  document.addEventListener('click', function (e) {
    if (e.target.hasAttribute && e.target.hasAttribute('data-backdrop')) return closeModal();
    var el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    var action = el.getAttribute('data-action');
    var id = Number(el.getAttribute('data-id'));

    switch (action) {
      case 'nav':
        state.view = el.getAttribute('data-view');
        renderNav();
        renderView();
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'new-member':
        openMemberForm(null);
        break;
      case 'edit-member':
        openMemberForm(data.members.find(function (m) { return m.id === id; }));
        break;
      case 'toggle-member': {
        var m = data.members.find(function (x) { return x.id === id; });
        if (!m) break;
        m.status = m.status === 'active' ? 'inactive' : 'active';
        save();
        showNotice(m.status === 'active' ? '會友已恢復啟用' : '會友已設為停用');
        renderView();
        break;
      }
      case 'new-event':
        openEventForm();
        break;
      case 'new-group':
        openGroupForm();
        break;
      case 'cancel-event': {
        var ev = data.events.find(function (x) { return x.id === id; });
        if (!ev) break;
        ev.status = 'cancelled';
        save();
        showNotice('聚會已取消');
        renderView();
        break;
      }
      case 'goto-attendance':
        state.selectedEventId = id;
        state.view = 'attendance';
        renderNav();
        renderView();
        break;
      case 'mark-all': {
        var ev2 = currentEvent();
        if (!ev2) break;
        rosterFor(ev2).forEach(function (mem) { setStatus(mem.id, 'present'); });
        showNotice('已將目前名單全部標記為出席');
        refreshAttendance();
        break;
      }
      case 'complete-event': {
        var ev3 = currentEvent();
        if (!ev3) break;
        ev3.status = 'completed';
        save();
        showNotice('聚會已完成，統計將納入此場聚會');
        renderView();
        break;
      }
      case 'cycle': {
        var evc = currentEvent();
        if (!evc) break;
        var i = STATUS_CYCLE.indexOf(statusOf(evc.id, id));
        setStatus(id, STATUS_CYCLE[(i + 1) % STATUS_CYCLE.length]);
        refreshAttendance();
        break;
      }
      case 'family-present': {
        var evf = currentEvent();
        if (!evf) break;
        var famName = el.getAttribute('data-family');
        filteredRoster(evf, rosterFor(evf)).forEach(function (mem) {
          if (mem.family === famName) setStatus(mem.id, 'present');
        });
        refreshAttendance();
        showNotice(famName + ' 全家已標記出席');
        break;
      }
      case 'att-group':
        state.attGroup = el.getAttribute('data-value');
        refreshAttendance();
        break;
      case 'att-filter':
        state.attFilter = el.getAttribute('data-value');
        refreshAttendance();
        break;
      case 'export-csv':
        exportMembersCsv();
        break;
      case 'import-csv':
        $('file-csv').click();
        break;
      case 'import-backup':
        $('file-backup').click();
        break;
      case 'export-backup':
        exportBackup();
        break;
      case 'admin-login':
        login(el.getAttribute('data-name'));
        break;
      case 'switch-admin':
        logout();
        break;
      case 'member-card': {
        var mc = data.members.find(function (x) { return x.id === id; });
        if (mc) openCardModal(mc);
        break;
      }
      case 'card-png': {
        var mp = data.members.find(function (x) { return x.id === id; });
        if (mp) QR.png(mp.token, 480, mp.name + '\n' + mp.code, function (blob) {
          download(blob, '會員卡-' + mp.code + '-' + mp.name + '.png');
        });
        break;
      }
      case 'print-card': {
        var mpr = data.members.find(function (x) { return x.id === id; });
        if (mpr) { closeModal(); printCards([mpr]); }
        break;
      }
      case 'print-cards': {
        var toPrint = filteredMembers().filter(function (x) { return x.status === 'active'; });
        if (!toPrint.length) return showNotice('目前沒有可列印的啟用會友');
        if (window.confirm('即將列印 ' + toPrint.length + ' 張會員卡（依目前搜尋與狀態篩選），確定嗎？')) printCards(toPrint);
        break;
      }
      case 'scan-start':
        startScan();
        break;
      case 'scan-stop':
        endScanUi();
        break;
      case 'scan-photo':
        $('file-qr').click();
        break;
      case 'confirm-checkin':
        doCheckIn(id);
        break;
      case 'export-checkins':
        exportCheckins();
        break;
      case 'import-checkins':
        $('file-checkins').click();
        break;
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'member-search') {
      state.memberSearch = e.target.value;
      renderMemberRows();
    } else if (e.target.id === 'att-search') {
      state.attSearch = e.target.value;
      refreshAttendance();
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target.id === 'member-status') {
      state.memberStatus = e.target.value;
      renderMemberRows();
    } else if (e.target.id === 'att-event') {
      state.selectedEventId = Number(e.target.value);
      renderView();
    } else if (e.target.id === 'ck-event') {
      state.checkinEventId = Number(e.target.value);
      renderView();
    } else if (e.target.id === 'file-qr') {
      var qrFile = e.target.files && e.target.files[0];
      e.target.value = '';
      if (qrFile) QR.scanFile(qrFile, function (text) {
        if (text) handleScan(text); else showNotice('相片中找不到 QR Code，請重新拍攝');
      });
    } else if (e.target.id === 'file-checkins') {
      readFile(e.target, importCheckinsText);
    } else if (e.target.id === 'file-backup') {
      readFile(e.target, importBackupText);
    } else if (e.target.id === 'file-csv') {
      readFile(e.target, importCsvText);
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.target.id === 'att-search' && e.key === 'Enter') {
      if (e.isComposing) return; // 中文輸入法選字時的 Enter 不觸發點名
      e.preventDefault();
      quickCheckIn();
    } else if (e.key === 'Escape') {
      closeModal();
    }
  });

  document.addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target;
    if (form.id === 'login-form') login(new FormData(form).get('admin'));
    else if (form.id === 'member-form') submitMember(form);
    else if (form.id === 'event-form') submitEvent(form);
    else if (form.id === 'group-form') submitGroup(form);
  });

  /* ---------- 啟動 ---------- */

  $('brand-mark').innerHTML = ICONS.cross;
  $('today').textContent = today;
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('printing');
    $('print-root').innerHTML = '';
  });
  renderAdmin();
  renderNav();
  renderView();
  if (!admin) openLogin();

  // 讓網站可加入手機桌面、離線開啟（需 http/https，雙擊開啟的 file:// 不支援）
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
