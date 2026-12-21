/* ============================================================
   Painel de Prazos · versão demo (sem backend)
   Toda a persistência é localStorage. Dados fictícios.
   Melhorias aplicadas a partir da auditoria: ver docs/IMPROVEMENTS.md
   ============================================================ */

import {
  seedState, DEFAULT_CONFIG, uid, todayISO, addDays, parseISO, diffDays,
  fmtDate, fmtMonthYear, fmtMoney, processFromForm,
} from './data.js';

const STORAGE_KEY = 'prazos-demo:v1';
const THEME_KEY = 'prazos-demo:theme';

let themePreference = 'system';
function themeLabel() {
  return `Tema: ${themePreference === 'light' ? 'claro' : themePreference === 'dark' ? 'escuro' : 'sistema'}`;
}
function applyTheme() {
  const resolved = themePreference === 'system'
    ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : themePreference;
  document.documentElement.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0B1426' : '#14213D');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const NAV = [
  { id: 'dashboard', label: 'Visão geral', group: 'primary' },
  { id: 'avisos', label: 'Quadro de Avisos', group: 'primary' },
  { id: 'processos', label: 'Processos', group: 'primary' },
  { id: 'pagamentos', label: 'Pagamentos', group: 'primary' },
  { id: 'calendario', label: 'Calendário', group: 'primary' },
  { id: 'relatorios', label: 'Relatórios', group: 'primary' },
  { id: 'pendencias', label: 'Pendências', group: 'more' },
  { id: 'renovacoes', label: 'Renovações', group: 'more' },
  { id: 'rascunhos', label: 'Rascunhos', group: 'more' },
  { id: 'alertas', label: 'Config. de alertas', group: 'more' },
];

const MOBILE_NAV = ['dashboard', 'avisos', 'processos', 'calendario', 'relatorios'];

const TITLES = {
  dashboard: ['Visão geral', 'O que precisa da sua atenção hoje.'],
  avisos: ['Quadro de Avisos', 'Ordenados por dias de atraso, agrupados por faixa.'],
  processos: ['Processos', 'Consulte, filtre e cadastre processos FAG e SECTI.'],
  pagamentos: ['Pagamentos', 'Parcelas do mês e notas fiscais SECTI.'],
  calendario: ['Calendário', 'Todos os vencimentos em um único lugar.'],
  relatorios: ['Relatórios', 'Exporte a lista filtrada em CSV ou PDF.'],
  pendencias: ['Pendências', 'Datas incompletas e itens que exigem providência.'],
  renovacoes: ['Renovações', 'Fim de vigência de contratos e atas.'],
  rascunhos: ['Rascunhos', 'Cadastros iniciados e salvos automaticamente.'],
  alertas: ['Configuração de alertas', 'Defina a antecedência de cada tipo de aviso.'],
};

/* ---------------- Estado ---------------- */

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s.version === 1 && Array.isArray(s.processes)) return s;
    }
  } catch { /* localStorage indisponível: segue com dados em memória */ }
  return seedState();
}

let state = loadState();
const ui = {
  view: 'dashboard',
  showMore: false,
  filtersOpen: false,
  search: '',
  type: 'all', instrument: 'all', publication: 'all', deadline: 'all', from: '', to: '',
  limit: 25,
  avisoKind: 'all',
  selected: new Set(),
  calMonth: todayISO().slice(0, 7),
  payMonth: todayISO().slice(0, 7),
  configDraft: null,
  completedToday: 0,
  reportSort: { key: 'id', dir: 1 },
  hiddenCols: new Set(),
  pendingImport: null,
  calView: 'month',
};

let storageOk = true;
function saveState() {
  invalidateAlerts();
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { storageOk = false; }
}

const undoStack = [];
let pendingUndo = null;
let confirmAction = null;
let currentDrawerUid = null;
let currentEditUid = null;

/* ---------------- Regras de negócio ---------------- */

function levelFor(delta) {
  if (delta === null) return 'ok';
  if (delta < 0) return 'late';
  if (delta === 0) return 'today';
  if (delta <= 7) return 'soon';
  return 'ok';
}

function levelLabel(level) {
  return { late: 'Vencido', today: 'Vence hoje', soon: 'Em alerta', ok: 'No prazo' }[level] || 'No prazo';
}

let alertsCache = null;
const alertsByProcess = new Map();
function invalidateAlerts() { alertsCache = null; alertsByProcess.clear(); }

function computeAlerts() {
  if (alertsCache) return alertsCache;
  const today = todayISO();
  const cfg = state.config;
  const out = [];
  let base = { processId: '', process: null };

  const push = (a) => {
    const key = a.key;
    if (state.resolved.includes(key)) return;
    out.push({ ...base, ...a, level: levelFor(a.delta) });
  };

  for (const p of state.processes) {
    base = { processId: p.uid, process: p };

    for (const inst of p.installments || []) {
      if (inst.paid) continue;
      const delta = diffDays(today, inst.due);
      if (delta === null || delta > cfg.pay) continue;
      push({
        key: `pay:${p.uid}:${inst.uid}`, kind: 'pay',
        label: delta < 0 ? 'Pagamento vencido' : 'Pagamento a vencer',
        date: inst.due, delta,
        detail: `${fmtMoney(inst.value)} · ${p.id}`,
      });
    }

    for (const inv of p.secti?.invoices || []) {
      if (inv.needsAlert && inv.closing && !inv.issued) {
        const delta = diffDays(today, inv.closing);
        if (delta !== null && delta <= cfg.sectiIssue) {
          push({
            key: `nf:${p.uid}:${inv.uid}`, kind: 'nf',
            label: 'Emitir nota fiscal', date: inv.closing, delta,
            detail: `${inv.number} · emissão até ${fmtDate(inv.closing)}`,
          });
        }
      }
      if (inv.needsAlert && inv.released && !inv.paid) {
        const due = inv.due || addDays(inv.released, cfg.sectiPayment);
        const delta = diffDays(today, due);
        if (delta !== null && delta <= cfg.sectiPayment) {
          push({
            key: `secti-pay:${p.uid}:${inv.uid}`, kind: 'pay',
            label: 'Pagamento SECTI', date: due, delta,
            detail: `${inv.number} · após liberação contábil`,
          });
        }
      }
    }

    if (p.contract?.has && p.contract.end) {
      const delta = diffDays(today, p.contract.end);
      if (delta !== null && delta <= cfg.ren) {
        push({
          key: `ren:${p.uid}`, kind: 'ren',
          label: delta < 0 ? 'Contrato vencido' : 'Renovação de contrato',
          date: p.contract.end, delta, detail: `${p.contract.number || 'Contrato'} · ${p.id}`,
        });
      }
    }

    if (p.ata?.has && p.ata.end) {
      const delta = diffDays(today, p.ata.end);
      if (delta !== null && delta <= cfg.ata) {
        push({
          key: `ata:${p.uid}`, kind: 'ata',
          label: delta < 0 ? 'Ata vencida' : 'Fim de vigência da ata',
          date: p.ata.end, delta, detail: `${p.ata.number || 'Ata'} · ${p.id}`,
        });
      }
    }

    for (const [name, obj] of [['contrato', p.contract], ['ata', p.ata]]) {
      if (!obj?.has || !obj.pubEnd) continue;
      const delta = diffDays(today, obj.pubEnd);
      if (delta === null || delta > cfg.pay) continue;
      push({
        key: `pncp:${p.uid}:${name}`, kind: 'pncp',
        label: `Publicação PNCP · ${name}`, date: obj.pubEnd, delta,
        detail: `Publicação até ${fmtDate(obj.pubEnd)}`,
      });
    }
  }

  alertsCache = out.sort((a, b) => (a.delta ?? 9999) - (b.delta ?? 9999) || a.label.localeCompare(b.label));
  for (const a of alertsCache) {
    if (!alertsByProcess.has(a.processId)) alertsByProcess.set(a.processId, []);
    alertsByProcess.get(a.processId).push(a);
  }
  return alertsCache;
}

function getPendencies() {
  const today = todayISO();
  const out = [];
  for (const p of state.processes) {
    if (p.contract?.has && !!p.contract.pubStart !== !!p.contract.pubEnd) {
      out.push({ process: p, title: 'Publicação do contrato incompleta', detail: 'Informe início e fim da publicação no PNCP.' });
    }
    if (p.ata?.has && !!p.ata.pubStart !== !!p.ata.pubEnd) {
      out.push({ process: p, title: 'Publicação da ata incompleta', detail: 'Informe início e fim da publicação no PNCP.' });
    }
    if (p.contract?.has && p.contract.end && diffDays(today, p.contract.end) < 0) {
      out.push({ process: p, title: 'Contrato vencido', detail: 'Registre a prorrogação ou encerre o acompanhamento.' });
    }
  }
  return out;
}

function processNext(p) {
  computeAlerts();
  const alerts = alertsByProcess.get(p.uid) || [];
  if (!alerts.length) return { text: 'Sem alertas ativos', cls: '' };
  const a = alerts[0];
  return { text: `${a.label} · ${fmtDate(a.date)}`, cls: a.level === 'late' || a.level === 'today' ? 'danger' : 'warning' };
}

function filteredProcesses() {
  const q = ui.search.trim().toLowerCase();
  return state.processes.filter((p) => {
    if (q && !`${p.id} ${p.subject} ${p.institution}`.toLowerCase().includes(q)) return false;
    if (ui.type !== 'all' && p.flow !== ui.type) return false;
    const hasC = !!p.contract?.has, hasA = !!p.ata?.has;
    if (ui.instrument === 'contract' && !hasC) return false;
    if (ui.instrument === 'ata' && !hasA) return false;
    if (ui.instrument === 'both' && !(hasC && hasA)) return false;
    if (ui.instrument === 'none' && (hasC || hasA)) return false;
    const obj = hasC ? p.contract : hasA ? p.ata : null;
    if (ui.publication === 'complete' && !(obj?.pubStart && obj?.pubEnd)) return false;
    if (ui.publication === 'incomplete' && !(!!obj?.pubStart !== !!obj?.pubEnd)) return false;
    if (ui.publication === 'missing' && (obj?.pubStart || obj?.pubEnd)) return false;
    const next = processNext(p);
    if (ui.deadline === 'overdue' && !next.text.toLowerCase().includes('vencid')) return false;
    if (ui.deadline === 'alert' && !['Em alerta', 'Vence hoje'].some((t) => next.text.startsWith(t))) return false;
    if (ui.deadline === 'future' && next.cls) return false;
    const end = obj?.end || p.installments?.[0]?.due;
    if (ui.from && end && end < ui.from) return false;
    if (ui.to && end && end > ui.to) return false;
    return true;
  });
}

/* ---------------- Shell ---------------- */

function renderNav() {
  const alerts = computeAlerts();
  const late = alerts.filter((a) => a.level === 'late' || a.level === 'today').length;
  const btn = (n) => `<button type="button" data-action="nav" data-view="${n.id}"
    class="${ui.view === n.id ? 'active' : ''}" ${ui.view === n.id ? 'aria-current="page"' : ''}>
    <span class="mark" aria-hidden="true"></span><span>${esc(n.label)}</span>
    ${n.id === 'avisos' && late ? `<span class="count" aria-label="${late} avisos urgentes">${late}</span>` : ''}
    ${n.id === 'rascunhos' && Object.keys(state.drafts).length ? `<span class="count">${Object.keys(state.drafts).length}</span>` : ''}
  </button>`;

  document.getElementById('nav').innerHTML = NAV.filter((n) => n.group === 'primary').map(btn).join('');
  document.getElementById('navMore').innerHTML = NAV.filter((n) => n.group === 'more').map(btn).join('');
  document.getElementById('navMore').hidden = !ui.showMore;
  const mt = document.getElementById('moreToggle');
  mt.setAttribute('aria-expanded', String(ui.showMore));

  document.getElementById('mobileBar').innerHTML = MOBILE_NAV.map((id) => {
    const n = NAV.find((x) => x.id === id);
    return `<button type="button" data-action="nav" data-view="${id}" class="${ui.view === id ? 'active' : ''}">
      <span>${esc(id === 'dashboard' ? 'Início' : id === 'avisos' ? 'Avisos' : id === 'processos' ? 'Processos' : id === 'calendario' ? 'Calendário' : 'Relatórios')}</span>
    </button>`;
  }).join('');
}

function renderHeader() {
  const [title, sub] = TITLES[ui.view] || ['', ''];
  document.getElementById('eyebrow').textContent = ui.view === 'dashboard' ? 'Workspace' : 'Painel de Prazos';
  document.getElementById('pageTitle').textContent = title;
  document.getElementById('pageSub').textContent = sub;
  document.title = `${title} · Painel de Prazos · Demonstração`;
}

function setStatus(msg = '') {
  document.getElementById('statusBar').textContent = msg;
}

/* Filtros na URL: links compartilháveis e estado preservado no refresh. */
function applyUrlState() {
  const p = new URLSearchParams(location.search);
  const requestedView = p.get('v');
  if (requestedView && TITLES[requestedView]) ui.view = requestedView;
  ui.search = p.get('q') || '';
  ui.type = p.get('tipo') || 'all';
  ui.instrument = p.get('instrumento') || 'all';
  ui.publication = p.get('publicacao') || 'all';
  ui.deadline = p.get('prazo') || 'all';
  ui.from = p.get('de') || '';
  ui.to = p.get('ate') || '';
}

function syncFilterUrl() {
  const p = new URLSearchParams(location.search);
  const put = (key, value) => {
    if (value && value !== 'all') p.set(key, value);
    else p.delete(key);
  };
  put('q', ui.search);
  put('tipo', ui.type);
  put('instrumento', ui.instrument);
  put('publicacao', ui.publication);
  put('prazo', ui.deadline);
  put('de', ui.from);
  put('ate', ui.to);
  if (ui.view !== 'dashboard') p.set('v', ui.view); else p.delete('v');
  const qs = p.toString();
  const next = location.pathname + (qs ? `?${qs}` : '') + location.hash;
  if (next !== location.pathname + location.search + location.hash) {
    history.replaceState(null, '', next);
  }
}

function render() {
  syncFilterUrl();
  renderNav();
  renderHeader();
  const v = document.getElementById('view');
  const views = {
    dashboard: viewDashboard, avisos: viewAvisos, processos: viewProcessos,
    pagamentos: viewPagamentos, calendario: viewCalendario, relatorios: viewRelatorios,
    pendencias: viewPendencias, renovacoes: viewRenovacoes, rascunhos: viewRascunhos,
    alertas: viewAlertas,
  };
  v.innerHTML = (views[ui.view] || viewDashboard)();
  if (!storageOk) setStatus('Atenção: não foi possível salvar no navegador. Use "Exportar backup" para guardar seus dados.');
}

function setView(id) {
  if (!TITLES[id]) return;
  ui.view = id;
  ui.limit = 25;
  ui.showMore = false;
  ui.selected.clear();
  if (id === 'alertas') ui.configDraft = { ...state.config };
  render();
  const view = document.getElementById('view');
  view.classList.remove('is-entering');
  void view.offsetWidth;
  view.classList.add('is-entering');
  setTimeout(() => view.classList.remove('is-entering'), 260);
  view.focus?.();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* ---------------- Views ---------------- */

function viewDashboard() {
  const alerts = computeAlerts();
  const late = alerts.filter((a) => a.level === 'late').length;
  const today = alerts.filter((a) => a.level === 'today').length;
  const soon = alerts.filter((a) => a.level === 'soon').length;
  const pend = getPendencies().length;
  const pins = alerts.slice(0, 14).map((a) => {
    const pos = 50 + Math.max(-45, Math.min(45, (a.delta ?? 0) * 1.5));
    const kind = a.level === 'soon' || a.level === 'ok' ? a.level : '';
    return `<span class="pin ${kind}" style="left:${pos}%" title="${esc(a.label)} · ${esc(a.process.id)}"></span>`;
  }).join('');
  const priority = alerts.slice(0, 5);
  return `
    <section class="section-head">
      <div><h2>Distância até o vencimento</h2><p>Cada quadrado é um aviso; o pino central é hoje.</p></div>
      <button class="btn" data-action="nav" data-view="avisos">Ver quadro de avisos</button>
    </section>
    <div class="card">
      <div class="ruler"><span class="now"></span>${pins}</div>
      <div class="ruler-label"><span>−30 d</span><span>−7 d</span><span>hoje</span><span>+7 d</span><span>+30 d</span></div>
      <div class="inline-counters">
        <span class="inline-counter"><b>${late}</b> vencidos</span>
        <span class="inline-counter"><b>${today}</b> vencem hoje</span>
        <span class="inline-counter"><b>${soon}</b> em alerta</span>
        <span class="inline-counter"><b>${pend}</b> pendências</span>
      </div>
    </div>

    <section class="section-head">
      <div><h2>Prioridades agora</h2><p>Os avisos mais urgentes aparecem primeiro.</p></div>
    </section>
    ${priority.length ? `<div class="alert-list">${priority.map((a) => alertCard(a, false)).join('')}</div>`
      : `<div class="empty"><h3>Tudo em dia</h3><p>Não há avisos ativos com os dados fictícios atuais. Você pode reiniciar a demonstração ou cadastrar um processo.</p>
         <button class="btn btn-primary" data-action="open-new">Adicionar processo</button></div>`}
  `;
}

function alertCard(a, selectable = true, ledger = false) {
  const deltaText = a.delta === null ? 'n/d'
    : a.delta < 0 ? `Vencido há ${Math.abs(a.delta)} d` : a.delta === 0 ? 'Vence hoje' : `Em ${a.delta} d`;
  const kindLabel = { pay: 'Pagamento', ren: 'Contrato', ata: 'Ata', pncp: 'PNCP', nf: 'Nota fiscal' }[a.kind] || 'Aviso';
  return `<article class="alert ${a.level} ${ledger ? 'ledger' : ''}">
    ${selectable ? `<input type="checkbox" data-action="select-alert" data-key="${esc(a.key)}" ${ui.selected.has(a.key) ? 'checked' : ''} aria-label="Selecionar aviso: ${esc(a.label)}">` : ''}
    <div class="alert-main">
      <strong>${esc(a.label)} <span class="tag ${a.level === 'late' ? 'danger' : a.level === 'soon' ? 'warning' : 'primary'}">${esc(kindLabel)}</span></strong>
      <p>${esc(a.detail)}</p>
      <p>${esc(a.process.id)} · ${esc(a.process.subject)}</p>
    </div>
    <div class="alert-side">
      <span class="alert-date">${esc(fmtDate(a.date))}</span>
      <span class="countdown ${a.level}">${esc(deltaText)}</span>
      <button class="btn btn-sm" data-action="resolve-alert" data-key="${esc(a.key)}">Concluir</button>
    </div>
  </article>`;
}

function featuredAlert(a) {
  const days = a.delta ?? 0;
  const count = days < 0 ? Math.abs(days) : days;
  const label = days < 0 ? 'dias atrasado' : days === 0 ? 'vence hoje' : 'dias para vencer';
  const pos = 50 + Math.max(-45, Math.min(45, days * 1.5));
  return `<article class="featured-alert">
    <span class="featured-label">${label}</span>
    <span class="featured-days">${count}</span>
    <span class="featured-id">${esc(a.process.id)}</span>
    <div class="alert-main"><strong>${esc(a.label)}</strong><p>${esc(a.process.subject)}</p></div>
    <div class="ruler"><span class="now"></span><span class="pin ${a.level === 'soon' || a.level === 'ok' ? a.level : ''}" style="left:${pos}%"></span></div>
    <button class="btn btn-primary" data-action="resolve-alert" data-key="${esc(a.key)}">Concluir</button>
  </article>`;
}

function viewAvisos() {
  const all = computeAlerts();
  const shown = ui.avisoKind === 'all' ? all : all.filter((a) => a.kind === ui.avisoKind);
  const featured = shown[0];
  const rest = shown.slice(1);
  const groups = [
    { key: 'late', label: 'Vencidos', list: rest.filter((a) => a.level === 'late') },
    { key: 'today', label: 'Vencem hoje', list: rest.filter((a) => a.level === 'today') },
    { key: 'soon', label: 'Em alerta', list: rest.filter((a) => a.level === 'soon') },
    { key: 'ok', label: 'Próximos', list: rest.filter((a) => a.level === 'ok') },
  ];
  const options = [['all', 'Todos os avisos'], ['pay', 'Pagamentos'], ['ren', 'Contratos'], ['ata', 'Atas'], ['pncp', 'Publicações PNCP'], ['nf', 'Notas fiscais SECTI']];
  return `
    <section class="section-head">
      <div><h2>Fila de avisos prioritários</h2><p>${all.length} avisos · ordenados por dias de atraso, agrupados por faixa.</p></div>
      <label class="field" style="min-width:220px"><span>Filtrar por tipo</span>
        <select data-action="filter-kind">${options.map(([v, l]) => `<option value="${v}" ${ui.avisoKind === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      </label>
    </section>
    ${shown.length ? `${featured ? featuredAlert(featured) : ''}
      ${groups.filter((g) => g.list.length).map((g) => `
      <section class="alert-group">
        <h3 class="alert-group-title">${esc(g.label)} <span class="tag">${g.list.length}</span></h3>
        <div class="alert-list">${g.list.map((a) => alertCard(a, true, true)).join('')}</div>
      </section>`).join('')}` + `
      ${ui.selected.size ? `<div class="bulk-bar" role="toolbar" aria-label="Ações em lote para ${ui.selected.size} avisos selecionados" tabindex="-1">
        <p class="sr-only" role="status" aria-live="polite">${ui.selected.size} aviso(s) selecionado(s). Barra de ações disponível.</p>
        <span>${ui.selected.size} selecionado(s)</span>
        <button class="btn btn-sm" data-action="select-all" data-mode="clear">Limpar seleção</button>
        <button class="btn btn-sm btn-primary" data-action="bulk-resolve">Concluir selecionados</button></div>` : ''}
      <button class="btn btn-sm" data-action="select-all" data-mode="all" style="margin-top:14px">Selecionar todos os avisos exibidos</button>`
      : `<div class="empty"><h3>Nenhum aviso neste filtro</h3><p>Altere o filtro ou conclua os avisos pendentes.</p></div>`}
  `;
}

function filterBar() {
  const active = [ui.type, ui.instrument, ui.publication, ui.deadline, ui.from, ui.to].filter((v) => v && v !== 'all').length;
  return `
    <div class="toolbar">
      <input type="search" data-action="search" placeholder="Buscar número ou assunto…" value="${esc(ui.search)}" aria-label="Buscar processos" style="min-width:230px">
      <span class="spacer"></span>
      <button class="btn" data-action="toggle-filters" aria-expanded="${ui.filtersOpen}">Filtros ${active ? `(${active})` : ''}</button>
      <button class="btn" data-action="import-processes">Importar planilha</button>
      <input type="file" id="importFile" accept=".csv,.json,text/csv,application/json" hidden>
      <button class="btn btn-primary" data-action="open-new">Adicionar processo</button>
    </div>
    ${ui.filtersOpen ? `<div class="filters">
      <div class="filters-grid">
        <label class="field"><span>Tipo</span><select data-action="filter" data-key="type">
          ${[['all', 'FAG e SECTI'], ['FAG', 'Somente FAG'], ['SECTI', 'Somente SECTI']].map(([v, l]) => `<option value="${v}" ${ui.type === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
        <label class="field"><span>Instrumento</span><select data-action="filter" data-key="instrument">
          ${[['all', 'Todos'], ['contract', 'Com contrato'], ['ata', 'Com ata'], ['both', 'Contrato e ata'], ['none', 'Sem contrato e ata']].map(([v, l]) => `<option value="${v}" ${ui.instrument === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
        <label class="field"><span>Publicação PNCP</span><select data-action="filter" data-key="publication">
          ${[['all', 'Todas'], ['complete', 'Completa'], ['incomplete', 'Incompleta'], ['missing', 'Não informada']].map(([v, l]) => `<option value="${v}" ${ui.publication === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
        <label class="field"><span>Prazo</span><select data-action="filter" data-key="deadline">
          ${[['all', 'Todos'], ['overdue', 'Vencido'], ['alert', 'Em alerta'], ['future', 'Sem alerta']].map(([v, l]) => `<option value="${v}" ${ui.deadline === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
        <label class="field"><span>De</span><input type="date" data-action="filter" data-key="from" value="${esc(ui.from)}"></label>
        <label class="field"><span>Até</span><input type="date" data-action="filter" data-key="to" value="${esc(ui.to)}"></label>
      </div>
      <div class="filters-actions"><button class="btn btn-sm" data-action="clear-filters">Limpar filtros</button></div>
    </div>` : ''}
    <div class="chips" aria-live="polite">${active ? `<span class="chip">${active} filtro(s) ativo(s) <button class="btn btn-sm" data-action="clear-filters" aria-label="× Limpar filtros">×</button></span>` : '<span class="filters-caption" style="color:var(--muted);font-size:11px">Nenhum filtro ativo</span>'}</div>`;
}

function viewProcessos() {
  const all = filteredProcesses();
  const list = all.slice(0, ui.limit);
  return `
    <section class="section-head">
      <div><h2>Processos acompanhados</h2><p>${all.length} processo(s) encontrado(s). Clique para ver os detalhes.</p></div>
    </section>
    ${filterBar()}
    ${list.length ? list.map((p) => {
      const next = processNext(p);
      return `<article class="process-card">
        <button class="process-head" data-action="open-process" data-uid="${p.uid}">
          <span class="process-id" translate="no">${esc(p.id)}</span>
          <span class="process-info"><strong>${esc(p.subject)}</strong>
            <small>${esc(p.institution)} · ${esc(p.flow)}</small>
            <small class="process-next ${next.cls}">${esc(next.text)}</small>
          </span>
          <span class="tag ${p.flow === 'SECTI' ? 'info' : 'primary'}">${esc(p.flow)}</span>
        </button>
      </article>`;
    }).join('') + `
      <p class="table-hint">Mostrando ${list.length} de ${all.length} processos.</p>
      ${list.length < all.length ? `<div class="pagination"><button class="btn" data-action="load-more">Carregar mais 25</button></div>` : ''}`
      : `<div class="empty"><h3>Nenhum processo encontrado</h3><p>Ajuste os filtros ou cadastre um novo processo com dados fictícios.</p>
         <button class="btn btn-primary" data-action="clear-filters">Limpar filtros</button></div>`}
  `;
}

function viewPagamentos() {
  const month = ui.payMonth;
  const [y, m] = month.split('-').map(Number);
  const label = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const rows = [];
  for (const p of state.processes) {
    for (const i of p.installments || []) {
      if (!i.due.startsWith(month)) continue;
      const delta = diffDays(todayISO(), i.due);
      rows.push({ p, due: i.due, value: i.value, status: i.paid ? 'Realizado' : delta < 0 ? 'Vencido' : 'Pendente', uid: i.uid });
    }
  }
  const secti = [];
  for (const p of state.processes) for (const inv of p.secti?.invoices || []) secti.push({ p, inv });
  const shift = (n) => {
    const d = new Date(y, m - 1 + n, 1);
    ui.payMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    render();
  };
  return `
    <section class="section-head">
      <div><h2>Parcelas do mês</h2><p>Quitadas saem da lista; pendências anteriores seguem como vencidas.</p></div>
      <div class="month-nav">
        <button class="btn btn-sm" data-action="pay-month" data-delta="-1" aria-label="‹ Mês anterior">‹</button>
        <strong>${esc(label)}</strong>
        <button class="btn btn-sm" data-action="pay-month" data-delta="1" aria-label="› Próximo mês">›</button>
      </div>
    </section>
    <div class="table-wrap">
      <table><caption>Parcelas de ${esc(label)} · ${rows.length} linha(s)</caption>
        <thead><tr><th scope="col">Vencimento</th><th scope="col">Processo</th><th scope="col">Assunto</th><th scope="col" class="num">Valor</th><th scope="col">Situação</th><th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
        <tbody>${rows.length ? rows.map((r) => `<tr>
          <td>${esc(fmtDate(r.due))}</td><td>${esc(r.p.id)}</td><td>${esc(r.p.subject)}</td>
          <td class="num">${esc(fmtMoney(r.value))}</td>
          <td><span class="tag ${r.status === 'Vencido' ? 'danger' : r.status === 'Realizado' ? 'success' : 'warning'}">${esc(r.status)}</span></td>
          <td>${r.status !== 'Realizado' ? `<button class="btn btn-sm" data-action="pay-installment" data-uid="${r.p.uid}" data-inst="${r.uid}">Marcar como pago</button>` : ''}</td>
        </tr>`).join('') : '<tr><td colspan="6">Nenhuma parcela neste mês.</td></tr>'}</tbody>
      </table>
    </div>

    <section class="section-head"><div><h2>Notas fiscais SECTI</h2><p>Emissão, liberação contábil e pagamento previsto.</p></div></section>
    <div class="table-wrap">
      <table><caption>Notas fiscais · ${secti.length} registro(s)</caption>
        <thead><tr><th scope="col">Processo / OF</th><th scope="col">Nota fiscal</th><th scope="col">Medição</th><th scope="col">Emissão</th><th scope="col">Liberação</th><th scope="col">Previsto</th><th scope="col">Situação</th></tr></thead>
        <tbody>${secti.length ? secti.map(({ p, inv }) => `
          <tr><td>${esc(p.id)} · ${esc(p.secti.orderNumber || 'n/d')}</td><td>${esc(inv.number)}</td>
          <td>${esc(fmtDate(inv.closing))}</td><td>${esc(fmtDate(inv.issued))}</td><td>${esc(fmtDate(inv.released))}</td>
          <td>${esc(fmtDate(inv.due || (inv.released ? addDays(inv.released, state.config.sectiPayment) : '')))}</td>
          <td><span class="tag ${inv.paid ? 'success' : 'warning'}">${inv.paid ? 'Pago' : 'Em acompanhamento'}</span></td></tr>`).join('')
          : '<tr><td colspan="7">Nenhuma nota fiscal cadastrada.</td></tr>'}</tbody>
      </table>
    </div>
  `;
}

function viewRenovacoes() {
  const today = todayISO();
  const items = [];
  for (const p of state.processes) {
    for (const [type, obj] of [['Contrato', p.contract], ['Ata', p.ata]]) {
      if (!obj?.has || !obj.end) continue;
      const d = diffDays(today, obj.end);
      const status = d < 0 ? 'Vencido' : d <= (type === 'Ata' ? state.config.ata : state.config.ren) ? 'Em alerta' : 'Programado';
      items.push({ p, type, obj, d, status });
    }
  }
  const order = { 'Vencido': 0, 'Em alerta': 1, 'Programado': 2 };
  items.sort((a, b) => order[a.status] - order[b.status] || (a.d - b.d));
  const counts = { 'Vencido': 0, 'Em alerta': 0, 'Programado': 0 };
  items.forEach((i) => counts[i.status]++);
  return `
    <div class="summary-strip">
      ${Object.entries(counts).map(([k, v]) => `<span class="summary-item"><b>${v}</b> ${esc(k)}</span>`).join('')}
    </div>
    ${items.length ? `<div class="table-wrap"><table><caption>Vigência de contratos e atas</caption>
      <thead><tr><th scope="col">Processo</th><th scope="col">Instrumento</th><th scope="col">Fim da vigência</th><th scope="col">Dias</th><th scope="col">Situação</th></tr></thead>
      <tbody>${items.map((i) => `<tr><td><button class="btn btn-sm btn-quiet" data-action="open-process" data-uid="${i.p.uid}">${esc(i.p.id)} · ${esc(i.p.subject)}</button></td>
        <td>${esc(i.type)} ${esc(i.obj.number || '')}</td><td>${esc(fmtDate(i.obj.end))}</td><td class="num">${i.d}</td>
        <td><span class="tag ${i.status === 'Vencido' ? 'danger' : i.status === 'Em alerta' ? 'warning' : 'info'}">${esc(i.status)}</span></td></tr>`).join('')}</tbody>
    </table></div>` : `<div class="empty"><h3>Sem vigências cadastradas</h3><p>Cadastre um processo com contrato ou ata para ver esta lista.</p></div>`}
  `;
}

function toEvents() {
  const events = new Map();
  const add = (date, kind, text, processUid) => {
    if (!date) return;
    if (!events.has(date)) events.set(date, []);
    events.get(date).push({ kind, text, uid: processUid });
  };
  for (const p of state.processes) {
    for (const i of p.installments || []) if (!i.paid) add(i.due, 'pay', `PG ${p.id}`, p.uid);
    if (p.contract?.has) add(p.contract.end, 'ren', `CT ${p.id}`, p.uid);
    if (p.ata?.has) add(p.ata.end, 'ata', `ATA ${p.id}`, p.uid);
    if (p.contract?.pubEnd) add(p.contract.pubEnd, 'pncp', `PNCP ${p.id}`, p.uid);
    if (p.ata?.pubEnd) add(p.ata.pubEnd, 'pncp', `PNCP ${p.id}`, p.uid);
    for (const inv of p.secti?.invoices || []) {
      add(inv.closing, 'nf', inv.number, p.uid);
      add(inv.due || (inv.released ? addDays(inv.released, state.config.sectiPayment) : ''), 'nf', inv.number, p.uid);
    }
  }
  return events;
}

function viewCalendario() {
  const [y, m] = ui.calMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const start = new Date(y, m - 1, 1 - startOffset);
  const today = todayISO();
  const events = toEvents();
  const label = first.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const cells = Array.from({ length: 42 }, (_, idx) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + idx, 12);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const outside = d.getMonth() !== m - 1;
    const modifier = outside ? 'outside' : key === today ? 'today' : '';
    return `<div class="calendar-day ${modifier}" data-modifier="${modifier}">
      <div class="day-number">${d.getDate()}</div>
      ${(events.get(key) || []).slice(0, 3).map((e) => `<button class="cal-event ${e.kind}" data-kind="${e.kind}" data-action="open-process" data-uid="${e.uid}" title="${esc(e.text)}" aria-label="Abrir processo ${esc(e.text)} em ${esc(fmtDate(key))}">${esc(e.text)}</button>`).join('')}
      ${(events.get(key) || []).length > 3 ? `<span class="table-hint">+${events.get(key).length - 3}</span>` : ''}
    </div>`;
  }).join('');
  const upcoming = [...events.entries()].filter(([d]) => d >= today).sort((a, b) => a[0].localeCompare(b[0])).slice(0, ui.calView === 'list' ? 40 : 8);
  return `
    <section class="section-head">
      <div><h2>Vencimentos</h2><p>Pagamentos, contratos, atas, PNCP e notas fiscais.</p></div>
      <div class="toolbar">
        <div class="month-nav">
          <button class="btn btn-sm" data-action="cal-month" data-delta="-1" aria-label="‹ Mês anterior">‹</button>
          <strong>${esc(label)}</strong>
          <button class="btn btn-sm" data-action="cal-month" data-delta="1" aria-label="› Próximo mês">›</button>
        </div>
        <div class="month-nav" role="group" aria-label="Visão do calendário">
          <button class="btn btn-sm ${ui.calView === 'month' ? 'btn-primary' : ''}" data-action="cal-view" data-view="month">Mês</button>
          <button class="btn btn-sm ${ui.calView === 'list' ? 'btn-primary' : ''}" data-action="cal-view" data-view="list">Lista</button>
        </div>
      </div>
    </section>
    <div class="calendar">
      <div class="calendar-legend" aria-label="Legenda">
        <span class="cal-key pay">PG · Pagamento</span><span class="cal-key ren">CT · Contrato</span>
        <span class="cal-key ata">ATA · Ata</span><span class="cal-key pncp">PNCP · Publicação</span>
        <span class="cal-key nf">NF · Nota fiscal</span>
      </div>
      ${ui.calView === 'month' ? `
        <div class="weekdays" aria-hidden="true"><span>Seg</span><span>Ter</span><span>Qua</span><span>Qui</span><span>Sex</span><span>Sáb</span><span>Dom</span></div>
        <div class="calendar-grid">${cells}</div>` : ''}
      <section class="section-head"><div><h2>${ui.calView === 'list' ? 'Eventos' : 'Próximos eventos'}</h2><p>Agenda contínua, além do mês exibido.</p></div></section>
      ${upcoming.length ? `<div class="table-wrap"><table><caption>Próximos eventos</caption>
        <thead><tr><th scope="col">Data</th><th scope="col">Tipo</th><th scope="col">Evento</th></tr></thead>
        <tbody>${upcoming.map(([d, list]) => list.map((e) => `<tr><td>${esc(fmtDate(d))}</td><td><span class="cal-key ${e.kind}">${esc(e.text.split(' ')[0])}</span></td><td><button class="btn btn-sm btn-quiet" data-action="open-process" data-uid="${e.uid}">${esc(e.text)}</button></td></tr>`).join('')).join('')}</tbody>
      </table></div>` : '<div class="empty"><h3>Sem eventos futuros</h3></div>'}
    </div>
  `;
}

function viewPendencias() {
  const p = getPendencies();
  return `
    <section class="section-head"><div><h2>Central de pendências</h2><p>${p.length} item(ns) exigem conferência.</p></div></section>
    ${p.length ? `<div class="alert-list">${p.map((i) => `<article class="alert soon">
      <div class="alert-main"><strong>${esc(i.title)}</strong><p>${esc(i.detail)}</p><p>${esc(i.process.id)} · ${esc(i.process.subject)}</p></div>
      <div class="alert-side"><button class="btn btn-sm" data-action="open-process" data-uid="${i.process.uid}">Abrir processo</button></div>
    </article>`).join('')}</div>` : `<div class="empty"><h3>Nenhuma pendência</h3><p>Todas as datas de publicação estão completas e não há vigências vencidas.</p></div>`}
  `;
}

function viewRelatorios() {
  const all = filteredProcesses();
  const headers = [['id', 'Processo'], ['subject', 'Assunto'], ['institution', 'Instituição'], ['flow', 'Fluxo'], ['contractNumber', 'Contrato'], ['contractEnd', 'Fim contrato'], ['ataNumber', 'Ata'], ['ataEnd', 'Fim ata'], ['pub', 'Publicação PNCP'], ['next', 'Próximo prazo']];
  const visible = headers.filter(([k]) => !ui.hiddenCols.has(k));
  const rows = all.map((p) => ({
    id: p.id, subject: p.subject, institution: p.institution, flow: p.flow,
    contractNumber: p.contract?.number || '', contractEnd: fmtDate(p.contract?.end),
    ataNumber: p.ata?.number || '', ataEnd: fmtDate(p.ata?.end),
    pub: p.contract?.pubEnd ? fmtDate(p.contract.pubEnd) : p.ata?.pubEnd ? fmtDate(p.ata.pubEnd) : '',
    next: processNext(p).text,
  }));
  const sort = ui.reportSort;
  rows.sort((a, b) => String(a[sort.key] ?? '').localeCompare(String(b[sort.key] ?? ''), 'pt-BR', { numeric: true, sensitivity: 'base' }) * sort.dir);
  return `
    <section class="section-head">
      <div><h2>Relatório gerencial</h2><p>Utiliza os mesmos filtros da tela de Processos (${all.length} registro(s)).</p></div>
      <div class="toolbar">
        <button class="btn" data-action="report-csv">Exportar CSV</button>
        <button class="btn btn-primary" data-action="report-print">Imprimir / salvar PDF</button>
      </div>
    </section>
    <details class="card" style="margin-bottom:12px">
      <summary class="btn btn-quiet">Colunas (${visible.length}/${headers.length})</summary>
      <div class="filters-grid" style="margin-top:12px">
        ${headers.map(([k, l]) => `<label class="checkline"><input type="checkbox" data-action="toggle-col" data-key="${k}" ${ui.hiddenCols.has(k) ? '' : 'checked'}> ${esc(l)}</label>`).join('')}
      </div>
    </details>
    <div class="table-wrap"><table><caption>Relatório de processos · ${rows.length} linha(s)</caption>
      <thead><tr>${visible.map(([k, l]) => {
        const state = sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none';
        return `<th scope="col" aria-sort="${state}"><button class="btn btn-sm btn-quiet" data-action="sort-report" data-key="${k}">${esc(l)} <span aria-hidden="true">${state === 'ascending' ? '↑' : state === 'descending' ? '↓' : '↕'}</span></button></th>`;
      }).join('')}</tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr>${visible.map(([k]) => `<td>${esc(r[k])}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${visible.length}">Nenhum processo com os filtros atuais.</td></tr>`}</tbody>
    </table></div>
    <p class="table-hint">Todos os registros filtrados são exibidos · sem limite silencioso de linhas.</p>
  `;
}

function viewRascunhos() {
  const drafts = Object.entries(state.drafts);
  return `
    <section class="section-head"><div><h2>Rascunhos automáticos</h2><p>Cadastros iniciados são guardados neste navegador.</p></div></section>
    ${drafts.length ? `<div class="alert-list">${drafts.map(([key, d]) => `<article class="alert ok">
      <div class="alert-main"><strong>${esc(d.subject || 'Processo sem assunto')}</strong>
        <p>${esc(d.id || 'Sem número')} · ${esc(d.flow || 'FAG')} · salvo em ${esc(fmtDate(d.savedAt || todayISO()))}</p></div>
      <div class="alert-side">
        <button class="btn btn-sm" data-action="resume-draft" data-key="${esc(key)}">Retomar</button>
        <button class="btn btn-sm" data-action="discard-draft" data-key="${esc(key)}">Descartar</button>
      </div></article>`).join('')}</div>`
      : `<div class="empty"><h3>Nenhum rascunho</h3><p>Ao iniciar um cadastro e fechar, as informações ficam guardadas aqui automaticamente.</p>
        <button class="btn btn-primary" data-action="open-new">Adicionar processo</button></div>`}
  `;
}

function configImpact(draft) {
  invalidateAlerts();
  const base = computeAlerts().length;
  const original = state.config;
  state.config = draft;
  invalidateAlerts();
  const changed = computeAlerts().length;
  state.config = original;
  invalidateAlerts();
  return { base, changed };
}

function viewAlertas() {
  if (!ui.configDraft) ui.configDraft = { ...state.config };
  const d = ui.configDraft;
  const cfg = [
    ['pay', 'Antecedência de pagamento', 'Dias antes do vencimento da parcela.'],
    ['ren', 'Renovação de contrato', 'Dias antes do fim da vigência.'],
    ['ata', 'Fim de vigência da ata', 'Dias antes do fim da vigência.'],
    ['sectiIssue', 'Emissão de nota fiscal SECTI', 'Dias antes do fechamento da medição.'],
    ['sectiPayment', 'Pagamento SECTI', 'Dias após a liberação contábil.'],
  ];
  const dirty = JSON.stringify(d) !== JSON.stringify(state.config);
  const impact = configImpact(d);
  return `
    <section class="section-head">
      <div><h2>Antecedência dos avisos</h2><p>As mudanças só valem depois de salvar.</p></div>
      <div class="toolbar">
        <button class="btn" data-action="config-reset">Restaurar padrão</button>
        <button class="btn" data-action="config-discard" ${dirty ? '' : 'disabled'}>Descartar</button>
        <button class="btn btn-primary" data-action="config-save" ${dirty ? '' : 'disabled'}>Salvar alterações</button>
      </div>
    </section>
    <div class="ctl-grid">${cfg.map(([key, title, help]) => `
      <article class="ctl-card ${d[key] !== state.config[key] ? 'changed' : ''}">
        <h3>${esc(title)}</h3><p>${esc(help)}</p>
        <div class="stepper">
          <button type="button" data-action="step" data-key="${key}" data-delta="-1" aria-label="− Diminuir ${esc(title)}">−</button>
          <input type="number" min="1" max="120" value="${d[key]}" data-action="config-input" data-key="${key}" aria-label="${esc(title)} em dias">
          <button type="button" data-action="step" data-key="${key}" data-delta="1" aria-label="+ Aumentar ${esc(title)}">+</button>
          <span class="muted">dias</span>
        </div>
      </article>`).join('')}
    </div>
    <div class="ctl-impact" style="margin-top:16px" aria-live="polite">
      <strong>Impacto previsto:</strong> ${impact.base} avisos hoje → ${impact.changed} com estes valores.
      ${impact.changed === impact.base ? 'Nenhum aviso muda neste momento.' : `${Math.abs(impact.changed - impact.base)} aviso(s) entrariam ou sairiam da fila.`}
    </div>
  `;
}

/* ---------------- Modais, drawer, toast ---------------- */

function closeModal() {
  document.getElementById('modalRoot').innerHTML = '';
  currentEditUid = null;
  document.body.style.overflow = '';
}

function trapFocus(container, event) {
  if (event.key !== 'Tab') return;
  const items = [...container.querySelectorAll('button, input, select, textarea, a[href]')].filter((el) => !el.disabled && el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

function openConfirm({ title, message, confirmLabel = 'Confirmar', danger = false, onConfirm }) {
  confirmAction = onConfirm;
  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmDesc" style="max-width:460px">
        <div class="modal-head"><h2 id="confirmTitle">${esc(title)}</h2></div>
        <p id="confirmDesc" class="help">${esc(message)}</p>
        <div class="modal-actions">
          <button class="btn" data-action="close-modal">Cancelar</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-action">${esc(confirmLabel)}</button>
        </div>
      </div>
    </div>`;
  document.body.style.overflow = 'hidden';
  document.querySelector('[data-action="confirm-action"]')?.focus();
}

const doneLabel = (n) => `${n} item${n === 1 ? '' : 's'} concluído${n === 1 ? '' : 's'} nesta sessão`;

function openCommandPalette() {
  const commands = NAV.map((n) => ({ label: n.label, view: n.id }));
  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="cmdTitle" style="max-width:520px">
        <div class="modal-head"><div><h2 id="cmdTitle">Ir para</h2>
          <p class="help">Busque uma seção do painel.</p></div>
          <button class="btn" data-action="close-modal" aria-label="× Fechar">×</button></div>
        <input id="cmdInput" type="search" placeholder="Buscar seção…" aria-label="Buscar seção" autocomplete="off" spellcheck="false">
        <div id="cmdList" class="nav" style="margin-top:12px"></div>
      </div>
    </div>`;
  const input = document.getElementById('cmdInput');
  const list = document.getElementById('cmdList');
  const draw = (query = '') => {
    const q = query.trim().toLowerCase();
    const items = commands.filter((c) => c.label.toLowerCase().includes(q));
    list.innerHTML = items.length
      ? items.map((c) => `<button type="button" data-action="cmd-go" data-view="${c.view}">
          <span class="mark" aria-hidden="true"></span><span>${esc(c.label)}</span></button>`).join('')
      : '<p class="help">Nenhuma seção encontrada.</p>';
  };
  draw();
  input.addEventListener('input', () => draw(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button')?.click(); }
  });
  document.body.style.overflow = 'hidden';
  if (window.matchMedia?.('(pointer: fine)').matches) input.focus();
}

function toast(message, opts = {}) {
  const root = document.getElementById('toastRoot');
  const id = uid();
  const el = document.createElement('div');
  el.className = 'toast';
  el.dataset.toast = id;
  el.innerHTML = `<span>${esc(message)}</span>
    ${opts.actionLabel ? `<button class="btn" data-action="toast-action" data-id="${id}">${esc(opts.actionLabel)}</button>` : ''}
    <button class="btn" data-action="toast-close" data-id="${id}" aria-label="× Fechar aviso">×</button>`;
  root.append(el);
  if (opts.undo) {
    undoStack.push(opts.undo);
    pendingUndo = id;
  }
  const remove = () => {
    if (pendingUndo === id) pendingUndo = null;
    if (el.dataset.leaving) return;
    el.dataset.leaving = 'true';
    el.classList.add('is-leaving');
    const finish = () => el.remove();
    el.addEventListener('transitionend', finish, { once: true });
    setTimeout(finish, 240);
  };
  el.querySelector('[data-action="toast-close"]').addEventListener('click', remove);
  const ttl = opts.actionLabel ? 30000 : 5000;
  const timer = setTimeout(remove, ttl);
  el.querySelector('[data-action="toast-action"]')?.addEventListener('click', () => {
    clearTimeout(timer); remove(); opts.onAction?.();
  });
}

function flushDraft() {
  if (!draftTimer) return;
  clearTimeout(draftTimer);
  draftTimer = null;
  saveState();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushDraft();
});
window.addEventListener('pagehide', flushDraft);
window.addEventListener('beforeunload', (e) => {
  if (!draftTimer) return;
  e.preventDefault();
  e.returnValue = '';
});

function snapshotUndo(label) {
  const snapshot = JSON.stringify(state);
  return { label, restore: () => { state = JSON.parse(snapshot); saveState(); render(); } };
}

function openDrawer(puid) {
  const p = state.processes.find((x) => x.uid === puid);
  if (!p) return;
  currentDrawerUid = puid;
  const next = processNext(p);
  const detail = (label, value) => `<div class="detail"><small>${esc(label)}</small><b>${esc(value || 'n/d')}</b></div>`;
  document.getElementById('drawerRoot').innerHTML = `
    <div class="drawer-backdrop" data-action="drawer-backdrop">
      <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawerTitle">
        <div class="drawer-head">
          <div><p class="eyebrow">Processo ${esc(p.id)}</p><h2 id="drawerTitle">${esc(p.subject)}</h2>
            <p class="help">${esc(p.institution)} · ${esc(p.flow)}</p></div>
          <button class="btn" data-action="close-drawer" aria-label="× Fechar detalhes">×</button>
        </div>
        <p class="tag ${next.cls === 'danger' ? 'danger' : next.cls === 'warning' ? 'warning' : 'primary'}">${esc(next.text)}</p>
        <div class="mini-title">Identificação</div>
        <div class="detail-grid">
          ${detail('Número', p.id)}${detail('Fluxo', p.flow)}${detail('Instituição', p.institution)}
        </div>
        ${p.contract?.has ? `<div class="mini-title">Contrato ${esc(p.contract.number)}</div><div class="detail-grid">
          ${detail('Início', fmtDate(p.contract.start))}${detail('Fim', fmtDate(p.contract.end))}
          ${detail('Publicação', `${fmtDate(p.contract.pubStart)} a ${fmtDate(p.contract.pubEnd)}`)}</div>` : ''}
        ${p.ata?.has ? `<div class="mini-title">Ata ${esc(p.ata.number)}</div><div class="detail-grid">
          ${detail('Início', fmtDate(p.ata.start))}${detail('Fim', fmtDate(p.ata.end))}
          ${detail('Publicação', `${fmtDate(p.ata.pubStart)} a ${fmtDate(p.ata.pubEnd)}`)}</div>` : ''}
        ${p.installments?.length ? `<div class="mini-title">Parcelas</div><div class="detail-grid">
          ${p.installments.map((i) => detail(fmtDate(i.due), `${fmtMoney(i.value)} · ${i.paid ? 'Pago' : 'Pendente'}`)).join('')}</div>` : ''}
        ${p.secti?.invoices?.length ? `<div class="mini-title">Notas fiscais SECTI</div><div class="detail-grid">
          ${p.secti.invoices.map((i) => detail(i.number, `Medição ${fmtDate(i.closing)} · liberação ${fmtDate(i.released)}`)).join('')}</div>` : ''}
        ${p.notes ? `<div class="mini-title">Observações</div><p class="help">${esc(p.notes)}</p>` : ''}
        <div class="modal-actions">
          <button class="btn" data-action="close-drawer">Fechar</button>
          <button class="btn" data-action="add-invoice" data-uid="${p.uid}">Adicionar nota fiscal</button>
          <button class="btn btn-primary" data-action="edit-process" data-uid="${p.uid}">Editar</button>
          <button class="btn btn-danger" data-action="delete-process" data-uid="${p.uid}">Excluir</button>
        </div>
      </aside>
    </div>`;
  document.body.style.overflow = 'hidden';
  document.querySelector('.drawer [data-action="close-drawer"]')?.focus();
}

function closeDrawer() {
  document.getElementById('drawerRoot').innerHTML = '';
  currentDrawerUid = null;
  document.body.style.overflow = '';
}

function field(label, name, value = '', type = 'text', full = false) {
  return `<label class="field ${full ? 'full' : ''}"><span>${esc(label)}</span>
    <input type="${type}" name="${name}" value="${esc(value)}" autocomplete="off" spellcheck="false"></label>`;
}

function openProcessModal(uidEdit = null, forcedFlow = null, draftKey = null) {
  const p = uidEdit ? state.processes.find((x) => x.uid === uidEdit) : null;
  const draft = draftKey ? state.drafts[draftKey] : null;
  currentEditUid = uidEdit;
  const flow = forcedFlow || p?.flow || draft?.flow || null;
  const v = { ...(p || {}), ...(draft || {}) };

  const chooser = `<div class="choice-grid">
    <button class="choice" data-action="choose-flow" data-flow="FAG"><b>Processo FAG</b>
      <small>Contratos, atas, vigências, publicações no PNCP e pagamentos recorrentes.</small><span>Continuar com FAG →</span></button>
    <button class="choice" data-action="choose-flow" data-flow="SECTI"><b>Processo SECTI</b>
      <small>Ordens de fornecimento, notas fiscais, medição, liberação contábil e pagamento.</small><span>Continuar com SECTI →</span></button>
  </div>`;

  const contractFields = `<div class="form-section">Contrato</div>
    <label class="checkline full"><input type="checkbox" name="hasContract" ${v.contract?.has ? 'checked' : ''}> Possui contrato</label>
    ${field('Número do contrato', 'contractNumber', v.contract?.number || '')}
    ${field('Início', 'contractStart', v.contract?.start || '', 'date')}
    ${field('Fim', 'contractEnd', v.contract?.end || '', 'date')}
    ${field('Publicação PNCP · início', 'contractPubStart', v.contract?.pubStart || '', 'date')}
    ${field('Publicação PNCP · fim', 'contractPubEnd', v.contract?.pubEnd || '', 'date')}`;

  const ataFields = `<div class="form-section">Ata de registro de preços</div>
    <label class="checkline full"><input type="checkbox" name="hasAta" ${v.ata?.has ? 'checked' : ''}> Possui ata</label>
    ${field('Número da ata', 'ataNumber', v.ata?.number || '')}
    ${field('Início', 'ataStart', v.ata?.start || '', 'date')}
    ${field('Fim', 'ataEnd', v.ata?.end || '', 'date')}
    ${field('Publicação PNCP · início', 'ataPubStart', v.ata?.pubStart || '', 'date')}
    ${field('Publicação PNCP · fim', 'ataPubEnd', v.ata?.pubEnd || '', 'date')}`;

  const paymentFields = `<div class="form-section">Pagamento recorrente</div>
    <label class="checkline full"><input type="checkbox" name="hasPayment" ${v.payment?.has ? 'checked' : ''}> Possui pagamento recorrente</label>
    ${field('Primeiro pagamento', 'paymentFirst', v.payment?.first || '', 'date')}
    ${field('Dia do mês', 'paymentDay', String(v.payment?.day || 10), 'number')}
    ${field('Valor por parcela (R$)', 'paymentValue', String(v.payment?.value || ''), 'text')}
    <p class="help full">Regra aplicada: quando o dia escolhido não existe no mês (ex.: 31 em fevereiro), usa-se o último dia.</p>`;

  const sectiFields = `<div class="form-section">Ordem de fornecimento</div>
    ${field('Número da ordem de fornecimento', 'orderNumber', v.secti?.orderNumber || '', 'text', true)}`;

  const form = `<form id="processForm" novalidate>
    <div class="form-section">Identificação · 1 de 3</div>
    ${field('Número do processo (ex.: 0123/2026)', 'id', v.id || '')}
    ${field('Instituição responsável', 'institution', v.institution || '')}
    ${field('Assunto', 'subject', v.subject || '', 'text', true)}
    ${flow === 'SECTI' ? sectiFields : contractFields + ataFields}
    ${flow === 'FAG' ? paymentFields : ''}
    <div class="form-section">Revisão · 3 de 3</div>
    <p class="help full">O cadastro é salvo como rascunho automaticamente enquanto você preenche.</p>
    <div class="modal-actions">
      <button type="button" class="btn" data-action="close-modal">Fechar e manter rascunho</button>
      <button type="button" class="btn" data-action="save-draft">Salvar e fechar</button>
      <button type="submit" class="btn btn-primary">${uidEdit ? 'Salvar alterações' : 'Adicionar processo'}</button>
    </div>
  </form>`;

  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
        <div class="modal-head"><div><h2 id="modalTitle">${uidEdit ? 'Editar processo' : 'Adicionar processo'}</h2>
          <p class="help">${flow ? `Fluxo ${flow}` : 'Escolha o fluxo para ver os campos adequados.'}</p></div>
          <button class="btn" data-action="close-modal" aria-label="× Fechar">×</button></div>
        ${flow ? form : chooser}
      </div>
    </div>`;
  document.body.style.overflow = 'hidden';
  document.getElementById('processForm')?.addEventListener('submit', handleProcessSubmit);
  document.querySelector('.modal [data-action="close-modal"]')?.focus();
}

function collectForm() {
  const form = document.getElementById('processForm');
  if (!form) return null;
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    out[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return out;
}

function validateForm(f) {
  const errors = [];
  if (!/^\d{1,6}\/\d{4}$/.test((f.id || '').trim())) errors.push('Informe o número no formato 0000/0000.');
  if (!(f.subject || '').trim()) errors.push('Informe o assunto do processo.');
  for (const k of ['contractStart', 'contractEnd', 'contractPubStart', 'contractPubEnd', 'ataStart', 'ataEnd', 'ataPubStart', 'ataPubEnd', 'paymentFirst']) {
    if (f[k] && !parseISO(f[k])) errors.push(`Data inválida em ${k}.`);
  }
  if (f.contractStart && f.contractEnd && f.contractStart > f.contractEnd) errors.push('O fim do contrato deve ser posterior ao início.');
  if (f.ataStart && f.ataEnd && f.ataStart > f.ataEnd) errors.push('O fim da ata deve ser posterior ao início.');
  return errors;
}

function openInvoiceModal(puid) {
  const p = state.processes.find((x) => x.uid === puid);
  if (!p) return;
  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="nfTitle" style="max-width:560px">
        <div class="modal-head"><div><h2 id="nfTitle">Adicionar nota fiscal · ${esc(p.id)}</h2>
          <p class="help">Dados fictícios para demonstração.</p></div>
          <button class="btn" data-action="close-modal" aria-label="× Fechar">×</button></div>
        <form id="nfForm" class="form-grid">
          ${field('Número da nota fiscal', 'number', '', 'text', true)}
          ${field('Fechamento da medição', 'closing', todayISO(), 'date')}
          ${field('Emissão', 'issued', '', 'date')}
          ${field('Envio à contabilidade', 'sent', '', 'date')}
          ${field('Liberação contábil', 'released', '', 'date')}
          ${field('Data prevista de pagamento', 'due', '', 'date')}
          <label class="checkline full"><input type="checkbox" name="needsAlert" checked> Acompanhar com alerta</label>
          <div class="modal-actions full">
            <button type="button" class="btn" data-action="close-modal">Cancelar</button>
            <button type="submit" class="btn btn-primary">Salvar nota fiscal</button>
          </div>
        </form>
      </div>
    </div>`;
  document.body.style.overflow = 'hidden';
  document.getElementById('nfForm')?.addEventListener('submit', handleInvoiceSubmit);
  document.getElementById('nfForm').elements.number.focus();
}

function openImportPreview() {
  const preview = ui.pendingImport;
  if (!preview) return;
  const accepted = preview.rows.filter((r) => r.decision === 'accept').length;
  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="importTitle" style="max-width:760px">
        <div class="modal-head"><div><h2 id="importTitle">Conferir importação</h2>
          <p class="help">${esc(preview.name)} · ${preview.rows.length} linha(s) · ${accepted} aceita(s). Decida linha por linha.</p></div>
          <button class="btn" data-action="close-modal" aria-label="× Fechar">×</button></div>
        <div class="table-wrap"><table><caption>Prévia da importação</caption>
          <thead><tr><th scope="col">#</th><th scope="col">Dados lidos</th><th scope="col">Problemas</th><th scope="col">Decisão</th></tr></thead>
          <tbody>${preview.rows.map((r) => `<tr>
            <td>${r.i}</td><td>${esc(r.raw.id || 'n/d')} · ${esc(r.raw.subject || 'n/d')}</td>
            <td>${r.issues.length ? esc(r.issues.join(', ')) : 'n/d'}</td>
            <td><select data-action="import-decision" data-row="${r.i}" aria-label="Decisão da linha ${r.i}">
              <option value="accept" ${r.decision === 'accept' ? 'selected' : ''}>Aceitar</option>
              <option value="reject" ${r.decision === 'reject' ? 'selected' : ''}>Rejeitar</option>
            </select></td></tr>`).join('')}</tbody>
        </table></div>
        <div class="modal-actions">
          <button class="btn" data-action="close-modal">Cancelar</button>
          <button class="btn" data-action="download-rejected">Baixar rejeitadas (CSV)</button>
          <button class="btn btn-primary" data-action="confirm-import">Importar aceitas</button>
        </div>
      </div>
    </div>`;
  document.body.style.overflow = 'hidden';
  document.querySelector('.modal [data-action="close-modal"]')?.focus();
}

/* ---------------- Ações ---------------- */

function resolveKeys(keys) {
  if (!keys.length) return;
  const affected = computeAlerts().filter((a) => keys.includes(a.key));
  const undo = snapshotUndo(`Concluir ${keys.length} item(ns)`);
  state.resolved.push(...keys.filter((k) => !state.resolved.includes(k)));
  saveState();
  ui.completedToday += keys.length;

  const single = affected.length === 1 ? affected[0] : null;
  const message = single
    ? `${single.label} · ${single.process.id} concluído`
    : `${keys.length} itens concluídos`;

  const finish = () => {
    render();
    setStatus(doneLabel(ui.completedToday));
    toast(message, {
      actionLabel: 'Desfazer',
      undo,
      onAction: () => { undo.restore(); setStatus(''); },
    });
  };

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const cards = [...document.querySelectorAll('[data-action="resolve-alert"]')]
    .filter((b) => keys.includes(b.dataset.key))
    .map((b) => b.closest('.alert, .featured-alert'));
  if (reduced || !cards.length) { finish(); return; }
  cards.forEach((card) => card.classList.add('is-done'));
  setTimeout(finish, 220);
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `painel-prazos-demo-${todayISO()}.json`; a.click();
  URL.revokeObjectURL(url);
  toast('Backup exportado.');
}

function exportCSV() {
  const all = filteredProcesses();
  const cols = [['Processo', (p) => p.id], ['Assunto', (p) => p.subject], ['Instituição', (p) => p.institution],
    ['Fluxo', (p) => p.flow], ['Contrato', (p) => p.contract?.number || ''], ['Fim contrato', (p) => p.contract?.end || ''],
    ['Ata', (p) => p.ata?.number || ''], ['Fim ata', (p) => p.ata?.end || ''], ['Próximo prazo', (p) => processNext(p).text]];
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = [cols.map(([h]) => q(h)).join(';'), ...all.map((p) => cols.map(([, fn]) => q(fn(p))).join(';'))].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'relatorio-painel-prazos.csv'; a.click();
  URL.revokeObjectURL(url);
  toast(`${all.length} linha(s) exportadas em CSV.`);
}

function importBackupFile(file) {
  if (!file) return;
  file.text().then((text) => {
    let incoming;
    try { incoming = JSON.parse(text); } catch { toast('Arquivo inválido.'); return; }
    if (!incoming || !Array.isArray(incoming.processes)) { toast('Não é um backup do Painel de Prazos.'); return; }
    const known = new Set(state.processes.map((p) => p.uid));
    const news = incoming.processes.filter((p) => !known.has(p.uid)).length;
    const dup = incoming.processes.length - news;
    openConfirm({
      title: 'Importar backup',
      message: `${incoming.processes.length} processo(s): ${news} novo(s), ${dup} já existente(s). A importação substitui o painel atual; um backup será baixado antes.`,
      confirmLabel: 'Importar',
      onConfirm: () => {
        exportBackup();
        const undo = snapshotUndo('Importar backup');
        state = incoming;
        saveState(); render();
        toast('Backup importado.', { actionLabel: 'Desfazer', undo, onAction: undo.restore });
      },
    });
  });
}

function importSpreadsheet(file) {
  if (!file) return;
  file.text().then((text) => {
    let rows = [];
    if (file.name.endsWith('.json')) {
      try { const j = JSON.parse(text); rows = Array.isArray(j) ? j : (j.rows || []); } catch { toast('JSON inválido.'); return; }
    } else {
      const lines = text.split(/\r?\n/).filter(Boolean);
      const head = (lines.shift() || '').split(';').map((s) => s.trim().toLowerCase());
      const idx = (name) => head.indexOf(name);
      const iId = idx('id'), iSub = idx('assunto'), iInst = idx('instituicao'), iFlow = idx('fluxo');
      if (iId < 0 || iSub < 0) { toast('CSV precisa das colunas "id" e "assunto".'); return; }
      rows = lines.map((l) => {
        const c = l.split(';');
        return { id: c[iId], subject: c[iSub], institution: c[iInst] || '', flow: c[iFlow] || 'FAG' };
      });
    }
    if (!rows.length) { toast('Nenhuma linha encontrada no arquivo.'); return; }
    ui.pendingImport = {
      name: file.name,
      rows: rows.map((r, i) => {
        const issues = [];
        const id = String(r.id || '').trim();
        if (!/^\d{1,6}\/\d{4}$/.test(id)) issues.push('ID inválido');
        if (!String(r.subject || '').trim()) issues.push('Assunto vazio');
        if (state.processes.some((p) => p.id === id)) issues.push('ID já existe');
        return { i: i + 1, raw: r, issues, decision: issues.length ? 'reject' : 'accept' };
      }),
    };
    openImportPreview();
  });
}

/* ---------------- Eventos ---------------- */

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  const a = t.dataset.action;

  if (a === 'nav') { setView(t.dataset.view); return; }
  if (a === 'toggle-more') { ui.showMore = !ui.showMore; renderNav(); return; }
  if (a === 'toggle-theme') {
    const cur = themePreference;
    themePreference = cur === 'light' ? 'dark' : cur === 'dark' ? 'system' : 'light';
    applyTheme();
    try { localStorage.setItem(THEME_KEY, themePreference); } catch {}
    t.textContent = themeLabel();
    return;
  }
  if (a === 'export-backup') { exportBackup(); return; }
  if (a === 'import-backup') { document.getElementById('backupFile').click(); return; }
  if (a === 'reset-demo') {
    openConfirm({ title: 'Reiniciar demonstração', message: 'Todos os dados fictícios locais serão substituídos pelos dados iniciais.', confirmLabel: 'Reiniciar', danger: true, onConfirm: () => {
      state = seedState(); saveState(); ui.selected.clear(); render(); toast('Demonstração reiniciada.');
    } });
    return;
  }
  if (a === 'toggle-filters') { ui.filtersOpen = !ui.filtersOpen; render(); return; }
  if (a === 'clear-filters') {
    ui.search = ''; ui.type = ui.instrument = ui.publication = ui.deadline = 'all'; ui.from = ui.to = ''; render(); return;
  }
  if (a === 'load-more') { ui.limit += 25; render(); return; }
  if (a === 'sort-report') {
    const key = t.dataset.key;
    ui.reportSort = ui.reportSort.key === key
      ? { key, dir: ui.reportSort.dir * -1 }
      : { key, dir: 1 };
    render(); return;
  }
  if (a === 'open-command') { openCommandPalette(); return; }
  if (a === 'cmd-go') { closeModal(); setView(t.dataset.view); return; }
  if (a === 'open-new') { openProcessModal(); return; }
  if (a === 'choose-flow') { openProcessModal(null, t.dataset.flow); return; }
  if (a === 'open-process') { openDrawer(t.dataset.uid); return; }
  if (a === 'edit-process') { const u = t.dataset.uid; closeDrawer(); openProcessModal(u); return; }
  if (a === 'close-drawer') { closeDrawer(); return; }
  if (a === 'drawer-backdrop') { if (e.target === t) closeDrawer(); return; }
  if (a === 'close-modal') { closeModal(); return; }
  if (a === 'modal-backdrop') { if (e.target === t) closeModal(); return; }
  if (a === 'confirm-action') { const fn = confirmAction; closeModal(); fn?.(); return; }
  if (a === 'add-invoice') { openInvoiceModal(t.dataset.uid); return; }
  if (a === 'delete-process') {
    const u = t.dataset.uid;
    const p = state.processes.find((x) => x.uid === u);
    openConfirm({ title: 'Excluir processo', message: `Excluir "${p?.subject}"? Esta ação pode ser desfeita pelo aviso de confirmação.`, confirmLabel: 'Excluir', danger: true, onConfirm: () => {
      const undo = snapshotUndo('Excluir processo');
      state.processes = state.processes.filter((x) => x.uid !== u);
      saveState(); closeDrawer(); render();
      toast('Processo excluído.', { actionLabel: 'Desfazer', undo, onAction: undo.restore });
    } });
    return;
  }
  if (a === 'resolve-alert') { fillButton(t, () => resolveKeys([t.dataset.key])); return; }
  if (a === 'select-alert') { return; }
  if (a === 'select-all') {
    const all = computeAlerts().filter((x) => ui.avisoKind === 'all' || x.kind === ui.avisoKind);
    if (t.dataset.mode === 'clear') ui.selected.clear();
    else all.forEach((x) => ui.selected.add(x.key));
    render(); return;
  }
  if (a === 'bulk-resolve') { const keys = [...ui.selected]; ui.selected.clear(); resolveKeys(keys); return; }
  if (a === 'toast-action' || a === 'toast-close') return; // handled by listeners
  if (a === 'pay-month') {
    const [y, m] = ui.payMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + Number(t.dataset.delta), 1);
    ui.payMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render(); return;
  }
  if (a === 'cal-view') { ui.calView = t.dataset.view; render(); return; }
  if (a === 'cal-month') {
    const [y, m] = ui.calMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + Number(t.dataset.delta), 1);
    ui.calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render(); return;
  }
  if (a === 'pay-installment') {
    const p = state.processes.find((x) => x.uid === t.dataset.uid);
    const inst = p?.installments?.find((i) => i.uid === t.dataset.inst);
    if (inst) {
      fillButton(t, () => {
        const undo = snapshotUndo('Marcar parcela como paga');
        inst.paid = true; saveState(); ui.completedToday += 1; render();
        setStatus(doneLabel(ui.completedToday));
        toast(`Parcela de ${fmtDate(inst.due)} · ${p.id} marcada como paga`, {
          actionLabel: 'Desfazer',
          undo,
          onAction: () => { undo.restore(); setStatus(''); },
        });
      });
    }
    return;
  }
  if (a === 'config-reset') { ui.configDraft = { ...DEFAULT_CONFIG }; render(); return; }
  if (a === 'config-discard') { ui.configDraft = { ...state.config }; render(); return; }
  if (a === 'config-save') {
    const undo = snapshotUndo('Alterar configuração de alertas');
    state.config = { ...ui.configDraft }; saveState(); render();
    toast('Configuração salva.', { actionLabel: 'Desfazer', undo, onAction: undo.restore }); return;
  }
  if (a === 'step') {
    const key = t.dataset.key;
    ui.configDraft[key] = Math.max(1, Math.min(120, Number(ui.configDraft[key]) + Number(t.dataset.delta))); render(); return;
  }
  if (a === 'report-csv') { exportCSV(); return; }
  if (a === 'report-print') { window.print(); return; }
  if (a === 'resume-draft') { const d = state.drafts[t.dataset.key]; openProcessModal(null, d?.flow || 'FAG', t.dataset.key); return; }
  if (a === 'discard-draft') { delete state.drafts[t.dataset.key]; saveState(); render(); toast('Rascunho descartado.'); return; }
  if (a === 'import-processes') { document.getElementById('importFile')?.click(); return; }
  if (a === 'download-rejected') {
    const rows = (ui.pendingImport?.rows || []).filter((r) => r.decision === 'reject');
    if (!rows.length) { toast('Nenhuma linha rejeitada.'); return; }
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = ['linha;dados;motivos', ...rows.map((r) => `${r.i};${q(JSON.stringify(r.raw))};${q(r.issues.join(', '))}`)].join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'linhas-rejeitadas.csv'; link.click();
    URL.revokeObjectURL(url);
    return;
  }
  if (a === 'confirm-import') {
    const rows = (ui.pendingImport?.rows || []).filter((r) => r.decision === 'accept');
    if (!rows.length) { toast('Nenhuma linha aceita.'); return; }
    const undo = snapshotUndo('Importar planilha');
    for (const r of rows) {
      state.processes.push(processFromForm({
        id: String(r.raw.id).trim(), subject: String(r.raw.subject).trim(),
        institution: r.raw.institution || 'Instituição fictícia',
        hasContract: false, hasAta: false, hasPayment: false,
      }, r.raw.flow === 'SECTI' ? 'SECTI' : 'FAG'));
    }
    ui.pendingImport = null;
    closeModal(); saveState(); render();
    toast(`${rows.length} processo(s) importado(s).`, { actionLabel: 'Desfazer', undo, onAction: undo.restore });
    return;
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  const a = t.dataset.action;
  if (a === 'toggle-col') {
    if (t.checked) ui.hiddenCols.delete(t.dataset.key);
    else ui.hiddenCols.add(t.dataset.key);
    render(); return;
  }
  if (a === 'import-decision') {
    if (ui.pendingImport) ui.pendingImport.rows[Number(t.dataset.row) - 1].decision = t.value;
    return;
  }
  if (a === 'filter-kind') { ui.avisoKind = t.value; render(); return; }
  if (a === 'filter') { ui[t.dataset.key] = t.value; render(); return; }
  if (a === 'select-alert') {
    if (t.checked) ui.selected.add(t.dataset.key); else ui.selected.delete(t.dataset.key);
    render(); return;
  }
  if (t.id === 'backupFile') { importBackupFile(t.files?.[0]); t.value = ''; return; }
  if (t.id === 'importFile') { importSpreadsheet(t.files?.[0]); t.value = ''; return; }
  if (a === 'config-input') {
    const n = Math.max(1, Math.min(120, Number(t.value) || 1));
    ui.configDraft[t.dataset.key] = n; render(); return;
  }
});

let searchTimer;
let draftTimer;
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.action === 'search') {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { ui.search = t.value; render(); document.querySelector('[data-action="search"]')?.focus(); }, 180);
  }
  if (t.id === 'processForm') {
    const draftKey = currentEditUid ? `edit:${currentEditUid}` : 'new';
    state.drafts[draftKey] = { ...collectForm(), flow: t.querySelector('[name="orderNumber"]') ? 'SECTI' : (document.querySelector('.modal .help')?.textContent.includes('SECTI') ? 'SECTI' : 'FAG'), savedAt: todayISO() };
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveState, 250);
  }
});

function shake(el) {
  if (!el) return;
  el.classList.remove('field-shake');
  void el.offsetWidth;
  el.classList.add('field-shake');
  el.addEventListener('animationend', () => el.classList.remove('field-shake'), { once: true });
}

function fillButton(btn, done) {
  if (!btn || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { done(); return; }
  const fill = document.createElement('span');
  fill.className = 'fill';
  fill.setAttribute('aria-hidden', 'true');
  btn.appendChild(fill);
  void btn.offsetWidth;
  btn.classList.add('is-filling');
  let finished = false;
  const complete = () => {
    if (finished) return;
    finished = true;
    btn.removeEventListener('transitionend', complete);
    btn.setAttribute('data-filled', 'true');
    const check = document.createElement('span');
    check.className = 'fill-check';
    check.textContent = '✓';
    check.setAttribute('aria-hidden', 'true');
    btn.appendChild(check);
    setTimeout(done, 200);
  };
  btn.addEventListener('transitionend', complete);
  setTimeout(complete, 320);
}

function handleProcessSubmit(e) {
  e.preventDefault();
    const f = collectForm();
    const errors = validateForm(f);
    if (errors.length) {
      document.querySelector('.error-summary')?.remove();
      const box = document.createElement('div');
      box.className = 'error-summary';
      box.setAttribute('role', 'alert');
      box.innerHTML = `<strong>Há ${errors.length} problema(s):</strong><br>` + errors.map((x) => esc(x)).join('<br>');
      document.getElementById('processForm').prepend(box);
      box.scrollIntoView({ block: 'center', behavior: 'instant' });
      const firstInput = document.getElementById('processForm').querySelector('input');
      firstInput?.focus();
      shake(firstInput);
      return;
    }
    const flow = document.getElementById('modalTitle')?.textContent.includes('SECTI')
      || f.orderNumber !== undefined ? 'SECTI' : 'FAG';
    const undo = snapshotUndo(currentEditUid ? 'Editar processo' : 'Adicionar processo');
    if (currentEditUid) {
      const p = state.processes.find((x) => x.uid === currentEditUid);
      if (p) {
        const updated = processFromForm(f, flow);
        Object.assign(p, { id: updated.id, subject: updated.subject, institution: updated.institution, flow });
        p.contract = updated.contract; p.ata = updated.ata; p.payment = updated.payment;
        p.installments = updated.installments;
        if (flow === 'SECTI') p.secti = { ...p.secti, orderNumber: f.orderNumber || '' };
      }
      delete state.drafts[`edit:${currentEditUid}`];
    } else {
      state.processes.push(processFromForm(f, flow));
      delete state.drafts.new;
    }
    saveState(); closeModal(); render();
  toast('Processo salvo.', { actionLabel: 'Desfazer', undo, onAction: undo.restore });
}

function handleInvoiceSubmit(e) {
  e.preventDefault();
    const f = Object.fromEntries([...e.target.elements].filter((el) => el.name).map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]));
    if (!/^NF-?\d{4}-\d+$/i.test(String(f.number || '').trim())) {
      toast('Informe um número no formato NF-2026-0001.');
      shake(e.target.elements.number);
      return;
    }
    const p = state.processes.find((x) => x.uid === currentDrawerUid);
    if (!p) return;
    const undo = snapshotUndo('Adicionar nota fiscal');
    p.secti = p.secti || { orderNumber: '', invoices: [] };
    p.secti.invoices.push({
      uid: uid(), number: f.number.trim(), closing: f.closing, issued: f.issued,
      sent: f.sent, released: f.released, due: f.due, paid: '', needsAlert: !!f.needsAlert,
    });
    saveState(); closeModal(); render(); openDrawer(p.uid);
  toast('Nota fiscal salva.', { actionLabel: 'Desfazer', undo, onAction: undo.restore });
}

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault(); openCommandPalette(); return;
  }
  if (e.key === 'Escape') {
    if (document.getElementById('modalRoot').innerHTML) { closeModal(); return; }
    if (document.getElementById('drawerRoot').innerHTML) { closeDrawer(); return; }
    if (ui.selected.size) { ui.selected.clear(); render(); return; }
  }
  const modal = document.querySelector('.modal');
  if (modal) trapFocus(modal, e);
  const drawer = document.querySelector('.drawer');
  if (drawer) trapFocus(drawer, e);
});

/* ---------------- Boot ---------------- */

try { themePreference = localStorage.getItem(THEME_KEY) || 'system'; } catch {}
applyTheme();
const themeBtn = document.querySelector('[data-action="toggle-theme"]');
if (themeBtn) themeBtn.textContent = themeLabel();

applyUrlState();
window.addEventListener('popstate', () => {
  applyUrlState();
  ui.selected.clear();
  render();
});
render();
