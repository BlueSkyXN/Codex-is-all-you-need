// 原生 DOM 小图。只替换传入的专用容器；样式见 dashboard.css。
const dashboardCharts = (() => {
  function add(parent, tag, name, text) {
    const el = parent.ownerDocument.createElement(tag);
    el.className = name;
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  }

  // 点阵里每个点代表一个单位。单列超过五点、遇到小数或负数时，整组只列读数。
  function series(host, readings, mode = 'ticks') {
    host.replaceChildren();
    if (!readings?.length) {
      host.textContent = '未提供历史记录';
      return;
    }
    const list = add(host, 'ol', 'dn-series');
    const numbers = readings.map(item => item.value).filter(value => value !== null);
    const drawable = numbers.every(value => Number.isFinite(value) && value >= 0);
    const peak = drawable ? Math.max(0, ...numbers) : 0;
    const dots = mode === 'dots' && peak <= 5 && numbers.every(Number.isInteger);
    for (const { label, value } of readings) {
      const column = add(list, 'li', '');
      add(column, 'span', 'dn-period', label);
      if (!Number.isFinite(value)) {
        add(column, 'span', 'dn-missing', value === null ? '缺报' : '无效');
        continue;
      }
      add(column, 'span', 'dn-reading', value);
      if (!drawable || value === 0) continue;
      if (dots) {
        for (let i = 0; i < value; i++) add(column, 'i', 'dn-dot').setAttribute('aria-hidden', 'true');
      } else if (mode === 'ticks') {
        const bar = add(column, 'i', 'dn-tick');
        bar.setAttribute('aria-hidden', 'true');
        bar.style.height = (value / peak * 35) + 'px';
      }
    }
  }

  // 仅表示部分占整体。保留原始分子和分母，异常时不给出有误导性的满条。
  function share(host, part, total) {
    host.replaceChildren();
    if (!Number.isFinite(part) || !Number.isFinite(total)) {
      host.textContent = '缺少有效读数';
      return;
    }
    const pair = part + ' / ' + total;
    if (part < 0 || total < 0 || part > total) {
      host.textContent = pair + ' · 请核对范围';
      return;
    }
    if (total === 0) {
      host.textContent = '没有可统计的记录';
      return;
    }
    add(host, 'span', 'dn-ratio', pair);
    const track = add(host, 'span', 'dn-track');
    track.setAttribute('aria-hidden', 'true');
    add(track, 'i', '').style.width = (part / total * 100) + '%';
  }

  return { series, share };
})();
