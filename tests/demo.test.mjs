import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const css = readFileSync(path.join(root, 'styles.css'), 'utf8');
const js = readFileSync(path.join(root, 'app.js'), 'utf8');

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

console.log('demo.test.mjs: OK');
