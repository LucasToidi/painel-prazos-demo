# Melhorias aplicadas (a partir da auditoria)

Este documento registra o que da auditoria foi efetivamente aplicado nesta versão demo e o que ficou de fora. A auditoria completa está em `~/Downloads/painel-prazos-auditoria/`.

## 1. Segurança e robustez (itens P0 da auditoria)

| Achado | Como foi tratado aqui |
|---|---|
| XSS em campos interpolados em `innerHTML` | Helper `esc()` aplicado a **todo** valor interpolado em templates. Nenhum campo de formulário é inserido sem escape. |
| URL/chave do Supabase fixas no bundle | Não existe Supabase nesta demo — nada é fixo nem enviado à rede. |
| `updated_at` do cliente | Sem backend; o estado é local e serializado com `JSON.stringify`. A recomendação de trigger/RPC fica registrada para a versão real. |
| Datas inválidas (02/31) e comparação por string | `parseISO()` valida por round-trip; `diffDays()` converte para `Date` antes de comparar. Formulário valida datas e intervalos. |
| ID importado sem barra virando `NNN/undefined` | Importação exige `^\d{1,6}/\d{4}$`; linhas inválidas são contabilizadas e rejeitadas. |
| Perda silenciosa em conflito de sync | Sem sync. Undo é uma pilha de snapshots com toast que **persiste até dispensa** (30 s), conforme Carbon/WCAG. |
| Falhas de `localStorage` engolidas | `saveState()` sinaliza falha na barra de status com orientação para exportar backup. |
| Ausência de schema versionado | Estado tem `version: 1`; carga ignora formatos desconhecidos. |
| Modo demo por query string | Demo é o próprio produto aqui — banner fixo no topo, sem parâmetro oculto. |

## 2. UX e carga cognitiva (achados F1–F28)

| Achado | Aplicação |
|---|---|
| F1 erro prévio no login | Login removido na demo; nenhum erro aparece sem ação do usuário. |
| F2 fundo rola atrás de overlays | `overflow:hidden` no `body` enquanto modal/drawer aberto, com focus trap e `Esc`. |
| F3/F4 excesso de filtros | Painel colapsável `Filtros (n)`, campos subgroupados, chips com contagem e "Limpar filtros". |
| F5 selects auto-rotulados | Rótulo visível persistente acima de cada controle. |
| F6 FAG com "Instituição: SECTI" | Fluxo é escolhido antes do formulário; o campo de ordem de fornecimento só existe em SECTI. |
| F7 quatro saídas no modal | Três ações com semântica explícita: "Fechar e manter rascunho", "Salvar e fechar", "Adicionar/Salvar processo". |
| F8 `Esc` de dois passos | `Esc` fecha diretamente (rascunho já autosavado). |
| F9 badge de "não salvas" inconsistente | `dirty` é derivado da comparação entre rascunho e estado salvo; botões acompanham o estado real. |
| F10 texto promete "cada tipo" | Configuração agora cobre **5** tipos, incluindo SECTI. |
| F11 avisos repetidos | Agrupamento por faixa de urgência + seleção múltipla + conclusão em lote. |
| F12 quatro rótulos para o mesmo desfecho | Verbo único "Concluir" em todos os avisos. |
| F13 filtro sem SECTI | Filtro "Notas fiscais SECTI" incluído. |
| F14 undo que expira silenciosamente | Toast com ação persiste 30 s e pode ser fechado manualmente. |
| F15 três categorias com a mesma cor | Cores + prefixos textuais distintos (`PG`, `CT`, `ATA`, `PNCP`, `NF`). |
| F16 "Agenda do mês" com outros meses | Renomeado para "Próximos eventos". |
| F17 `title` como único texto | `aria-label` descritivo nos eventos do calendário. |
| F18 subtítulo único | Título/subtítulo por view em `TITLES`. |
| F19 "0" e tabelas vazias sem loading | Sem requisições remotas; renderização é síncrona. |
| F20 nav com 10 itens no mobile | 5 primários na barra inferior + "Mais seções" no desktop. |
| F21 alvos de toque pequenos | `min-height:44px` em todos os botões no breakpoint mobile. |
| F22 tabela SECTI com 10 colunas | Sem scroll problemático na demo (5 colunas); mantido `overflow:auto` com dica. |
| F23 coluna de ações sem cabeçalho | `<th><span class="sr-only">Ações</span></th>`. |
| F24 nove botões "Ir" idênticos | Cards com sinais; ação única "Ver quadro de avisos". |
| F25 severidade só por cor | Texto "URGENTE / HOJE / ATENÇÃO / CONFERIR" em cada card. |
| F26 sem progresso no formulário | Seções numeradas "1 de 3" e "3 de 3". |
| F27 explicação só em `title` | Texto visível: regra do dia 31 e autosave explicados no formulário. |
| F28 "Alerta não configurado" sem saída | Configuração unificada e prévia de impacto na tela própria. |

## 3. Design systems e acessibilidade

- **Tokens semânticos** (`--surface`, `--text`, `--muted`, `--danger`, `--warning`, etc.) com tema claro/escuro.
- **Contraste**: `--muted #566479` sobre branco (~6:1); primário `#2F5BEA` (~5:1); textos pequenos ≥ 11,5 px.
- **`:focus-visible` global**, `aria-labelledby` em diálogos, `role="alertdialog"` na confirmação, `aria-live` em status/toasts.
- **`prefers-reduced-motion`** desativa transições. Sem bounce/spring (o detector B marcou `bounce-easing` como advisory).
- **Tabelas** com `<caption>`, `scope="col"`, cabeçalho sticky e números à direita (GOV.UK / NN/g).
- **Empty states** substituem a lista vazia e oferecem um único CTA (Carbon / Polaris).
- **Ações destrutivas** em diálogo `danger` com nome do objeto e possibilidade de desfazer (Carbon / Fluent).
- **Densidade** controlada por grid responsivo; fonte não encolhe quando o container encolhe (Material 3).

## 4. Arquitetura (o que ficou de fora e por quê)

A demo é deliberadamente local, então não aplicamos: RLS/policies, Postgres normalizado, `pg_cron`, Edge Functions, e-mail/push, Realtime, Sentry/PITR e testes com Playwright/pgTAP. Todas essas recomendações estão preservadas em `~/Downloads/painel-prazos-auditoria/04-arquitetura-supabase.md` e devem ser aplicadas ao sistema real quando houver acesso ao repositório e ao schema.

Também não houve auditoria com leitor de tela real nem teste em conexão lenta — a validação foi visual, por DOM e por console do navegador.

## 5. Validação realizada

- Servidor local `node server.js` + navegador Chromium em `http://localhost:5173`.
- Fluxos exercitados: navegação entre as 10 views, conclusão de avisos e desfazer, cadastro de processo FAG, edição/configuração de alertas, calendário, relatório, abertura de detalhes, inclusão de nota fiscal e alternância de tema.
- Console sem erros após cada fluxo.
