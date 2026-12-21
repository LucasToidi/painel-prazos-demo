# Painel de Prazos — Demonstração

Versão **demo**, independente e autocontida do sistema de acompanhamento de prazos contratuais. Serve para demonstrar o produto sem depender de Supabase, credenciais ou backend: **todos os dados são fictícios** e ficam apenas no `localStorage` do navegador.

> **Aviso:** este repositório é uma reconstrução para fins de demonstração/portfólio. Não reproduz o código proprietário do sistema original, não usa dados reais e não se conecta a nenhum serviço externo.

**Deploy (GitHub Pages):** `https://lucastoidi.github.io/painel-prazos-demo/`

---

## O que a demo mostra

- **Visão geral** com 4 sinais priorizados (vencidos, vencem hoje, em alerta, pendências) — em vez de 9 cards disputando atenção.
- **Quadro de Avisos** agrupado por faixa de urgência, com filtro por tipo, seleção múltipla, conclusão em lote e **Desfazer** persistente.
- **Processos FAG/SECTI** com busca, filtros colapsáveis (`Filtros (n)`), chips removíveis, cadastro com escolha de fluxo, campos condicionais, rascunho automático e painel lateral de detalhes (não-modal).
- **Pagamentos** por mês, parcelas recorrentes com regra explícita para o dia 31, e notas fiscais SECTI.
- **Calendário** mensal com legenda por tipo e prefixo textual (`PG`, `CT`, `ATA`, `PNCP`, `NF`), além de agenda contínua de próximos eventos.
- **Renovações**, **Pendências**, **Rascunhos** e **Configuração de alertas** com prévia de impacto antes de salvar.
- **Relatórios** usando os mesmos filtros da tela de Processos, com exportação CSV e impressão/PDF via CSS `@media print`.
- **Backup/importação JSON e CSV** com prévia linha a linha (Aceitar/Rejeitar), motivos por linha e CSV de rejeitadas — use `amostra-importacao.csv` como exemplo.
- **Filtros compartilháveis na URL**, ordenação com `aria-sort`, colunas ocultáveis no relatório e paleta de comandos `Ctrl/⌘+K`.
- **Tema claro/escuro/sistema** por tokens semânticos, com `meta theme-color` sincronizado e `prefers-reduced-motion`.

As regras de negócio implementadas incluem: antecedência configurável para pagamento, renovação de contrato, fim de ata, emissão de nota fiscal (5 dias antes da medição) e pagamento SECTI (após liberação contábil).

## Rodando localmente

Não há dependências npm. Use qualquer servidor estático:

```bash
# Opção 1 (Node 18+)
node server.js
# abra http://localhost:5173

# Opção 2 (Python)
python -m http.server 5173
# abra http://localhost:5173
```

> Abrir `index.html` diretamente com `file://` não funciona porque o projeto usa módulos ES.

Para encerrar o servidor Node: `Ctrl+C`.

## Publicando no GitHub Pages

1. Crie o repositório `painel-prazos-demo` na sua conta (ou aceite o remote já configurado).
2. Envie o código:
   ```bash
   git remote add origin https://github.com/LucasToidi/painel-prazos-demo.git
   git branch -M main
   git push -u origin main
   ```
3. No GitHub: **Settings → Pages → Build and deployment** → Source: **Deploy from a branch** → Branch: `main` / `/(root)` → Save.
4. A URL será `https://lucastoidi.github.io/painel-prazos-demo/`.

O projeto é 100% estático; não precisa de build, variáveis de ambiente nem `base` customizado porque todos os caminhos são relativos.

## Estrutura

| Arquivo | Papel |
|---|---|
| `index.html` | Casca da aplicação (sidebar, topbar, regiões de conteúdo) |
| `styles.css` | Design tokens, componentes, responsividade, estilos de impressão |
| `app.js` | Estado, regras de negócio, renderização das views e interações |
| `data.js` | Gerador de dados fictícios e helpers de data/moeda |
| `server.js` | Servidor estático mínimo para desenvolvimento local |
| `docs/IMPROVEMENTS.md` | Melhorias aplicadas a partir da auditoria e o que ficou de fora |

## Decisões de design

A paleta original (verde/âmbar/vermelho sobre fundo escuro) foi substituída por um sistema com **azul índigo como primário**, superfícies claras e neutros frios, com tema escuro por tokens. A intenção é reduzir fadiga em telas densas e tornar a hierarquia mais explícita — sem perder a semântica de urgência (vermelho = vencido, âmbar = atenção, verde = concluído).

Os princípios aplicados vêm de: Nielsen Norman Group (heurísticas e tabelas de dados), WCAG 2.2 (contraste, alvos de toque, mensagens de status), Material 3 (densidade), Carbon (filtros, empty states, notificações), Polaris (index table, ações em massa), Atlassian (tipos de mensagem), GOV.UK (tabelas, datas e error summary). Detalhes em `docs/IMPROVEMENTS.md`.

## Acessibilidade

- Navegação por teclado com `:focus-visible` global e armadilha de foco em diálogos.
- `aria-live`/`role="status"` para toasts e contadores; `role="dialog"`/`aria-labelledby` nos diálogos.
- Tabelas com `<caption>` e `scope`, números alinhados à direita.
- Alvos de toque ≥ 44 px no mobile; textos secundários ≥ 11,5 px com contraste AA.
- `prefers-reduced-motion` desativa transições.

## O que não está nesta demo (de propósito)

Autenticação, Supabase/PostgREST, RLS, sincronização entre dispositivos, e-mail/push, XLSX real e testes automatizados. A demo existe para mostrar o **produto e a experiência**; a auditoria completa com essas recomendações está em `~/Downloads/painel-prazos-auditoria/`.

## Dados

Todos os processos, números, instituições e valores são inventados. Nada é enviado pela rede. Use **Reiniciar demo** para voltar ao estado inicial.

## Créditos

A passada final de acabamento (espaçamento, cor, tipografia, ícones e copy) segue o método de [unslop](https://github.com/heydamir/unslop), criado por Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), licenciado sob **CC BY 4.0**. Nenhum dado ou funcionalidade foi inventada — apenas a forma foi refinada.
