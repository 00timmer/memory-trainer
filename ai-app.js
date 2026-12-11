// 编码速度训练的 AI 记忆教练（共用组件见 ai.js）
(function () {
  function ctx() {
    var out = [];
    try {
      if (typeof MT2.renderDashboard === 'function' && document.getElementById('mt-dash-body')) MT2.renderDashboard();
      var t = (document.getElementById('mt-dash-body') || {}).innerText || '';
      if (t) out.push('仪表盘：\n' + t.slice(0, 2500));
      if (typeof currentDeckId !== 'undefined' && typeof getFilteredCodes === 'function') {
        var s = MT2.deckSummary(currentDeckId, getFilteredCodes(), 'fwd');
        out.push('当前牌组：' + currentDeckId + (s.wrongItems && s.wrongItems.length ? '\n错项：' + s.wrongItems.slice(0, 30).join(', ') : ''));
      }
    } catch (e) {}
    return out.join('\n\n');
  }
  window.AI_APP = {
    app: 'memory', title: '记忆教练', placeholder: '比如：37 的图像总想不起来，换个什么好？',
    chips: [
      { label: '看看我的训练数据', q: '根据我的仪表盘数据，现在最该练什么？给 3 条具体建议。' },
      { label: '帮错项想新图像', q: '针对我的错项，各给一个更生动、更不容易混的图像建议。' },
      { label: '明天怎么安排', q: '帮我安排明天 15 分钟的训练。' }
    ],
    context: ctx
  };
})();
