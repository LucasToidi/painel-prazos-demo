import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const css = readFileSync(path.join(root, 'styles.css'), 'utf8');
const js = readFileSync(path.join(root, 'app.js'), 'utf8');
const dataJs = readFileSync(path.join(root, 'data.js'), 'utf8');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');

// Bug: .nav { display: grid } vence a regra de UA [hidden] { display: none }
assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important/, 'CSS deve forçar [hidden] a display:none');

// Ao navegar para uma seção do submenu, o painel "Mais seções" deve recolher
const setView = js.slice(js.indexOf('function setView('), js.indexOf('/* ---------------- Views'));
assert.match(setView, /ui\.showMore\s*=\s*false/, 'setView deve fechar o submenu');

// Feedback ao concluir itens: mensagem específica e animação de saída
assert.match(js, /\.classList\.add\(['"]is-done['"]\)/, 'deve animar o cartão concluído');
assert.match(js, /concluíd/, 'o toast de conclusão deve usar a palavra "concluído"');
assert.match(css, /\.alert\.is-done/, 'deve existir estilo para o cartão concluído');

// Calendário: clicar num evento deve abrir o processo correspondente
const cal = js.slice(js.indexOf('function viewCalendario('), js.indexOf('function viewPendencias('));
assert.match(cal, /class="cal-event \$\{e\.kind\}"[^>]*data-action="open-process"[^>]*data-uid="\$\{e\.uid\}"/,
  'evento do calendário deve apontar para o processo (data-action/data-uid)');
assert.match(cal, /data-action="open-process"[^>]*>\$\{esc\(e\.text\)\}/,
  'evento na agenda de próximos eventos deve abrir o processo');

// Otimização: computeAlerts memoizado e autosave de rascunho com debounce
assert.match(js, /let alertsCache = null/, 'computeAlerts deve ter cache');
assert.match(js, /function invalidateAlerts\(\)/, 'deve haver invalidação explícita do cache');
assert.match(js, /draftTimer/, 'autosave de rascunho deve ser debounced');

// Filtros compartilháveis: estado da tela Processos na URL
assert.match(js, /function syncFilterUrl\(\)/, 'filtros devem ser sincronizados na URL');
assert.match(js, /new URLSearchParams\(location\.search\)/, 'estado inicial deve vir da URL');

// Relatório ordenável com semântica ATS/acessibilidade
assert.match(js, /data-action="sort-report"/, 'cabeçalhos do relatório devem ordenar');
assert.match(js, /aria-sort/, 'cabeçalhos devem expor aria-sort');
assert.match(js, /localeCompare/, 'ordenação deve usar localeCompare(pt-BR)');

// Paleta de comandos (padrão de dashboards de admin)
assert.match(js, /function openCommandPalette\(\)/, 'deve existir paleta de comandos');
assert.match(js, /metaKey\s*\|\|\s*e\.ctrlKey/, 'atalho Ctrl/Cmd+K deve abrir a paleta');

// Padrões de otimização (RxDB/Dexie/web.dev): índice derivado e flush
assert.match(js, /const alertsByProcess = new Map\(\)/, 'avisos devem ser indexados por processo');
assert.match(js, /alertsByProcess\.get\(p\.uid\)/, 'processNext deve consultar o índice');
assert.match(js, /function flushDraft\(\)/, 'rascunho deve ter flush explícito');
assert.match(js, /visibilitychange/, 'flush do rascunho no visibilitychange');
assert.match(dataJs, /new Intl\.DateTimeFormat\('pt-BR'/, 'formatadores Intl devem ser hoisted');

// shadcn-admin: barra de ações em lote acessível
const avisosView = js.slice(js.indexOf('function viewAvisos('), js.indexOf('function filterBar('));
assert.match(avisosView, /role="toolbar"/, 'bulk-bar deve ter role=toolbar');
assert.match(avisosView, /sr-only/, 'seleção deve ser anunciada a leitores de tela');

// satnaing/shadcn-admin: tema com 3 estados e meta theme-color
assert.match(js, /prefers-color-scheme: dark/, 'tema sistema deve ser suportado');
assert.match(js, /theme-color/, 'meta theme-color deve acompanhar o tema');

// shadcn view-options: colunas ocultáveis no relatório
assert.match(js, /hiddenCols/, 'relatório deve permitir ocultar colunas');
assert.match(js, /toggle-col/, 'controle de visibilidade de coluna deve existir');

// react-day-picker/FullCalendar: tokens e visões do calendário
assert.match(js, /calView/, 'calendário deve ter visão Mês/Lista');
assert.match(js, /data-kind="\$\{e\.kind\}"/, 'eventos devem expor data-kind');
assert.match(css, /--cal-today-color/, 'calendário deve usar tokens próprios');

// OpenContracts: aprovação/rejeição por linha na importação
assert.match(js, /pendingImport/, 'importação deve montar preview por linha');
assert.match(js, /import-decision/, 'cada linha do preview deve ter decisão');
assert.match(js, /rejeitadas/, 'deve haver export das linhas rejeitadas');

// Vercel Web Interface Guidelines (aplicadas ao demo)
assert.match(html, /skip-link/, 'deve haver link "Ir para o conteúdo"');
assert.match(html, /⌘&nbsp;K/, 'atalho deve usar espaço ininterrupto');
assert.match(html, /toastRoot[^>]*aria-live="polite"/, 'toasts devem ser anunciados');
assert.match(css, /touch-action:\s*manipulation/, 'alvos devem evitar duplo-toque');
assert.match(css, /overscroll-behavior:\s*contain/, 'modais/drawers devem conter overscroll');
assert.match(css, /scroll-margin-top/, 'cabeçalhos não devem ficar sob elementos fixos');
assert.match(css, /text-wrap:\s*balance/, 'cabeçalhos devem evitar viúvas');
assert.match(css, /font-size:\s*16px/, 'inputs mobile devem ter 16px (evita zoom no iOS)');
assert.match(css, /overflow-x:\s*hidden/, 'evitar scroll horizontal indesejado');
assert.match(js, /beforeunload/, 'avisar antes de sair com rascunho pendente');
assert.match(js, /popstate/, 'Voltar/Avançar deve restaurar o estado');
assert.match(js, /spellcheck="false"/, 'identificadores devem desativar corretor');
assert.match(js, /document\.title =/, 'título deve refletir a view atual');
assert.match(js, /closest\('\.alert, \.featured-alert'\)/, 'Concluir deve funcionar também na capa da fila');
assert.match(js, /is-filling/, 'botões de conclusão devem ter feedback de preenchimento');
assert.match(css, /\.btn\.is-filling \.fill/, 'feedback de preenchimento deve existir no CSS');
assert.match(js, /data-filled/, 'botão deve ter etapa de confirmação após preencher');
assert.match(js, /is-leaving/, 'toast deve ter animação de saída');

console.log('demo.test.mjs: OK');
