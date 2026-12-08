'use strict';

const { fleet, events, curves, parts } = window.sentinelData;
const engines = new Map(fleet.map(engine => [engine.id, engine]));
const histories = new Map(events.map(event => [event.unit, event]));
const byRisk = [...fleet].sort((a, b) => a.rul - b.rul);
const flagged = byRisk.filter(engine => engine.level !== 'ok');
const levels = { ok: '정상', warn: '주의', red: '위험' };
const counts = Object.fromEntries(Object.keys(levels).map(level => [
  level, fleet.filter(engine => engine.level === level).length,
]));
const planLabels = { pending: '점검 대기', done: '점검 완료' };
const pages = { overview: '운영 현황', fleet: '엔진 목록', alerts: '이상 알림', plan: '정비 계획' };
const icons = {
  brand: '<path d="M12 2.8 20 6v5.9c0 4.8-3.5 7.8-8 9.4-4.5-1.6-8-4.6-8-9.4V6z"/><path d="M6.5 12h3l1.6-3.7 2.2 6.7 1.2-3h3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  engine: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="m12 10-2-5m4 7 5-2m-7 4 2 5m-4-7-5 2"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8m-8 12a2 2 0 0 0 4 0"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h3m3 0h2"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  warn: '<path d="M10.3 4.5a2 2 0 0 1 3.4 0l7.4 13a2 2 0 0 1-1.7 3H4.6a2 2 0 0 1-1.7-3zM12 9v4m0 4h.01"/>',
  risk: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};

function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
}
function hydrateIcons(root) {
  root.querySelectorAll('[data-icon]').forEach(element => {
    element.innerHTML = icon(element.dataset.icon);
  });
}
function readRecords(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function writeRecords(key, records) {
  try {
    localStorage.setItem(key, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}
const keys = { alerts: 'sentinel-fleet-alerts-v1', plan: 'sentinel-fleet-plan-v1' };
let acknowledgements = readRecords(keys.alerts);
let plans = readRecords(keys.plan);
let currentPage = 'overview';
let filter = 'all';
let search = '';
let order = 'rul';
let page = 0;
let engineId = flagged[0].id;
let range = 100;
let toastTimer;
let chartObservers = [];

const main = document.querySelector('#main');
const detail = document.querySelector('#detail');
detail.setAttribute('aria-labelledby', 'detail-title');
const engineName = id => 'ENG-' + String(id).padStart(3, '0');
const formatRul = rul => rul.toFixed(1);
const moduleName = engine => parts[engine.part] || '정보 없음';
const levelBadge = engine => '<span class="badge ' + engine.level + '"><i></i>' + levels[engine.level] + '</span>';
const engineButton = engine => '<button type="button" class="engine-link" data-engine="' + engine.id + '">' + engineName(engine.id) + '</button>';
const csvButton = '<button type="button" class="button" data-action="csv"><span data-icon="download"></span>CSV 다운로드</button>';

function notify(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
}

function refreshBadge() {
  const pending = flagged.filter(engine => !acknowledgements[engine.id]).length;
  const badge = document.querySelector('#nav-count');
  badge.textContent = pending || '';
  badge.hidden = !pending;
  document.querySelector('#top-dot').hidden = !pending;
}

function pageHead(title, description, action = '') {
  return '<header class="page-head"><div><h1>' + title + '</h1><p>' + description + '</p></div>' + action + '</header>';
}

function renderOverview() {
  const tiles = [
    ['cyan', 'engine', '전체 엔진', fleet.length, 'FD004 시험 데이터', 'all'],
    ['ok', 'check', '정상', counts.ok, 'RUL 80사이클 이상', 'ok'],
    ['warn', 'warn', '주의', counts.warn, 'RUL 40 초과 · 80 미만', 'warn'],
    ['red', 'risk', '위험', counts.red, 'RUL 40사이클 이하', 'red'],
  ];
  const okAngle = 360 * counts.ok / fleet.length;
  const warnAngle = okAngle + 360 * counts.warn / fleet.length;
  main.innerHTML = `
    <section class="hero">
      <canvas id="turbine" aria-hidden="true"></canvas>
      <div class="hero-copy"><p class="eyebrow">SENTINEL / FLEET OPERATIONS</p><h1>운영 현황</h1><p>엔진 상태와 예측 잔여수명을 한눈에 확인하세요.</p></div>
    </section>
    <section class="kpis" aria-label="엔진 상태 요약">${tiles.map(([color, symbol, title, number, caption, mode]) => `
      <button type="button" class="kpi" data-fleet="${mode}"><span class="kpi-top"><span class="kpi-icon ${color}" data-icon="${symbol}"></span>${title}</span><strong>${number}<small>대</small></strong><p>${caption}</p></button>`).join('')}
    </section>
    <div class="grid">
      <section class="panel">
        <div class="panel-head"><div><h2>예측 잔여수명 추이</h2><p>엔진별 GRU 모델 예측값</p></div>
          <div class="chart-tools"><select id="chart-engine" aria-label="추이 확인 엔진">${byRisk.filter(engine => curves[engine.id]).map(engine => '<option value="' + engine.id + '"' + (engine.id === engineId ? ' selected' : '') + '>' + engineName(engine.id) + '</option>').join('')}</select>
            <div class="segmented" aria-label="추이 범위 (사이클)">${[50, 100, 0].map(value => '<button type="button" data-range="' + value + '" aria-pressed="' + (range === value) + '">' + (value || '전체') + '</button>').join('')}</div>
          </div>
        </div>
        <div id="overview-chart"></div>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h2>엔진 상태 분포</h2><p>최종 관측 시점의 RUL 기준</p></div></div>
        <div class="distribution-body">
          <div class="donut" style="background:conic-gradient(var(--green) 0deg ${okAngle - 1}deg,#121923 ${okAngle - 1}deg ${okAngle + 1}deg,var(--amber) ${okAngle + 1}deg ${warnAngle - 1}deg,#121923 ${warnAngle - 1}deg ${warnAngle + 1}deg,var(--red) ${warnAngle + 1}deg 358deg,#121923 358deg)"><div><strong>${fleet.length}</strong><small>전체 엔진</small></div></div>
          <ul class="distribution-list">${Object.entries(levels).map(([level, name]) => `<li><button type="button" data-fleet="${level}"><i class="${level}"></i>${name}<b>${counts[level]}대</b></button></li>`).join('')}</ul>
        </div>
      </section>
    </div>
    <section class="panel">
      <div class="panel-head"><div><h2>우선 점검 대상</h2><p>예측 잔여수명이 짧은 위험 엔진</p></div><a href="#fleet/red" class="button subtle">위험 엔진 전체 보기</a></div>
      ${engineTable(byRisk.slice(0, 5))}
    </section>`;
  const turbine = main.querySelector('#turbine');
  observe(turbine, () => drawTurbine(turbine));
  renderOverviewChart();
}

function engineTable(rows) {
  return `<div class="table-wrap"><table><thead><tr><th scope="col">엔진</th><th scope="col">상태</th><th scope="col">예측 RUL</th><th scope="col">점검 후보 모듈</th><th scope="col">정비 상태</th></tr></thead><tbody>${rows.map(engine => `
    <tr><td>${engineButton(engine)}</td><td>${levelBadge(engine)}</td><td class="mono ${engine.level}">${formatRul(engine.rul)} <small>cycles</small></td><td>${moduleName(engine)}</td><td>${planLabels[plans[engine.id]?.status] || '미등록'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">조건에 맞는 엔진이 없습니다.</td></tr>'}</tbody></table></div>`;
}

function filterControl(options, name) {
  return '<select id="filter" aria-label="' + name + '">' + Object.entries(options).map(([value, label]) =>
    '<option value="' + value + '"' + (value === filter ? ' selected' : '') + '>' + label + '</option>').join('') + '</select>';
}

function matchesSearch(engine) {
  const query = search.toLowerCase().trim();
  return engineName(engine.id).toLowerCase().includes(query) || String(engine.id).includes(query) || moduleName(engine).toLowerCase().includes(query);
}

function filteredRows() {
  if (currentPage === 'alerts') {
    return flagged.filter(engine => matchesSearch(engine) && (
      filter === 'all' || filter === engine.level || (filter === 'pending' && !acknowledgements[engine.id]) ||
      (filter === 'seen' && acknowledgements[engine.id])
    ));
  }
  if (currentPage === 'plan') {
    return byRisk.filter(engine => plans[engine.id] && (filter === 'all' || filter === plans[engine.id].status) && matchesSearch(engine));
  }
  const list = order === 'id' ? fleet : byRisk;
  return list.filter(engine => (filter === 'all' || filter === engine.level) && matchesSearch(engine));
}

function alertTable(rows) {
  return `<div class="table-wrap"><table><thead><tr><th scope="col">엔진</th><th scope="col">알림 등급</th><th scope="col">예측 RUL</th><th scope="col">등급 감지 시점</th><th scope="col">확인 상태</th></tr></thead><tbody>${rows.map(engine => {
    const history = histories.get(engine.id);
    const detected = engine.level === 'red' ? history?.dangerSince : history?.warnSince;
    const action = acknowledgements[engine.id] ? '확인 완료' : '<button class="button" data-ack="' + engine.id + '">확인 처리</button>';
    return `<tr><td>${engineButton(engine)}</td><td>${levelBadge(engine)}</td><td class="mono">${formatRul(engine.rul)} cycles</td><td class="mono">${detected == null ? '미기록' : 'Cycle ' + detected}</td><td>${action}</td></tr>`;
  }).join('') || '<tr><td colspan="5" class="empty">조건에 맞는 알림이 없습니다.</td></tr>'}</tbody></table></div>`;
}

function planTable(rows) {
  return `<div class="table-wrap"><table><thead><tr><th scope="col">엔진</th><th scope="col">예측 RUL</th><th scope="col">점검 후보 모듈</th><th scope="col">등록일</th><th scope="col">상태</th><th scope="col">처리</th></tr></thead><tbody>${rows.map(engine => {
    const record = plans[engine.id];
    const action = record.status === 'pending' ? '점검 완료 처리' : '대기로 되돌리기';
    return `<tr><td>${engineButton(engine)}</td><td class="mono ${engine.level}">${formatRul(engine.rul)} cycles</td><td>${moduleName(engine)}</td><td class="mono">${new Date(record.at).toLocaleDateString('ko-KR')}</td><td>${planLabels[record.status]}</td><td><button class="button" data-plan-toggle="${engine.id}">${action}</button></td></tr>`;
  }).join('') || '<tr><td colspan="6" class="empty">표시할 점검 계획이 없습니다. 엔진 상세에서 점검 계획을 등록할 수 있습니다.</td></tr>'}</tbody></table></div>`;
}

function renderListing() {
  const config = {
    fleet: ['모든 엔진의 상태와 예상 점검 모듈을 조회합니다.', { all: '전체 등급', ...levels }],
    alerts: ['주의·위험 등급의 엔진을 확인하고 알림을 처리합니다.', { all: '전체 알림', pending: '미확인', seen: '확인 완료', warn: '주의', red: '위험' }],
    plan: ['등록한 엔진의 점검 대기와 완료 상태를 관리합니다.', { all: '전체 상태', ...planLabels }],
  }[currentPage];
  main.innerHTML = pageHead(pages[currentPage], config[0], currentPage === 'plan' ? '<a class="button" href="#fleet">엔진 찾아보기</a>' : csvButton) +
    `<section class="panel"><div class="filters"><input type="search" id="search" class="search" aria-label="엔진 검색" placeholder="엔진 번호 또는 모듈 검색">${filterControl(config[1], '목록 필터')}${currentPage === 'fleet' ? '<select id="order" aria-label="정렬"><option value="rul">잔여수명 짧은 순</option><option value="id">엔진 번호 순</option></select>' : ''}</div><div id="listing"></div>${currentPage === 'plan' ? '<p class="table-note">점검 처리 기록은 현재 브라우저에 저장됩니다.</p>' : ''}</section>`;
  main.querySelector('#search').value = search;
  if (currentPage === 'fleet') main.querySelector('#order').value = order;
  renderRows();
}

function renderRows() {
  const rows = filteredRows();
  const size = 12;
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  page = Math.min(page, totalPages - 1);
  const visible = rows.slice(page * size, (page + 1) * size);
  const table = { fleet: engineTable, alerts: alertTable, plan: planTable }[currentPage](visible);
  main.querySelector('#listing').innerHTML = table +
    `<div class="pager"><div>${rows.length}건 · ${page + 1} / ${totalPages} 페이지</div><span><button class="button" data-page="-1" ${page === 0 ? 'disabled' : ''}>이전</button><button class="button" data-page="1" ${page + 1 === totalPages ? 'disabled' : ''}>다음</button></span></div>`;
}

function renderRoute() {
  const [section, mode] = location.hash.slice(1).split('/');
  if (section === 'main') return;
  chartObservers.forEach(observer => observer.disconnect());
  chartObservers = [];
  currentPage = Object.hasOwn(pages, section) ? section : 'overview';
  filter = currentPage === 'fleet' && Object.hasOwn(levels, mode) ? mode : 'all';
  search = '';
  order = 'rul';
  page = 0;
  document.querySelector('#crumb').textContent = pages[currentPage];
  document.querySelectorAll('[data-nav]').forEach(link => {
    if (link.dataset.nav === currentPage) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (currentPage === 'overview') renderOverview();
  else renderListing();
  hydrateIcons(main);
  refreshBadge();
}

function showEngine(id, refresh = false) {
  const engine = engines.get(id);
  const record = plans[id];
  detail.innerHTML = `
    <div class="detail-top"><div><p class="eyebrow">엔진 상세</p><h2 id="detail-title">${engineName(id)}</h2></div><button type="button" class="icon-button" data-action="close" aria-label="상세 닫기"><span data-icon="close"></span></button></div>
    <dl class="details"><div><dt>상태</dt><dd>${levelBadge(engine)}</dd></div><div><dt>예측 잔여수명</dt><dd class="mono">${formatRul(engine.rul)} cycles</dd></div><div><dt>점검 후보 모듈</dt><dd>${moduleName(engine)}</dd></div></dl>
    <div id="detail-chart"></div>
    <p class="detail-note">점검 후보는 시뮬레이션에서 변화가 가장 컸던 센서가 속한 모듈입니다.</p>
    <div class="detail-foot">${record ? '<span class="badge neutral">' + planLabels[record.status] + '</span>' : '<button type="button" class="button primary" data-register="' + id + '">점검 계획 등록</button>'}</div>`;
  hydrateIcons(detail);
  if (!refresh) detail.showModal();
  mountChart(detail.querySelector('#detail-chart'), id, 100, false);
  if (refresh) detail.querySelector('[data-action="close"]').focus();
}

function renderOverviewChart() {
  mountChart(main.querySelector('#overview-chart'), engineId, range, true);
}

function mountChart(target, id, limit, overview) {
  const engine = engines.get(id);
  const curve = curves[id];
  target.chartObserver?.disconnect();
  target.innerHTML = (overview ? '<div class="chart-current"><strong>' + formatRul(engine.rul) + '</strong><small>cycles · 최근 예측</small></div>' : '') +
    (curve ? '<div class="chart"><canvas role="img" aria-label="' + engineName(id) + ' 예측 잔여수명 선 그래프"></canvas><span class="tooltip" hidden></span></div><div class="legend"><span><i class="cyan"></i>예측 RUL</span><span><i class="warn"></i>주의 기준 80</span><span><i class="red"></i>위험 기준 40</span></div>' :
      '<div class="chart"><div class="chart-empty">이 엔진은 마지막 관측 시점의 예측값만 제공됩니다.</div></div>');
  if (!curve) return;
  const canvas = target.querySelector('canvas');
  const start = limit ? Math.max(0, curve.c.length - limit) : 0;
  const series = { x: curve.c.slice(start), y: curve.p.slice(start) };
  const tooltip = target.querySelector('.tooltip');
  const paint = () => drawChart(canvas, series, target.hoverIndex);
  target.hoverIndex = null;
  target.chartObserver = observe(canvas, paint, overview);
  canvas.addEventListener('pointermove', event => {
    const width = canvas.clientWidth;
    const plotWidth = width - 52;
    if (plotWidth <= 0) return;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    const position = Math.max(0, Math.min(1, (x - 34) / plotWidth));
    const index = Math.round(position * (series.x.length - 1));
    target.hoverIndex = index;
    tooltip.hidden = false;
    tooltip.textContent = 'Cycle ' + series.x[index] + ' · RUL ' + formatRul(series.y[index]);
    tooltip.style.left = Math.max(0, Math.min(x + 8, width - tooltip.offsetWidth)) + 'px';
    tooltip.style.top = '8px';
    paint();
  });
  canvas.addEventListener('pointerleave', () => {
    target.hoverIndex = null;
    tooltip.hidden = true;
    paint();
  });
}

function observe(canvas, draw, track = true) {
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  if (track) chartObservers.push(observer);
  draw();
  return observer;
}

function canvasContext(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return null;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  context.scale(scale, scale);
  return { context, width, height };
}

function drawChart(canvas, series, hoverIndex) {
  const surface = canvasContext(canvas);
  if (!surface) return;
  const { context: ctx, width, height } = surface;
  const left = 34, right = width - 18, top = 9, bottom = height - 23;
  const x = i => left + (right - left) * i / Math.max(1, series.x.length - 1);
  const y = value => bottom - value / 140 * (bottom - top);
  const line = (color, points, dash = []) => {
    ctx.beginPath();
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    points.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  ctx.font = '11px monospace';
  ctx.fillStyle = '#9aabc0';
  ctx.textAlign = 'right';
  for (const tick of [0, 40, 80, 120]) {
    line(tick === 40 ? '#a65060' : tick === 80 ? '#8a6a42' : '#2c3747', [[left, y(tick)], [right, y(tick)]], [40, 80].includes(tick) ? [4, 4] : []);
    ctx.fillText(String(tick), left - 7, y(tick) + 4);
  }
  ctx.textAlign = 'center';
  for (let step = 0; step <= 4; step++) {
    const i = Math.round(step * (series.x.length - 1) / 4);
    ctx.fillText(String(series.x[i]), x(i), height - 5);
  }
  const points = series.y.map((value, i) => [x(i), y(value)]);
  const fade = ctx.createLinearGradient(0, top, 0, bottom);
  fade.addColorStop(0, '#44e0df44');
  fade.addColorStop(1, '#44e0df05');
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  points.forEach(point => ctx.lineTo(...point));
  ctx.lineTo(right, bottom);
  ctx.closePath();
  ctx.fillStyle = fade;
  ctx.fill();
  ctx.lineWidth = 2;
  line('#54dfdf', points);
  const active = hoverIndex ?? points.length - 1;
  if (hoverIndex != null) {
    ctx.lineWidth = 1;
    line('#829bab', [[x(active), top], [x(active), bottom]], [3, 3]);
  }
  ctx.beginPath();
  ctx.arc(...points[active], 3.5, 0, 2 * Math.PI);
  ctx.fillStyle = '#b0ffff';
  ctx.fill();
}

function drawTurbine(canvas) {
  const surface = canvasContext(canvas);
  if (!surface) return;
  const { context: ctx, width, height } = surface;
  const center = [width * .71, height * .54];
  const radius = Math.max(46, height * .67);
  const gridFade = ctx.createLinearGradient(0, 0, width, 0);
  gridFade.addColorStop(0, '#5bb9c900');
  gridFade.addColorStop(.55, '#5bb9c930');
  gridFade.addColorStop(1, '#5bb9c975');
  ctx.strokeStyle = gridFade;
  ctx.lineWidth = .65;
  ctx.beginPath();
  for (let x = 5; x < width; x += 19) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
  for (let y = 7; y < height; y += 19) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
  ctx.stroke();
  ctx.translate(...center);
  ctx.rotate(-.16);
  ctx.scale(1.08, .83);
  for (const fraction of [1.22, 1.12, 1.04, 1, .95, .88, .42, .32, .19]) {
    ctx.beginPath();
    ctx.strokeStyle = fraction <= 1 && fraction >= .88 ? '#5be9ef91' : '#5bc6d950';
    ctx.arc(0, 0, radius * fraction, 0, 2 * Math.PI);
    ctx.stroke();
  }
  for (let blade = 0; blade < 22; blade++) {
    ctx.save();
    ctx.rotate(2 * Math.PI * blade / 22);
    ctx.beginPath();
    ctx.moveTo(radius * .32, 0);
    ctx.bezierCurveTo(radius * .52, -radius * .015, radius * .68, -radius * .19, radius * .88, -radius * .17);
    ctx.lineTo(radius * .89, -radius * .06);
    ctx.quadraticCurveTo(radius * .62, radius * .14, radius * .32, radius * .075);
    ctx.closePath();
    ctx.fillStyle = blade % 3 ? '#5ee4e61e' : '#5ee4e638';
    ctx.strokeStyle = '#65ddeb8c';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = '#9bf1f58a';
  ctx.beginPath();
  ctx.moveTo(-radius * 1.72, 0); ctx.lineTo(radius * 1.55, 0);
  ctx.moveTo(0, -radius * 1.46); ctx.lineTo(0, radius * 1.42);
  ctx.stroke();
}

function downloadCsv() {
  const rows = filteredRows();
  const fields = ['engine', 'status', 'predicted_rul_cycles', 'suggested_module'];
  if (currentPage === 'alerts') fields.push('acknowledged');
  const escape = value => '"' + String(value).replaceAll('"', '""') + '"';
  const lines = rows.map(engine => {
    const values = [engineName(engine.id), levels[engine.level], formatRul(engine.rul), moduleName(engine)];
    if (currentPage === 'alerts') values.push(acknowledgements[engine.id] ? 'yes' : 'no');
    return values.map(escape).join(',');
  });
  const blob = new Blob(['\uFEFF' + [fields.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'sentinel-' + currentPage + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify(rows.length + '건을 CSV로 내보냈습니다.');
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (data.fleet) location.hash = 'fleet/' + data.fleet;
  if (data.range !== undefined) {
    range = Number(data.range);
    main.querySelectorAll('[data-range]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    renderOverviewChart();
  }
  if (data.engine) showEngine(Number(data.engine));
  if (data.ack) {
    acknowledgements[data.ack] = true;
    const saved = writeRecords(keys.alerts, acknowledgements);
    refreshBadge();
    renderRows();
    notify(saved ? '알림을 확인 처리했습니다.' : '이 탭에서 알림을 확인 처리했습니다.');
  }
  if (data.register || data.planToggle) {
    const id = Number(data.register || data.planToggle);
    const previous = plans[id];
    plans[id] = { at: previous?.at || Date.now(), status: previous?.status === 'pending' ? 'done' : 'pending' };
    const saved = writeRecords(keys.plan, plans);
    if (currentPage === 'overview') { renderRoute(); }
    else renderRows();
    if (data.register) {
      detail.querySelector('#detail-chart').chartObserver?.disconnect();
      showEngine(id, true);
    }
    notify(saved ? '점검 상태를 저장했습니다.' : '이 탭에서 점검 상태를 변경했습니다.');
  }
  if (data.page) {
    page += Number(data.page);
    renderRows();
  }
  if (data.action === 'close') detail.close();
  if (data.action === 'csv') downloadCsv();
});

main.addEventListener('input', event => {
  if (event.target.id !== 'search') return;
  search = event.target.value;
  page = 0;
  renderRows();
});

main.addEventListener('change', event => {
  if (event.target.id === 'chart-engine') {
    engineId = Number(event.target.value);
    renderOverviewChart();
  } else if (['filter', 'order'].includes(event.target.id)) {
    if (event.target.id === 'filter') filter = event.target.value;
    else order = event.target.value;
    page = 0;
    renderRows();
  }
});

detail.addEventListener('close', () => detail.querySelector('#detail-chart')?.chartObserver?.disconnect());
window.addEventListener('hashchange', renderRoute);
window.addEventListener('storage', event => {
  if (![keys.alerts, keys.plan, null].includes(event.key)) return;
  acknowledgements = readRecords(keys.alerts);
  plans = readRecords(keys.plan);
  refreshBadge();
  if (currentPage === 'overview') renderRoute();
  else renderRows();
});
hydrateIcons(document);
if (location.hash === '#main') history.replaceState(null, '', '#overview');
renderRoute();
