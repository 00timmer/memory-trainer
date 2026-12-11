// ============================================================
// 学习内容提取训练（Retrieval practice）
// 问题：读过、学过，只是从眼前过了一下——看到认识，不看想不起，想起了用不出。
// 方法：每次都先不看提示自己提取，再看答案；隔 1/3/7/14/30 天再提取。
// 三个阶段分开记：理解了（看到能懂）→ 记住了（不看能想起）→ 掌握了（不同情境里独立用对）。
// 数据存在 localStorage 'mt_recall'；AI 走 Cloudflare Worker（app: recall）→ NVIDIA。
// ============================================================
var RC = MT2.RC = {};
RC.KEY = 'mt_recall';
RC.STEPS = [1, 3, 7, 14, 30];        // 间隔（天）
RC.STAGE = { u: '理解了', r: '记住了', m: '掌握了' };
RC.db = mtLoad(RC.KEY, { sessions: [], items: [], recalls: [] });
if (MT2.EXPORT_KEYS.indexOf(RC.KEY) < 0) MT2.EXPORT_KEYS.push(RC.KEY);

RC.save = function () { try { localStorage.setItem(RC.KEY, JSON.stringify(RC.db)); } catch (e) {} };
RC.day = function (d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
RC.addDays = function (ds, n) { var p = ds.split('-'); return RC.day(new Date(+p[0], p[1] - 1, +p[2] + n)); };
RC.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
RC.md = function (s) { return RC.esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[-*•]\s+/gm, '• ').replace(/\n/g, '<br>'); };
RC.norm = function (s) { return String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim(); };

// ---------- AI ----------
RC.ai = function (task, q, ctx) {
  var url = (window.AI_URL || 'https://chess-ai.pp-tracker-demo.workers.dev') + '/app';
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ app: 'recall', task: task, q: q, ctx: ctx || '' }) })
    .then(function (r) { return r.json().then(function (d) {
      if (!r.ok || !d.a) throw new Error(r.status === 429 ? '问得太快了，等几分钟再试。' : r.status === 403 ? 'AI 只在正式网站上可用。' : 'AI 暂时没有回答，请稍后再试。');
      return d.a; }); });
};
RC.json = function (a) {
  var s = String(a).replace(/```(?:json)?/g, ''), i = s.search(/[\[{]/), j = Math.max(s.lastIndexOf(']'), s.lastIndexOf('}'));
  if (i < 0 || j < i) throw new Error('AI 没有给出可用的结果，再试一次。');
  return JSON.parse(s.slice(i, j + 1));
};

// ---------- 数据 ----------
RC.lastSession = function () {
  var t = RC.day(), s = RC.db.sessions.filter(function (x) { return x.date < t; });
  return s.length ? s[s.length - 1] : null;
};
RC.todaySession = function () { var t = RC.day(); return RC.db.sessions.filter(function (x) { return x.date === t; }).pop() || null; };
RC.recalledToday = function () { var t = RC.day(); return RC.db.recalls.some(function (r) { return r.date === t; }); };
RC.due = function () { var t = RC.day(); return RC.db.items.filter(function (i) { return i.due && i.due <= t && i.stage !== 'm'; }); };
RC.counts = function () { var c = { u: 0, r: 0, m: 0 }; RC.db.items.forEach(function (i) { c[i.stage]++; }); return c; };
RC.item = function (id) { return RC.db.items.find(function (i) { return i.id === id; }); };
RC.addItem = function (o, session) {
  var it = { id: 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), en: o.en, zh: o.zh, example: o.example || '',
    kind: o.kind || 'expr', source: session ? session.source : '', added: RC.day(), stage: 'u', step: 0,
    due: RC.addDays(RC.day(), 1), log: [], sentences: [] };
  RC.db.items.push(it); RC.save(); return it;
};
// 复习结果：想起来了 → 下一档间隔；没想起来 → 回到明天
RC.grade = function (it, recalled) {
  var t = RC.day();
  it.log.push({ d: t, r: !!recalled });
  if (recalled) {
    if (it.stage === 'u' && it.added < t) it.stage = 'r';
    it.step = Math.min(it.step + 1, RC.STEPS.length - 1);
    it.due = RC.addDays(t, RC.STEPS[it.step]);
  } else { it.step = 0; it.due = RC.addDays(t, 1); }
  RC.save();
};
// 复习日里、不看提示、在新情境里用对 → 计一次；两次（不同天）→ 掌握了
RC.sentenceOk = function (it, sit, sentence, independent) {
  it.sentences.push({ d: RC.day(), sit: sit, s: sentence, ok: true, ind: !!independent });
  var days = {};
  it.sentences.forEach(function (x) { if (x.ok && x.ind && x.d > it.added) days[x.d] = 1; });
  if (it.stage === 'r' && Object.keys(days).length >= 2) { it.stage = 'm'; it.due = null; }
  RC.save();
};

// ---------- 页面 ----------
RC.el = function () { return document.getElementById('rc-body'); };
RC.set = function (html) { var b = RC.el(); b.innerHTML = html; window.scrollTo(0, 0); };
RC.busy = function (btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.t = btn.textContent; btn.textContent = 'AI 在看…'; } else if (btn.dataset.t) btn.textContent = btn.dataset.t; };
RC.val = function (id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; };

MT2.startRecall = function () { showScreen('recall'); RC.home(); };

RC.home = function () {
  var c = RC.counts(), last = RC.lastSession(), today = RC.todaySession(), due = RC.due();
  var steps = [];
  steps.push(['① 先回忆昨天', last ? (RC.recalledToday() ? '✓ 已完成' : '不看书，写出上次学的要点和表达') : '还没有学习记录', last && !RC.recalledToday() ? 'RC.recallStart()' : '', RC.recalledToday()]);
  steps.push(['② 读新内容，合上概括', today && today.summary ? '✓ 已完成：' + RC.esc(today.source || '') : '贴一段今天读的原文，读完合上，用自己的话说', 'RC.readStart()', today && today.summary]);
  steps.push(['③ 选今天的核心表达', RC.db.items.some(function (i) { return i.added === RC.day() && i.kind === 'expr'; }) ? '✓ 已选' : '一个核心表达 + 一两个单词', today ? 'RC.pickStart()' : '', RC.db.items.some(function (i) { return i.added === RC.day() && i.kind === 'expr'; })]);
  steps.push(['④ 提取练习', '只看中文和情境，自己写英文；三个不同情境各一句', RC.db.items.length ? 'RC.practiceList()' : '', false]);
  steps.push(['⑤ 间隔复习', due.length ? '今天到期 ' + due.length + ' 个' : '今天没有到期的', due.length ? 'RC.reviewStart()' : '', !due.length && RC.db.items.length > 0]);
  RC.set(
    '<div class="rc-stage">' +
      '<div><b>' + c.u + '</b><span>理解了</span><i>看到能懂</i></div>' +
      '<div><b>' + c.r + '</b><span>记住了</span><i>不看能想起</i></div>' +
      '<div><b>' + c.m + '</b><span>掌握了</span><i>能自然用出来</i></div>' +
    '</div>' +
    '<div class="ui-sec-h">今天</div><div class="ui-group">' + steps.map(function (s) {
      return '<div class="ui-row' + (s[2] ? ' ui-chev' : '') + '"' + (s[2] ? ' onclick="' + s[2] + '"' : '') + ' style="' + (s[2] || s[3] ? '' : 'opacity:.5') + '">' +
        '<div class="ui-txt"><div class="t" style="font-weight:600">' + s[0] + '</div><div class="d" style="font-size:12px;color:#6b7280;margin-top:3px">' + s[1] + '</div></div></div>';
    }).join('') + '</div>' +
    '<div class="ui-sec-h">我的表达</div><div class="ui-group">' +
      (RC.db.items.length ? RC.db.items.slice().reverse().slice(0, 40).map(function (i) {
        return '<div class="ui-row"><div class="ui-txt"><div><b>' + RC.esc(i.en) + '</b> <span class="rc-pill rc-' + i.stage + '">' + RC.STAGE[i.stage] + '</span></div>' +
          '<div style="font-size:12px;color:#6b7280">' + RC.esc(i.zh) + (i.due ? ' · 下次 ' + i.due.slice(5) : '') + '</div></div>' +
          '<button class="rc-mini" onclick="RC.practiceStart(\'' + i.id + '\')">练</button></div>';
      }).join('') : '<div class="ui-row"><div class="ui-txt" style="color:#6b7280;font-size:13px">还没有。从 ② 开始：贴一段今天读的内容。</div></div>') +
    '</div>' +
    '<div class="dm-hint" style="margin-top:18px">理解了 → 记住了：隔天不看提示能想起来<br>记住了 → 掌握了：在两天的复习里，不看提示在新情境里用对</div>'
  );
};

// ① 回忆上次
RC.recallStart = function () {
  var s = RC.lastSession(); if (!s) return RC.home();
  var its = RC.db.items.filter(function (i) { return i.added === s.date; });
  RC.set('<div class="dm-hint">上次（' + s.date.slice(5) + '）你读了' + (s.source ? '《' + RC.esc(s.source) + '》' : '一段内容') + (its.length ? '，选了 ' + its.length + ' 个表达' : '') + '。<br><b>先别看</b>，把你记得的写下来：作者说了什么、你学了哪些表达。中英文都行。</div>' +
    '<textarea id="rc-in" class="rc-ta" rows="7" placeholder="想到什么写什么，一句也行"></textarea>' +
    '<button class="dm-submit" onclick="RC.recallCheck(this)">写完了，对照一下</button>' +
    '<button class="dm-skip" onclick="RC.recallCheck(this, true)">完全想不起来（直接看原文）</button>');
};
RC.recallCheck = function (btn, blank) {
  var s = RC.lastSession(), mine = blank ? '' : RC.val('rc-in');
  if (!blank && !mine) return;
  var its = RC.db.items.filter(function (i) { return i.added === s.date; });
  var ctx = '原文：\n' + s.text + '\n\n用户当时的概括：' + (s.summary || '（无）') + '\n\n当时选的表达：' + its.map(function (i) { return i.en + '（' + i.zh + '）'; }).join('；');
  var show = function (fb) {
    RC.db.recalls.push({ date: RC.day(), of: s.date, text: mine, fb: fb || '' }); RC.save();
    RC.set((mine ? '<div class="dm-hint">你写的</div><div class="dm-yours">' + RC.esc(mine) + '</div>' : '') +
      (fb ? '<div class="dm-hint">AI 对照</div><div class="rc-fb">' + RC.md(fb) + '</div>' : '') +
      '<div class="dm-hint">原文</div><div class="dm-orig">' + RC.esc(s.text) + '</div>' +
      (its.length ? '<div class="dm-hint">当时的表达</div><div class="dm-orig">' + its.map(function (i) { return '<b>' + RC.esc(i.en) + '</b> — ' + RC.esc(i.zh); }).join('<br>') + '</div>' : '') +
      '<button class="dm-submit" onclick="RC.home()">好，继续今天的</button>');
  };
  if (blank) return show('');
  RC.busy(btn, true);
  RC.ai('check_recall', mine, ctx).then(show, function (e) { RC.busy(btn, false); alert(e.message); });
};

// ② 读新内容 → 合上 → 概括
RC.readStart = function () {
  var last = RC.db.sessions.length ? RC.db.sessions[RC.db.sessions.length - 1].source : '';
  RC.set('<div class="dm-hint">把今天读的一段英文贴进来（一段就好，别贪多）。先逐句读懂。</div>' +
    '<input id="rc-src" class="rc-in" placeholder="书名 / 来源，比如 The Master Key System Part 3" value="' + RC.esc(last || '') + '">' +
    '<textarea id="rc-text" class="rc-ta" rows="9" placeholder="粘贴原文"></textarea>' +
    '<button class="dm-submit" onclick="RC.readClose()">我读懂了，合上</button>');
};
RC.readClose = function () {
  var text = RC.val('rc-text'); if (text.length < 20) { alert('先贴一段原文'); return; }
  RC._draft = { date: RC.day(), source: RC.val('rc-src'), text: text };
  RC.set('<div class="dm-hint"><b>原文已经合上。</b>用你自己的话说这一段讲了什么：作者的观点、理由、你联想到的例子。中文、英文都行。</div>' +
    '<textarea id="rc-sum" class="rc-ta" rows="7" placeholder="用自己的话概括"></textarea>' +
    '<button class="dm-submit" onclick="RC.summaryCheck(this)">写完了，让 AI 看看</button>' +
    '<button class="dm-skip" onclick="RC.readPeek()">偷看一眼原文（会记下来）</button>');
};
RC.readPeek = function () {
  var d = RC._draft; d.peek = (d.peek || 0) + 1;
  var b = document.createElement('div'); b.className = 'dm-orig'; b.textContent = d.text;
  RC.el().insertBefore(b, RC.el().firstChild);
  setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 8000);
};
RC.summaryCheck = function (btn) {
  var d = RC._draft, sum = RC.val('rc-sum'); if (!sum) return;
  RC.busy(btn, true);
  RC.ai('check_summary', sum, '原文：\n' + d.text).then(function (fb) {
    d.summary = sum; d.fb = fb; RC.db.sessions.push(d); RC.save();
    RC.set('<div class="dm-hint">你的概括</div><div class="dm-yours">' + RC.esc(sum) + '</div>' +
      '<div class="dm-hint">AI 的反馈</div><div class="rc-fb">' + RC.md(fb) + '</div>' +
      '<div class="dm-hint">原文</div><div class="dm-orig">' + RC.esc(d.text) + '</div>' +
      '<button class="dm-submit" onclick="RC.pickStart()">下一步：选今天的核心表达</button>' +
      '<button class="dm-skip" onclick="RC.home()">先回首页</button>');
  }, function (e) { RC.busy(btn, false); alert(e.message); });
};

// ③ 选核心表达
RC.pickStart = function () {
  var s = RC.todaySession(); if (!s) return RC.readStart();
  RC.set('<div class="dm-hint">AI 正在从今天这段里挑值得主动掌握的表达…</div>');
  RC.ai('suggest', '从原文里挑表达', '原文：\n' + s.text).then(function (a) {
    var o = RC.json(a); RC._sug = (o.expressions || []).map(function (x) { x.kind = 'expr'; return x; }).concat((o.words || []).map(function (x) { x.kind = 'word'; return x; }));
    RC.pickShow();
  }, function (e) { RC._sug = []; RC.pickShow(e.message); });
};
RC.pickShow = function (err) {
  var sug = RC._sug || [];
  RC.set('<div class="dm-hint"><b>只选一个核心表达</b>，再加一两个单词就够了。贪多反而一个也记不住。</div>' +
    (err ? '<div class="rc-fb">' + RC.esc(err) + '</div>' : '') +
    '<div class="ui-group">' + sug.map(function (x, i) {
      return '<label class="ui-row" style="cursor:pointer"><input type="checkbox" data-i="' + i + '" style="width:20px;height:20px">' +
        '<div class="ui-txt"><div><b>' + RC.esc(x.en) + '</b> <span class="rc-pill">' + (x.kind === 'word' ? '单词' : '表达') + '</span></div>' +
        '<div style="font-size:12.5px;color:#6b7280">' + RC.esc(x.zh) + (x.example ? '<br><i>' + RC.esc(x.example) + '</i>' : '') + '</div></div></label>';
    }).join('') + '</div>' +
    '<div class="dm-hint">也可以自己加：</div>' +
    '<input id="rc-en" class="rc-in" placeholder="英文，比如 cling to"><input id="rc-zh" class="rc-in" placeholder="中文意思，比如 紧紧抓住、执着于">' +
    '<button class="dm-submit" onclick="RC.pickSave()">就练这些</button>');
};
RC.pickSave = function () {
  var s = RC.todaySession(), sug = RC._sug || [], added = [];
  Array.prototype.forEach.call(document.querySelectorAll('#rc-body input[type=checkbox]:checked'), function (c) { added.push(RC.addItem(sug[+c.dataset.i], s)); });
  var en = RC.val('rc-en'), zh = RC.val('rc-zh');
  if (en && zh) added.push(RC.addItem({ en: en, zh: zh, kind: 'expr' }, s));
  if (!added.length) { alert('至少选一个'); return; }
  var core = added.filter(function (i) { return i.kind === 'expr'; })[0] || added[0];
  RC.practiceStart(core.id);
};

// ④ 提取练习：中文 + 情境 → 自己写英文 → AI 判断（先给提示，不直接给答案）
RC.practiceList = function () {
  var t = RC.day(), list = RC.db.items.filter(function (i) { return i.stage !== 'm'; });
  list.sort(function (a, b) { return (b.added === t) - (a.added === t); });
  RC.set('<div class="dm-hint">选一个来练：只看中文，自己写出英文句子。</div><div class="ui-group">' + list.map(function (i) {
    var n = i.sentences.filter(function (x) { return x.d === t && x.ok; }).length;
    return '<div class="ui-row ui-chev" onclick="RC.practiceStart(\'' + i.id + '\')"><div class="ui-txt"><div>' + RC.esc(i.zh) + '</div><div style="font-size:12px;color:#6b7280">今天用对 ' + n + '/3 · ' + RC.STAGE[i.stage] + '</div></div></div>';
  }).join('') + '</div>');
};
RC.practiceStart = function (id, review) {
  var it = RC.item(id); if (!it) return RC.home();
  RC._p = { id: id, review: !!review, tries: 0, hinted: false };
  var used = it.sentences.map(function (x) { return x.sit; }).slice(-6).join('；');
  RC.set('<div class="dm-hint">正在想一个情境…</div>');
  RC.ai('situation', '目标表达：' + it.en + '（' + it.zh + '）', '已经用过的情境：' + (used || '无')).then(function (a) {
    var sit = ''; try { sit = RC.json(a).situation; } catch (e) { sit = a; }
    RC._p.sit = sit; RC.practiceShow();
  }, function () { RC._p.sit = '用这个意思说一句和你自己生活有关的话。'; RC.practiceShow(); });
};
RC.practiceShow = function (extra) {
  var p = RC._p, it = RC.item(p.id), t = RC.day();
  var n = it.sentences.filter(function (x) { return x.d === t && x.ok; }).length;
  RC.set('<div class="rc-card"><div class="rc-zh">' + RC.esc(it.zh) + '</div>' +
    '<div class="rc-sit">情境：' + RC.esc(p.sit) + '</div></div>' +
    '<div class="dm-hint">不看英文，用上面这个意思写一句英文（今天已用对 ' + n + ' 次，目标 3 次、3 个不同情境）</div>' +
    (extra || '') +
    '<textarea id="rc-s" class="rc-ta" rows="3" placeholder="Write your sentence"></textarea>' +
    '<button class="dm-submit" onclick="RC.practiceCheck(this)">检查</button>' +
    '<button class="dm-skip" onclick="RC.practiceReveal()">想不起这个表达，给我看英文</button>');
  var ta = document.getElementById('rc-s'); if (ta) ta.focus();
};
RC.practiceReveal = function () {
  var p = RC._p, it = RC.item(p.id); p.hinted = true;
  RC.practiceShow('<div class="rc-fb">英文是 <b>' + RC.esc(it.en) + '</b>' + (it.example ? '<br><i>' + RC.esc(it.example) + '</i>' : '') + '<br>看一眼就好，现在自己造句。</div>');
};
RC.practiceCheck = function (btn) {
  var p = RC._p, it = RC.item(p.id), s = RC.val('rc-s'); if (!s) return;
  p.tries++; RC.busy(btn, true);
  RC.ai('check_sentence', s, '目标表达：' + it.en + '（' + it.zh + '）\n情境：' + p.sit + '\n这是第 ' + p.tries + ' 次尝试').then(function (a) {
    var r; try { r = RC.json(a); } catch (e) { r = { ok: false, feedback: a }; }
    if (r.ok) {
      var independent = !p.hinted && p.tries === 1;
      if (p.review) { RC.sentenceOk(it, p.sit, s, independent); }
      else it.sentences.push({ d: RC.day(), sit: p.sit, s: s, ok: true, ind: independent }), RC.save();
      var n = it.sentences.filter(function (x) { return x.d === RC.day() && x.ok; }).length;
      RC.set('<div class="rc-ok">✓ 用对了</div><div class="dm-yours">' + RC.esc(s) + '</div>' +
        (r.feedback ? '<div class="rc-fb">' + RC.md(r.feedback) + '</div>' : '') +
        (r.better ? '<div class="dm-hint">更自然的说法</div><div class="dm-orig">' + RC.esc(r.better) + '</div>' : '') +
        (it.stage === 'm' ? '<div class="rc-ok">🎉 「' + RC.esc(it.en) + '」进入「掌握了」</div>' : '') +
        (p.review ? '<button class="dm-submit" onclick="RC.reviewNext()">下一个</button>'
          : (n < 3 ? '<button class="dm-submit" onclick="RC.practiceStart(\'' + it.id + '\')">换个情境再来（' + n + '/3）</button>' : '<div class="dm-hint">今天三个情境都用对了。明天会先让你不看提示回忆它。</div>') +
            '<button class="dm-skip" onclick="RC.home()">回到提取训练首页</button>'));
    } else {
      // 第一次错：只给提示；第二次错：给更自然的版本
      var more = p.tries >= 2 && r.better ? '<div class="dm-hint">参考</div><div class="dm-orig">' + RC.esc(r.better) + '</div><div class="dm-hint">看完把它合上，自己再写一遍。</div>' : '';
      p.hinted = p.hinted || p.tries >= 2;
      RC.practiceShow('<div class="rc-fb"><b>还差一点：</b>' + RC.md(r.feedback || '') + (r.hint ? '<br>提示：' + RC.md(r.hint) : '') + '</div>' + more);
    }
  }, function (e) { RC.busy(btn, false); alert(e.message); });
};

// ⑤ 间隔复习：先不看提示想起英文 → 再在新情境里造句
RC.reviewStart = function () { RC._q = RC.due().map(function (i) { return i.id; }); RC.reviewNext(); };
RC.reviewNext = function () {
  var id = (RC._q || []).shift(); if (!id) { RC.set('<div class="rc-ok">今天的复习做完了</div><button class="dm-submit" onclick="RC.home()">回到提取训练首页</button>'); return; }
  var it = RC.item(id); RC._r = id;
  RC.set('<div class="dm-hint">复习 · 还剩 ' + RC._q.length + ' 个 · 不看提示，先自己想</div>' +
    '<div class="rc-card"><div class="rc-zh">' + RC.esc(it.zh) + '</div></div>' +
    '<div class="dm-hint">这个意思的英文表达是？</div>' +
    '<input id="rc-a" class="rc-in" placeholder="英文表达" autocomplete="off" autocapitalize="off" spellcheck="false" onkeydown="if(event.key===\'Enter\')RC.reviewCheck()">' +
    '<button class="dm-submit" onclick="RC.reviewCheck()">确定</button>' +
    '<button class="dm-skip" onclick="RC.reviewCheck(true)">想不起来</button>');
  document.getElementById('rc-a').focus();
};
RC.reviewCheck = function (blank) {
  var it = RC.item(RC._r), a = blank ? '' : RC.val('rc-a');
  var target = RC.norm(it.en), mine = RC.norm(a);
  var close = !!mine && (mine === target || mine.indexOf(target) >= 0 || target.indexOf(mine) >= 0 && mine.length >= target.length * 0.7);
  RC.set('<div class="rc-card"><div class="rc-zh">' + RC.esc(it.zh) + '</div><div class="rc-en">' + RC.esc(it.en) + '</div>' +
    (it.example ? '<div class="rc-sit"><i>' + RC.esc(it.example) + '</i></div>' : '') + '</div>' +
    (a ? '<div class="dm-hint">你写的：' + RC.esc(a) + (close ? ' ✓' : '') + '</div>' : '') +
    '<div class="dm-hint">你刚才是不看提示自己想起来的吗？（只能你自己判断）</div>' +
    '<div class="dm-gist-btns"><button onclick="RC.reviewGrade(true)">想起来了</button><button onclick="RC.reviewGrade(false)">没想起来</button></div>');
  if (close) document.querySelector('.dm-gist-btns button').classList.add('on');
};
RC.reviewGrade = function (ok) {
  var it = RC.item(RC._r); RC.grade(it, ok);
  if (ok && it.stage !== 'm') { RC.practiceStart(it.id, true); return; }   // 想起来了 → 新情境造句，争取「掌握了」
  RC.reviewNext();
};

// 屏幕与首页入口
MT2.SCREENS.push('recall');
(function () {
  var prev = handleBack;
  handleBack = function () { if (currentScreen === 'recall') { showHome(); return true; } return prev(); };
})();
