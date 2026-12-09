# CLAUDE.md — Memória viva do Gresk Rewards MAX (antigo Rewards Max BR)

> Este arquivo é a memória do projeto. Ler **antes** de qualquer mudança e atualizar **imediatamente**
> quando algo for descoberto, quebrar ou funcionar. Tudo em português.
> Legenda de confiança: ✅ verificado na prática · ⚠️ suposição / não verificado · ❌ não funciona

---

## 1. Visão geral

Extensão Chrome/Edge (Manifest V3) para maximizar pontos do Microsoft Rewards no **Brasil**
com mínimo esforço, priorizando comportamento humano. Objetivo do usuário: gift cards Xbox (GTA VI).
Usuário tem Xbox Series X + Game Pass compartilhada.

- Docs de referência: `README.md`, `docs/ESPECIFICACAO.md`, `docs/FLUXO-DIARIO.md`
- Carregar: `chrome://extensions` → Modo desenvolvedor → Carregar sem compactação → pasta do projeto
- Sem build: JS puro, ES modules no service worker/popup/options.

### Marca (pedido do usuário 2026-12-01)
- Nome: **Gresk Rewards MAX** (manifest, títulos, notificações, logs `[Gresk Rewards MAX]`).
- Logo: "REWARDS MAX" em degradê e **"GRESK" com metade do tamanho, centralizado embaixo do "MAX"**
  (`.brand > .w + .maxcol > (.max + .gresk)`; barra 16px/8px, popup 18px/9px). Ícone = controle.
- Links do criador em `src/utils/constants.js → CREATOR_LINKS` (youtube, instagram, paypal, mercadoPago, pix).
  **Botão só aparece se o link estiver preenchido.** Popup tem seção "Apoie o Gresk"; ❤️ Doar abre
  `src/donate/donate.html` (Pix com copiar chave, Mercado Pago, PayPal). Nenhum dado de pagamento passa pela extensão.
- ✅ 2026-12-01: preenchidos YouTube (@otacilioNetogja), Instagram (greskgja) e Pix (chave aleatória). PayPal e Mercado Pago vazios (botões ocultos).

## 2. Regras de trabalho (obrigatórias)

1. Atualizar este arquivo a cada descoberta (seletor, limite, padrão da Microsoft, erro).
2. Registrar todo erro na seção 8 e **nunca repetir** a abordagem.
3. Funcionalidade reutilizável → virar skill em `skills/` e documentar na seção 9.
4. Interface 100% pt-BR. Modo seguro é o padrão.
5. Nunca enviar dados para servidores externos. Nada de telemetria.
6. Seletores do DOM ficam isolados em um único arquivo (`src/utils/selectors.js`, a criar) — nunca espalhados.

## 3. Arquitetura

| Arquivo | Papel | Estado |
|---|---|---|
| `manifest.json` | MV3, SW como module; perms: storage, alarms, notifications, tabs | ok |
| `src/background/service-worker.js` | alarms, mensagens (mapa `handlers`), sincronização | ok (buscas ainda placeholder) |
| `src/content/content.js` | IIFE autocontida; no Rewards baixa /dashboard e /earn, extrai o flight e envia ao SW (`DASHBOARD_FLIGHT`); no Bing faz as buscas | ok |
| `src/utils/dashboard-parser.js` | parse puro do flight data Next.js (`extractFlight`, `findModels`, `parseRewards`) | ✅ validado em dados reais |
| `src/popup/*` | **simplificado (1.5.1, pedido do usuário)**: pontos de hoje x/máx com barra, placar de tarefas (mesmo da barra), saldo, Sincronizar, interruptor **👁 Barra nas páginas** (`settings.showOverlay`), ⚡ Fazer tudo, Abrir o Rewards, apoio e versão. Lista de tarefas, séries/bônus, nível, troféus, velocidade e Xbox saíram (o detalhe fica na barra) | ok |
| `src/options/*` | configurações | básico (etapa 6) |
| `src/overlay/overlay.js` | barra gamer em todas as páginas (Shadow DOM fechado), lê `chrome.storage` ao vivo | ok |
| `src/login/*` | tela "Fazer login" (pt-BR); botão leva ao dashboard na mesma aba | ok |
| `src/utils/storage.js` | cache local, virada de dia, streak, `applyDashboardSnapshot` | ok |
| `src/utils/search-engine.js` | gerador de termos realistas (templates pt-BR + listas), evita repetidos de 7 dias | ok |
| `src/utils/speedtest.js` | teste de velocidade (só SW): ping/download/upload na Cloudflare → `storage.local.speedTest` | ✅ 1.4.0 |
| `src/utils/helpers.js` | datas LOCAIS, `rewardsDateKey()` (MM/DD/YYYY) | ok |

### Fluxo de sincronização
1. Popup → `SYNC_NOW` → SW.
2. SW pede `REQUEST_SYNC` a uma aba do dashboard já aberta; se não houver, abre `rewards.bing.com`
   em segundo plano (id salvo em `chrome.storage.session.syncTabId`).
3. Content script baixa `/dashboard` e `/earn` (mesma origem, cookies do usuário), extrai o flight data e envia
   `DASHBOARD_FLIGHT` (ou `DASHBOARD_SYNC_ERROR`). Também sincroniza sozinho 1,5–4 s após abrir o dashboard.
4. SW parseia, grava em `rewardsData`, grava `debugDashboard` (só nomes de chaves + avisos),
   fecha a aba de sync e manda `DATA_UPDATED` para o popup.
5. Timeout 45 s → assume deslogado (a aba foi para `login.live.com`, onde não rodamos) e transforma
   a aba de sync na tela `src/login/login.html`.

### Sincronização no Edge (1.4.0) ✅ 2026-12-03
- O Edge **bloqueia extensões no rewards.bing.com** (Claude in Chrome no Edge: "The extensions gallery cannot be scripted";
  nem screenshot). Nosso content script não roda lá → o sync antigo dava timeout e mostrava "não está logado" (erro 30).
- No www.bing.com funciona. `IS_EDGE` (SW, `navigator.userAgentData.brands` tem "Microsoft Edge") → `syncViaFlyout()`:
  1) `fetch` direto do SW em `www.bing.com/rewards/panelflyout?partnerId=BrowserExtensions` ⚠️ (não testado se o Edge manda os
  cookies); 2) senão pede `REQUEST_FLYOUT` a uma aba do Bing aberta ou abre uma em segundo plano (espera até 30 s e fecha).
  ✅ Testado no Edge do usuário: o fetch na mesma origem do bing.com devolve `flyoutViewModel` com saldo 8700, PCSearch 15/15,
  Daily Set e Mais atividades. `parsePanelFlyout()` no parser; nível, séries por parceiro e bônus não vêm (o SW mantém os antigos).
- ❌ O panelflyout **não traz** as séries por parceiro (Série Bing, minutos no Edge, check-in do app), nível nem bônus
  (conferido no Edge 2026-12-03: só `streakPromotion` = série diária 3, `streakBonusPromotions` 3/3 e 0/5, `dailyCheckInPromotion`
  0/12 `edgedailystreak`). Por isso, antes do painel, o SW tenta `fetch` direto de `rewards.bing.com/dashboard` e `/earn`
  ❌ 2026-12-03: no Edge do usuário NÃO funcionou (a barra ficou com o card cinza = `syncVia` "bing"); mantido como tentativa barata. `rewardsData.syncVia` = "rewards" | "bing". Com "bing" e sem
  séries, a barra mostra o card cinza **"Séries Bing · Edge · app – ver no Rewards"** (`p-limited`) e o popup diz "(pelo Bing, resumido)".
- No Edge, recarregar a extensão (`onInstalled` reason "update") já sincroniza sozinho; o card `p-limited` também aparece no Edge
  enquanto `syncVia` não for "rewards" (dado antigo sem `syncVia` deixava a barra sem aviso — visto pelo usuário 2026-12-03).
- Logoff só no rewards.bing.com não desloga o bing.com: o painel do Bing continua respondendo e a extensão segue "conectada"
  (as pesquisas no Bing continuam valendo para a conta).
- Login no Edge: `START_LOGIN` guarda `loginTabId`; quando essa aba chega no `rewards.bing.com/dashboard`, sincroniza pelo Bing.
- No Edge **não dá** para: atividades automáticas (`startActivities` retorna 0), destacar cartão do Daily Set/Mais atividades.
- Claude in Chrome também conecta no Edge do usuário ("Browser 1" em `list_connected_browsers`).

### Fluxo de login (pedido do usuário: "a extensão abre a tela de ir fazer login")
- Deslogado é detectado no content por: path `/welcome|signin|login` ⚠️, HTTP 401/403, ou HTML no lugar de JSON.
  Content manda `DASHBOARD_SYNC_ERROR { needsLogin: true }` → `rewardsData.needsLogin = true`.
- Se a aba era a de sync em segundo plano → vira a tela de login (ativa). Se era aba aberta pelo
  usuário → não mexemos nela (ele já está vendo a página da Microsoft).
- Popup com `needsLogin` troca "Sincronizar" por "🔐 Fazer login" (`OPEN_LOGIN`).
- Botão da tela de login → `LOGIN_STARTED` (session `loginPending`) e navega para rewards.bing.com.
  Ao sincronizar com sucesso depois disso → notificação "Login feito! ✅".
- Na instalação, a extensão já tenta sincronizar sozinha (e abre o login se precisar).
- Nunca digitamos/vemos a senha: o login é 100% na página da Microsoft.

- ✅ 2026-12-03 (1.3.4): botão Entrar = `URLS.REWARDS_LOGIN` (`/auth/login?ru=%2Fdashboard`, abre o login.live.com).
  Popup mostra `#loginCard` quando deslogado, com erro ou nunca sincronizado: "🔐 Entrar na minha conta Rewards"
  (`START_LOGIN`, direto, sem passar pela tela intermediária) e "✔ Já estou logado – reconhecer" (sincroniza).
  O link "Sincronizar" não vira mais "Fazer login". Deslogado, o site cai em `/about`.

Mensagens: `AUTO_STATUS`, `CLAIM_DONE`, `AUTO_VERIFY`, `AUTO_FOCUS`, `AUTO_UNFOCUS`, `STOP_ACTIVITIES`, `START_CLAIM` (1.4.3), `START_BROWSE`, `STOP_BROWSE`, `BROWSE_TICK` (1.4.4), alarm `autoStart` + `storage.session.autoPrep`/`autoChain` (1.4.7), `DAILYSET_AUTO_DONE`, `QUIZ_TICK`, `QUIZ_DONE` (Daily Set automático), `REQUEST_FLYOUT` (SW → content no bing.com), `START_ACTIVITIES`, `ACTIVITIES_TICK`, `ACTIVITY_CLICKED`, `ACTIVITIES_DONE`, `ENABLE_AUTOSEARCH`, `DISABLE_AUTOSEARCH`, `OPEN_BING`, `SPEED_TEST`, `START_LOGIN`, `GET_DATA`, `GET_SETTINGS`, `SYNC_NOW`, `OPEN_LOGIN`, `LOGIN_STARTED`, `DASHBOARD_FLIGHT`, `DASHBOARD_SYNC_ERROR`, `STOP_SEARCHES`, `SEARCH_TICK`,
`START_SEARCHES` (placeholder), `TASK_COMPLETED`, `OPEN_DASHBOARD` · popup escuta `DATA_UPDATED` ·
content escuta `REQUEST_SYNC`.

### Fluxo de buscas automáticas (etapa 2)
- Popup "Fazer tudo possível agora" → `START_SEARCHES`. Checa: sessão já rodando? `needsLogin`? `autoSearch` ligado?
  (1.4.0) `autoSearch` desligado → responde `needsOptIn`; popup mostra caixa "Ligar e começar" / "Só abrir o Bing" com o aviso de
  risco, e o chip Pesquisas da barra abre o painel `p-search` com os mesmos botões (`ENABLE_AUTOSEARCH` → `START_SEARCHES`).
- Quantidade = `ceil((max - current) / 3)` do último sync; nunca sincronizado → `searchesPerDay` do nível.
- SW abre aba do Bing (ativa) e salva `searchSession` em `chrome.storage.session`
  `{ tabId, terms, index, total, status: running|done|stopped }`.
- **A aba puxa o trabalho**: a cada carregamento de página do Bing o content manda `SEARCH_TICK`; o SW
  responde `{ action: "search", term, delayMs }` só se for a aba da sessão. Motivo: o SW do MV3 morre
  após ~30 s ocioso, então um loop com `setTimeout` no SW não é confiável para delays de 8–25 s.
- Content "lê" a página (rolagens aleatórias) durante o delay, volta ao topo, digita letra por letra
  (60–200 ms, pausas ocasionais de 350–800 ms) e chama `form.requestSubmit()`. Se em 10 s não navegou,
  usa a URL `/search?q=...&form=QBLH`.
- Fim: notificação, fecha a aba em 4 s e sincroniza o dashboard em 6 s para conferir os pontos.
- **Mais atividades automáticas** (1.4.0, pedido do usuário): `START_SEARCHES` (e `START_ACTIVITIES`, botão "🤖 Fazer todas sozinho"
  no painel ⭐) também abre o **/earn em segundo plano** com `storage.session.autoActivities {tabId, titles, done, status}`. A aba puxa a
  lista (`ACTIVITIES_TICK`), espera 2,5–5 s, rola até cada cartão, espera 1,5–3,5 s, `preventDefault` + `card.click()`, avisa
  `ACTIVITY_CLICKED` (SW abre o destino **só se for https *.bing.com** numa aba de fundo e fecha em 10–20 s), espera 6–12 s entre
  atividades, sincroniza e manda `ACTIVITIES_DONE` (notificação + fecha a aba). Teste com mocks: node (SW e content).
  ~~Daily Set não entra~~ → **entra desde 2026-12-04** (ver abaixo).
- **Daily Set automático** (pedido do usuário 2026-12-04): o mesmo job (`autoActivities {daily, more, titles}`) abre primeiro o
  **/dashboard** em segundo plano; o content (`autoDailySet`) acha cada cartão pendente (`findCardLink`, o acordeão só é clicado se
  não achar), `preventDefault` + `click()`, manda `ACTIVITY_CLICKED {kind:"dailyset"}`, espera 8–15 s; no fim `DAILYSET_AUTO_DONE`
  e vai para o /earn (Mais atividades) ou sincroniza. O SW abre o destino numa aba de fundo e guarda em
  `storage.session.autoQuizTabs {tabId: at}`. No Bing, `autoQuizTick` (content) pergunta `QUIZ_TICK`; se for quiz, responde
  (opção aleatória, 4–9 s "pensando"), clica Avançar e "Exibir resultado"; ao ver `.btq_sumP` (ou se não for quiz) manda `QUIZ_DONE`
  → SW fecha a aba e sincroniza. Abas esquecidas fecham após 4 min (`cleanupQuizTabs`). Chip 📅 mostra "Fazendo sozinho…" e o painel
  do Daily Set tem "🤖 Fazer o Daily Set sozinho" (`acts-run`).
  ✅ Testado: o responder percorreu o quiz real "Matrix" inteiro (3 perguntas → "Você acertou 1 de 3") com cliques de script; SW com mocks.
  ✅ 2026-12-05: `.click()` de script no cartão do Daily Set (com `preventDefault`) dispara `POST /dashboard` e marca
  `isCompleted: true` na hora (+10 cada). **Até o quiz conta só com o clique no cartão**, sem responder (testado "Ícone de Moscovo?").
  ❌ 2026-12-05: na 1.4.2 o job real **não clicou**: a aba de fundo ficou parada no /dashboard (2 abas "Painel de Controle" sobrando no
  Chrome do usuário) e o chip ficou "Rodando". O mesmo código rodado numa aba visível clicou e creditou. Causa exata não achada
  (rAF parado não é: testado). Ver erro 32.
- **1.4.3 – modo automático mais robusto + reivindicar + progresso** (pedido do usuário 2026-12-05):
  - Job `autoActivities` ganhou `claim` (pts a reivindicar), `total`, `phase` (claim|daily|more|done), `current` (texto do passo),
    `updatedAt` (muda a cada passo) e `dailyAll`. Job sem notícia há 150 s = travado → `startActivities` fecha a aba e recomeça;
    a barra só mostra "rodando" se `updatedAt` < 3 min. `STOP_ACTIVITIES` (botão ⏹ Parar no painel 🤖).
  - Content manda `AUTO_STATUS {phase,text}` antes de cada passo. Depois dos cliques: `syncDashboard` + `AUTO_VERIFY` (SW compara com
    `rewardsData`); se algum cartão não contou **e a aba está escondida**, `AUTO_FOCUS` mostra a aba do Rewards por alguns segundos,
    clica de novo (`ACTIVITY_CLICKED {retry:true}` não conta de novo nem reabre o destino) e `AUTO_UNFOCUS` volta para a aba do usuário.
  - **Reivindicar** (`autoClaim`): ✅ 2026-12-05 na conta do usuário: `button[aria-expanded]` com texto "Pronto para reivindicar N" abre
    `[role=dialog]` "Reivindicar pontos"; o botão "N Pendente Reivindicar pontos" faz `POST /dashboard` (server action, corpo `[]`) e o card
    vai a 0 (3 pts reivindicados). Com 0 pontos o botão fica `disabled` ("Não há pontos a serem reivindicados"). Fechar =
    `button[aria-label="Fechar"]`. Roda primeiro no job (todo "Fazer tudo"/modo automático) e pelo card 🎁 → painel `p-claim` →
    "🤖 Reivindicar sozinho" (`START_CLAIM`, não exige o modo automático ligado). `CLAIM_DONE` grava `claimed`; o card vira "Reivindicado ✔".
  - Barra: enquanto trabalha, o lugar do progresso do dia vira a **barra de carregamento** `autoBar` ("🤖 Fazendo sozinho", % e texto do
    passo; pesquisas + reivindicar + Daily Set + Mais atividades); no fim "✔ Tudo feito!" verde por 15 min. O card da fase atual **pisca**
    (`.chip.running` = animação `rmbrBlink`) e a barra rola até ele; terminado, o card fica `done` com ✔. Card 🤖 mostra "Fazendo x/y".
- **1.4.7 – começa sozinho ao abrir o navegador + sincroniza antes + "não feche"** (pedido do usuário 2026-12-09):
  - `onStartup` → se `settings.autoSearch` e `settings.autoStart !== false` (novo, padrão true; caixa nas Configurações) cria o alarm
    `autoStart` (1–2 min) → `autoStartTasks()`: Chrome = `startSearchSession` (pesquisas + reivindicar + Daily Set + Mais atividades);
    Edge = pesquisas e, quando acabam (`storage.session.autoChain = "browse"` lido em `finishSearchSession`), `maybeStartBrowse()`
    (30 min, se a série do Edge não está feita segundo o Rewards completo e se `storage.local.browseDoneDay` ≠ dia do Rewards).
    Notificações: "🤖 Fazendo as tarefas de hoje… não feche o navegador" / "Tudo em dia ✅" / erro.
  - **Sincronizar antes de trabalhar** (`syncBeforeWork`): `START_SEARCHES`, `START_ACTIVITIES`, `START_CLAIM`, `START_BROWSE` e o início
    automático chamam `syncNow` e **esperam** o `lastSync` mudar (até 50 s, lendo o storage a cada 2 s, o que mantém o SW acordado). Sync de
    menos de 2 min vale. Falhou → não começa (`SYNC_FAIL_MSG`). Enquanto isso `storage.session.autoPrep` → barra "Sincronizando para ver o
    que já foi feito…" e card 🤖 "Sincronizando…". Testado com mocks: 6/15 → só 3 pesquisas + 1 atividade pendente; sync falho → nada.
  - **"Não feche o navegador"**: barra de carregamento/temporizador diz "🤖/🌐 Não feche o navegador" em vermelho; painéis explicam que se fechar
    eu paro e continuo na próxima abertura. Abas que trabalham (busca, Rewards do job, navegação) têm `beforeunload` (`workingHere && !ourNav`;
    `navTo()` marca as navegações da própria automação). ⚠️ Extensão **não consegue** mostrar mensagem própria nem impedir o fechamento:
    o navegador só mostra a pergunta genérica "Sair do site?" e **só se a aba recebeu clique/tecla do usuário**. A garantia real é retomar ao abrir de novo.
  - **Avisos nos cards** (`chip({hint})`, texto amarelo no lugar da barrinha): Chrome → Navegar no Edge "⚠ rodar extensão do Edge";
    Edge → Daily Set, Mais atividades e Reivindicar "⚠ rodar extensão do Chrome"; nos dois: App Bing "📱 fazer no celular", Xbox "🎮 jogar e marcar aqui".
  - 1.4.8: o resultado do início automático fica em `storage.local.lastAutoRun {at, result: syncing|started|uptodate|error, text}` e a barra
    mostra por 15 min "✔ Tudo em dia" / "⚠ Não comecei" com o motivo (card 🤖 idem). Também dispara quando aparece a **1ª janela normal**
    (`windows.onCreated` + `getAll` = 1), porque o navegador pode seguir aberto em segundo plano e aí o `onStartup` não acontece.
    Não repete se rodou há menos de 20 min.
  - 1.4.9 ("não mostram que estão sincronizando; preciso que avisem o que estão fazendo"): `scheduleAutoStart()` grava
    `lastAutoRun {result:"waiting", startsAt}` ao agendar → barra "🤖 Começo sozinho em 1:21" (contagem a cada 1 s, `[data-wait]`), depois
    "syncing" (Sincronizando…), "next" (entre as pesquisas e a navegação do Edge) e "started". Fica no **storage.local** (o `autoPrep` do
    session não apareceu no Chrome do usuário — causa não confirmada). Card 🤖: "Começo já" / "Sincronizando…" / "Preparando…".
- Usuário fecha a aba ou clica "⏹ Parar" → `status: stopped`. Termos usados ficam em `recentSearchTerms` (7 dias).

### Barra nas páginas (overlay) — pedido do usuário 2026-11-30
- 2º content script com `matches: http(s)://*/*` e **`exclude_matches` de domínios Microsoft**
  (bing, microsoft, live, microsoftonline, xbox, msn): não injetamos DOM onde a Microsoft monitora.
- Shadow DOM `closed` num `div#rmbr-root`; só na janela principal (não em iframes); some em tela cheia.
- Lê `rewardsData`, `settings`, `overlayCollapsed`, `overlayHiddenDate` do storage.local e
  `searchSession` do storage.session (SW libera com `setAccessLevel TRUSTED_AND_UNTRUSTED_CONTEXTS`).
  Re-renderiza em `storage.onChanged` → muda de posição na hora em que salva as opções.
- Posições: `settings.overlayPosition` = bottom | top (horizontal) | left | right (vertical, 178 px).
- Botão **🔄 Sincronizar** (pedido do usuário: o ↻ pequeno passava despercebido): pílula ciano→verde no fim da
  barra e também no painel do Daily Set ("Já fiz? Sincronizar"). Estados: idle → "Sincronizando…" (ícone gira)
  → "✔ Atualizado!" (3 s). Termina quando `rewardsData.lastSync` muda (ok) ou `syncError` muda (falha); 60 s de limite.
- **Barra de progresso do dia** (estilo XP, após o placar): % de pontos de hoje = pesquisas (`searchProgress`)
  + Daily Set (`dailySet.pointsEarned`/`pointsMax`) + Xbox Daily Play (estimado 10 pts, marcado à mão) sobre o
  máximo desses três. Ex.: 25/55 pts = 45%. Em 100% vira dourado "100% 🏆". Tooltip mostra o detalhe por fonte.
- **⚙️ Configurações**: botão nos controles → `OPEN_OPTIONS` → SW chama `chrome.runtime.openOptionsPage()`
  (content script não pode chamar essa API).
- **Bolinha arrastável** (minimizada): pointer events; < 10 px = clique, mais que isso = arrasto. **Abre no `pointerup`**
  (não no `click`; o `click` do mouse é ignorado, só `detail 0` = teclado abre). Ver erro 24.
  Posição salva em `storage.local.overlayBubblePos {x,y}` (vale para todas as abas, limitada à tela no resize).
  **Duplo clique** volta ao canto padrão (na prática só se a barra não abrir no 1º clique).
  `setPointerCapture` em `try` (eventos sintéticos de teste não têm pointer ativo).
- **Botões do criador na barra** (antes do ⚙️): ▶ YouTube (vermelho), Instagram (degradê), ❤️ Doar (dourado).
  Content script não importa constants.js → o SW grava `storage.local.creatorLinks {youtube,instagram,donate}` (booleans)
  ao iniciar; clique → `OPEN_CREATOR {target}` → SW abre a URL de CREATOR_LINKS (ou a página de doação).
- Aviso de atualização na barra = chip rosa "🚀 Nova versão – Atualizar p/ X" (desde a 1.1.0, só quando há versão nova).
- Botões: **–** minimizar (vira bolinha com joystick + contador de pendências). (✕ removido na 1.1.2.) Os controles são `position: sticky` para nunca saírem da tela.
- Chip Daily Set abre **painel** com os 3 cartões (✔/Fazer ▶). "Fazer" → `OPEN_DAILYSET {index,title}` →
  SW grava `dailySetFocus` em storage.session (não usa #hash para não deixar rastro na página) e foca/abre
  a aba do Rewards → content abre o acordeão e destaca o cartão por 15 s.
- Popup: clicar na linha "Daily Set" faz o mesmo com o próximo cartão pendente.
- Teste visual de Shadow DOM fechado: no HTML de teste, sobrescrever `attachShadow` para `mode:"open"` e clicar via `shadowRoot`.
- **⭐ Mais atividades** (1.2.0): chip só aparece se `rewardsData.moreActivities.total > 0`; entra no placar (vira x/4)
  e na barra de progresso. Painel igual ao do Daily Set; "Fazer" → `OPEN_DAILYSET {section:"more"}` → SW abre **/earn**
  e o content destaca o cartão em `#moreactivities`. Clique num cartão dessa seção também agenda sync em 20/90/180/360 s.
- **🌐 Navegar no Edge** (1.2.1): lê `streaks.edge` (model `streak` com `partner:"edge"`, `activitiesCompleted/activitiesTotal`
  = minutos, `activitiesLabel:"Minutes_ProgressLabel"`). Só aparece se `enabled` e `total > 0`; entra no placar. Sem clique
  (a extensão roda no Chrome; os minutos são medidos pelo próprio Edge). ✅ 2026-12-02: 40 min de YouTube parado = +5 min;
  **simular uso foi descartado** (não gera input confiável e é risco de ban).
- **📱 App Bing** e **🧩 Série diária/Selos** (1.3.0): uso do app no celular (`streaks.bingapp`, label `CheckIn_ProgressLabel`, mas na prática conta abrir notícias no app; entra no placar)
  e chip informativo com `dailyStreak.days` + `stampBonus` (selos x/12 → +1000). Barra de progresso soma os pontos do dia
  de Edge e app (`todayPoints`). Popup ganhou a seção **"Séries e bônus do mês"** (série diária, selos, séries de 7 dias
  com bônus final, Bing Star, bônus de nível, buscador padrão x/14).
- **Painéis de ajuda** (1.3.1, pedido do usuário): chips Edge, App Bing, Série diária e Xbox abrem painel (`panelOpen = "p-edge"` etc.,
  `helpPanel()`) explicando o que fazer. Edge tem botão **"Abrir o Edge"** = link `microsoft-edge:https://www.bing.com/`
  (protocolo do Windows; o Chrome pergunta antes de abrir). ⚠️ não testado no Chrome real. Xbox: marcar/desmarcar fica no painel.
  Popup: linhas Edge/App abrem a ajuda (`.task-help`); Edge também abre o Edge. Barra de progresso = "Pontos de hoje"
  (`data.today`; Xbox só entra se marcado). Popup: HOJE = `today.earned`, "Máx. hoje" = `today.max`.
- Chips: placar HOJE (pesquisas, Daily Set, Xbox), Pesquisas (clique = começar), Daily Set (clique = dashboard),
  Série Bing, Xbox Daily Play (clique = marcar/desmarcar manual via `TOGGLE_TASK`), Reivindicar, Saldo, Nível.
- ✅ 2026-11-30: confirmado funcionando no Chrome do usuário (example.com, posição esquerda, dados reais).
- Diagnóstico rápido: `document.getElementById("rmbr-root")?.dataset.rmbr` na página (Claude in Chrome).
- **Onde a barra NÃO aparece (limite do navegador ou escolha nossa)**: páginas `chrome://`/`edge://`,
  Nova Guia (no Edge é `ntp.msn.com` → excluído), Chrome Web Store, PDFs, sites Microsoft excluídos,
  e abas abertas antes de recarregar a extensão (precisam de F5). Explicar isso ao usuário quando
  disser "a barra não aparece".
- **Cards roláveis** (1.4.0, pedido do usuário): chips das missões ficam em `#chipsbox > .chips` (horizontal) com setas
  `‹ ›` (`chips-prev/next`, só aparecem se transbordar) e rodinha do mouse vira rolagem lateral. A rolagem é mantida entre
  re-renders. Na vertical, `display: contents` (rola a barra inteira). Tela ≤ 1280 px: some o nome "REWARDS MAX", o "agora"
  e o texto do Sincronizar; ≤ 900 px: some também o progresso do dia e os botões do criador. (Antes, em 760 px sobravam 64 px para os cards.)
- **🤖 Modo automático** (1.4.0, pedido do usuário): 1º card da lista (`p-auto`), mostra Desligado / Ligado ✔ / Rodando.
  Painel: desligado → "Ligar e começar agora" (`search-on`) ou "Só ligar" (`auto-on`), com aviso de risco; ligado → "Começar as
  pesquisas agora" (`search-start`) ou "Desligar" (`DISABLE_AUTOSEARCH`); rodando → busca x/y, último termo e "⏹ Parar".
  Se o SW responder "já completas", o painel fica aberto mostrando a mensagem.
- **📶 Velocidade da internet** (1.4.0): botão nos controles → painel `p-speed` (download/upload/ping + "Testar agora" → `SPEED_TEST`).
  Popup tem a linha "📶 ⬇ x Mbps · ⬆ y Mbps · z ms" com "Testar velocidade". Ver seção 10.
- **🎮 Modo navegação 30 min** (1.4.4, pedido do usuário 2026-12-08: "usar o navegador ~30 min com temporizador, sites de games
  tipo Adrenaline; deve funcionar no Edge"): **fica no card 🌐 Navegar no Edge (`p-edge`)** (1.4.6, pedido do usuário: "apaga o card 🎮 e põe
  essa função no Navegar no Edge"). No Edge o card aparece sempre (sem a série mostra "30 min ▶"); no Chrome o painel tem "Abrir o Edge".
  Painel → "▶ Navegar 30 min sozinho"
  (`START_BROWSE`). SW abre um site de `BROWSE_SITES` (constants.js: Adrenaline, IGN BR, Jovem Nerd, GameVicio, Voxel, ge eSports,
  Eurogamer; todos 200 em 2026-12-08) numa aba **ativa**, grava `storage.session.browseSession {tabId, startedAt, endsAt, minutes,
  status, site, pages}` e cria o alarm `browseEnd` (o SW pode dormir). Quem lê é o **overlay.js** (já roda nesses sites): ao carregar,
  `BROWSE_TICK` → `{action:"read", pageMs 2,5–5 min, nextUrl}`; rola devagar (pausas de 8–20 s, às vezes sobe), pausa se a aba ficar
  escondida e depois abre uma notícia do mesmo site (`pickArticle`: mesmo host, slug com "-", sem autor/tag/login) ou outro site.
  Temporizador: barra laranja `browseBar` no lugar do progresso do dia + card com mm:ss (atualiza só os textos `[data-left]` a cada 1 s)
  + o próprio card 🌐 pisca com mm:ss + painel com relógio grande e "⏹ Parar" (`STOP_BROWSE`). Fechar a aba = parar. Fim: notificação "Navegação concluída! 🎮" + sync.
  No Chrome o painel avisa que só o Edge conta; o painel 🌐 do Chrome aponta para o card do Edge.
  Testado: SW com mocks (início, repetido, outra aba, alarm, fechar aba, Parar), visual no Edge headless, `pickArticle` no Adrenaline real (89 links).
  ✅ 2026-12-08 01:35–01:42: **rolagem por script conta no Edge**: Adrenaline com `scrollBy` a cada 2,5–4 s, aba visível e janela em foco,
  ~7 min → Rewards foi de **0/30 para 5/30** (conferido pelo Chrome às 01:45; parece contar em blocos de 5 min e com atraso).
  ⚠️ Não dá para garantir que o usuário não mexeu no Edge ao mesmo tempo; o vídeo parado da 1.2.1 só deu +5 em 40 min.
  ⚠️ O ciclo completo de 30 min com a 1.4.4 instalada ainda não foi conferido no Rewards.
- Cores: fundo roxo-escuro, borda arco-íris (#ff3cac #ffd60a #39ff14 #00e5ff #7b5cff), placar estilo fliperama.

### Atualizações pela nuvem (pedido do usuário 2026-12-01)
- Repositório: **github.com/greskgja2-pixel/gresk-rewards-max** (branch `main`). Config em `constants.js → UPDATE`.
- `update.json` na raiz: `{ version, releasedAt, notes[], download }`. **Para lançar versão: subir `version`
  no manifest.json E no update.json (iguais) e dar push.** Extensões sem compactação não se atualizam sozinhas.
- `src/utils/updater.js` (só SW): GET em `raw.githubusercontent.com/.../update.json?t=` (sem credenciais, nenhum
  dado do usuário) ao instalar/recarregar, ao abrir o navegador (`onStartup`), alarm `checkUpdate` a cada **1 h** e
  **ao abrir o popup** se a última consulta tiver mais de 10 min (ver erro 25). Versão maior → `updateInfo.available`,
  selo **NEW** rosa no ícone, notificação 1x por versão (clique abre a página), aviso 🚀 no popup e chip na barra.
- Popup: faixa rosa "🚀 Nova versão X disponível" no topo (só quando há versão nova) + **rodapé com o status**:
  "v1.1.2 ✔ atualizada" (verde; só depois de 1 consulta ok ao GitHub), "v1.1.2 → 1.2.0 🚀" (rosa) ou "⚠️ sem
  conexão". Clique no rodapé = `CHECK_UPDATE` na hora. (Usuário achou que o aviso não existia porque já estava na última.)
- `src/update/update.html`: novidades + passos + "Baixar" + "Já atualizei – recarregar extensão" (`chrome.runtime.reload()`
  relê os arquivos do disco) + "Verificar de novo" (`CHECK_UPDATE`).
- `ATUALIZAR.bat` → `atualizar.ps1` (UTF-8 com BOM, PowerShell 5.1): baixa o zip da main, valida manifest e
  copia por cima da própria pasta. **Recusa rodar se a pasta tiver `.git`** (pasta de desenvolvimento) ou se o
  manifest não for do Gresk Rewards MAX.
- raw.githubusercontent tem **cache de ~1–5 min** mesmo com `?t=` (visto no lançamento da 1.1.2): logo após o push
  ainda vem a versão anterior. Para conferir na hora, usar `gh api repos/.../contents/update.json`.
- raw.githubusercontent tem CORS `*` → não precisa de host_permission. ✅ conferido (`Access-Control-Allow-Origin: *`).
- ✅ 2026-12-01: publicado (repo **público**, v1.1.0). Testado de verdade: update.json responde 200; zip da main
  baixa e extrai como `gresk-rewards-max-main/`; `atualizar.ps1` levou uma cópia instalada de 1.0.0 → 1.1.0;
  na pasta de desenvolvimento recusou (tem `.git`).
- Git local: identidade só deste repo = "Gresk" + e-mail noreply do GitHub (`241543009+greskgja2-pixel@users.noreply.github.com`),
  para não expor o e-mail real. Commits terminam com `Co-Authored-By: Claude ...`.
- **Rotina para lançar versão** (quando o usuário pedir): subir `version` em manifest.json, package.json e
  update.json (iguais) → escrever `notes` em pt-BR → commit → `git push`. Nunca publicar sem o usuário pedir.

### Ícone
- Controle (gamepad) em degradê rosa→roxo→ciano com botões coloridos. SVG está em `overlay.js` (`joystickSvg`).
- PNGs 16/32/48/128 gerados com **Edge headless**: `msedge --headless=new --default-background-color=00000000
  --window-size=N,N --screenshot=...` de um HTML com o SVG (`viewBox="1 12 62 46"`).

### Como depurar
- **Teste visual sem instalar**: HTML no scratchpad com `window.chrome` mockado + `<script src="file:///.../overlay.js">`,
  capturado com `msedge --headless=new --allow-file-access-from-files --screenshot`. (O navegador interno
  do app NÃO executa páginas `file://` fora do projeto — só mostra snapshot estático.)
- **Claude in Chrome** (navegador real do usuário, logado): abrir rewards.bing.com numa aba nova e rodar
  JS para inspecionar o flight data. Não dá para clicar no popup/recarregar a extensão por ele — isso
  o usuário faz. O filtro da ferramenta bloqueia saídas com URLs com query string: remover URLs do retorno.
- Console do SW: `chrome://extensions` → Rewards Max BR → "service worker".
- Ver formato real recebido: `chrome.storage.local.get("debugDashboard").then(console.log)` no console do SW.
- Testar parser/storage sem navegador: script node com `globalThis.chrome` mockado (ver sessão 2026-11-30).

## 4. Regras do Microsoft Rewards — Brasil (2026) ✅ confirmado no dashboard em 2026-11-30

| Nível (número no JSON) | Requisito | Pts pesquisa/dia | Bônus mensal de nível | Bônus DSE | Bing Star |
|---|---|---|---|---|---|
| Membro (1) | — | 15 | 60 | 30 | 300 |
| Prata (2) | 500 pts no mês | 30 | 180 | 90 | 900 |
| Ouro (3) | 750 pts no mês + 2 atividades | 60 | 420 | 210 | 2100 |

- `pointsPerSearch: 3` ✅. Contador de pesquisas é `pointsCounters.pc` (PC); não havia `mobile` na conta testada.
- **Xbox / Game Pass "Daily Play"** (fontes de jan/2025: Xbox Wire, Engadget): jogar **qualquer jogo do catálogo
  Game Pass por 15 min** conta **no console E no PC** (app Xbox no Windows). ~10 pts/dia (guia de 2026 fala em 10–20
  conforme o plano). Só para **18+**. Há também o **PC Weekly Bonus: 150 pts** jogando 15 min em 5+ dias da semana
  no PC. Relatos de que às vezes não credita. ⚠️ Valores de 2026 não confirmados no dashboard BR.
- Atividades de level-up (precisa de 2 para Ouro): Daily Set 7 dias seguidos · pesquisar no Bing 7 dias
  seguidos · check-in no app Bing 7 dias · Bing como buscador padrão 14 dias (DSE) · ter Game Pass Ultimate.
- Séries diárias (streaks) por parceiro: `bing` (1 pesquisa/dia; pontos [3,3,3,3,3,3,100]),
  `dailyset` (3 atividades; [30×6, 100]), `edge` (30 min/dia), `bingapp` (check-in).
- Reset diário: `expiresAt` = **04:00 UTC** (01:00 de Brasília). ✅ Corrigido: guardamos `rewardsDayEndsAt`
  (do `expiresAt` do model `dailyset`) e só zeramos o dia depois desse horário. A chave de data dos itens do
  Daily Set é a data UTC de (expiresAt − 24 h) — às 00:02 do dia 01/12 os itens ainda são de "11/30/2026".
- **Pontos para reivindicar** (`pointsclaim`): bônus mensais ficam pendentes e **expiram** (ex.: 117 pts até 06/12).
  O usuário precisa clicar em reivindicar no dashboard → popup mostra alerta.

## 5. Onde estão os dados (dashboard novo, Next.js) ✅ 2026-11-30

O dashboard virou app Next.js. Os dados vêm no HTML como flight data do RSC:
`<script>self.__next_f.push([1,"<string JSON>"])</script>` → concatenar as strings → procurar
`"type":"<nome>","model":{...}` e ler o objeto contando chaves (`findModels` em `dashboard-parser.js`).

| Dado | Página | Onde | Status |
|---|---|---|---|
| Saldo + nível | /dashboard | `{"balance":8010,"level":1}` | ✅ |
| Nível, progresso mensal | /dashboard | model `membership` → `level`, `pointsProgress`, `pointsRequirement`, `pointsPerSearch`, `levelRequirements` | ✅ |
| Pesquisas de hoje | **/earn** | model `pointbreakdown` → `pointsCounters.pc.{progress,max}`; ⚠️ `totalPoints` = **total do MÊS** (= `pointsHistory.thisMonth.earn`), não de hoje (erro 26) | ✅ |
| **Pontos de hoje** | (calculado) | o Rewards não manda pronto: soma pesquisas + Daily Set + Mais atividades + `dailyPoints[currentDay]` de Edge e app → `rewardsData.today {earned, max, parts[]}` | ✅ 2026-12-02 |
| Daily Set | /dashboard e /earn | model `dailyset` → `dailySetItems[]{date "MM/DD/YYYY", isCompleted, points, title, destination}` + `streak` | ✅ |
| Séries | ambas | models `streak` (×3: bing, edge, bingapp) → `streak.{partner, completedDays, isCurrentDayCompleted}` | ✅ |
| Pontos a reivindicar | /dashboard | model `pointsclaim` → `pointClaim.{points, entries[].expiryDate}` | ✅ |
| Atividades de nível | /earn | models `levelup` (×5) → `levelUpActivity.{activity, days, daysMax, isCompleted}` | ✅ |
| **Mais atividades** ("Continuar ganhando") | /earn | `"activityCards":[{title, description, points, isCompleted, isPromotional, isLocked, destination, offerId, hash, name, priority}]` (não é model: é prop de componente). Usamos `points > 0` e `isPromotional !== true` (5 itens em 2026-12-01, igual ao `morePromotions` da extensão oficial). DOM: `section#moreactivities` + `button[aria-expanded]` (aberto) + cartões `a[target=_blank]` com texto começando pelo título | ✅ |
| Série diária geral | /dashboard | model `dailystreak` → `streakCounter` (dias), `streakProtection.{isProtectionOn, remainingDays}` | ✅ 2026-12-02 |
| Selos ("Bônus de selo") | /dashboard | model `streakbonus` → `bonus.{activityProgress, activitiesTotal, streakBonus}` (2/12 → +1000). 1 selo = 1 série de 7 dias completa | ✅ 2026-12-02 |
| Texto "Como funciona" das séries | ambas | strings `"<partner>_SidePanel_HowItWorksBody"` (HTML) no flight → `streaks.<partner>.howItWorks` | ✅ 2026-12-02 |
| Bônus do mês ("Suas vantagens") | /dashboard | models `starbonus`, `levelbonus`, `dsebonus` → `bonus.{pointsMax, state, prevPointsEarned, prevPointsMax, pointsPerLevel}`; dse tem `daysProgress/daysMax` (Bing buscador padrão, 2/14). ⚠️ `state` ("complete"/"pending") = pagamento do **mês passado** | ✅ 2026-12-02 |
| Pontos de cada dia das séries | ambas | `streak.dailyPoints[]` (bing [3×6,100], edge [5,10,20,30,40,80,120], bingapp [5,5,10,10,15,15,50], dailyset [30×6,100]); hoje = `dailyPoints[currentDay]`. Série do Daily Set fica em `dailyset.streak` | ✅ 2026-12-02 |
| Outros models vistos | | `coupons` (vazio), `feedback` | não usados |
| Resgates em destaque | /dashboard | só no HTML/props (sem model): gift card Xbox 1.120 pts | não usado |
| Caixa de busca do Bing | bing.com | `#sb_form_q` (**TEXTAREA**, `name="q"`), form `#sb_form` → `/search` | ✅ |
| Envio da busca | bing.com | `form.requestSubmit()` → URL `form=QBLH&pq=...&cvid=...` (igual busca manual) | ✅ |
| ~~`/api/getuserinfo?type=1`~~ | | **morto**: responde redirect (`opaqueredirect`) → `fetch` dá "Failed to fetch" | ❌ |

#### Painel da extensão oficial (`panelflyout`) ✅ 2026-12-01 (investigado com REA + Claude in Chrome)
- Extensão oficial "Microsoft Bing Search with Rewards" (id `fbgcedjacmlbgleddnoacbnijgmiolem`, v2.23) **não monta
  a lista de tarefas**: o clique no ícone injeta um iframe com `https://www.bing.com/rewards/panelflyout?partnerId=BrowserExtensions`.
  Toda a lista vem pronta do servidor do Bing. (Ela também cita `bing.com/msrewards/api/v1/getuserinfo`, que é o
  endpoint morto do erro 12, e endpoints de notificação `bing.com/BrowserExtension/Rewards/GetNotification`.)
- A página `panelflyout` traz **`window.flyoutViewModel`** (JSON no HTML, ~680 KB) → `flyoutResult`:
  - `dailySetPromotions` = `{ "MM/DD/YYYY": [3 itens] }` com **hoje e os próximos 2 dias**.
  - **`morePromotions`** = "Mais atividades" (ex.: Quebra-cabeça 5 pts, Origami 10, Citação do dia 5, Você sabe a
    resposta? 5). ✅ A nossa extensão lê a MESMA lista pelo `/earn` (`activityCards`, ver tabela) — não precisa do panelflyout.
  - Item: `title, description, promotionType ("urlreward"), activityType ("bingredirect"), pointProgress,
    pointProgressMax, complete, offerId, hash, destinationUrl, isHidden, isLocked...`. Itens com `pointProgressMax 0` = sem pontos (propaganda).
  - `userStatus.availablePoints`, `userStatus.counters.{PCSearch[], ActivityAndQuiz[], DailyPoint[]}` (PCSearch 15/15).
  - Também: `streakPromotion`, `levelInfoPromotion`, `userGoal`, `suggestedSearches`.
- ❌ `fetch` do panelflyout a partir do rewards.bing.com → "Failed to fetch" (CORS). Só daria pelo SW. Não foi preciso.
- ⚠️ A ferramenta Claude in Chrome bloqueia saídas com chaves/valores em Base64/JWT: resumir campos, não despejar o objeto.

Nomes na interface pt-BR do dashboard (para orientar o usuário): Daily Set = seção **"Definido diariamente"**
(acordeão fechado por padrão!); "Seu progresso", "Sua atividade", "Resgates em destaque", "Conquistas";
cartões do topo "Pontos disponíveis" e "Pronto para reivindicar" (botão Reivindicar).
#### Daily Set — testes de crédito (2026-11-30, ~23:45–23:57 BRT; reset do dia é 01:00 BRT)
- Item: `{date, description, destination, hash, imageUrl, isCompleted, isLocked, isUnlocked, unlockCriteria, offerId, points, title}`.
- `destination` = `bing.com/search?q=...&form=ML2X9F&OCID=...&PUBL=RewardsDO&CREA=...&rnoreward=1&filters=BTEPOKey:"REWARDSQUIZ_DailySet_UrlOffer" BTDSUOID:"Global_DailySet_20261130_Child1"`.
  `rnoreward=1` = essa busca NÃO conta como pesquisa normal. Quiz tem `form=dsetqu`.
- ❌ Abrir o `destination` direto (navegando a aba) → **não marcou** (isCompleted false, saldo igual).
- `window.open` sem gesto do usuário → bloqueado pelo navegador.
- Clique REAL no cartão do dashboard → dispara `POST /dashboard` (server action Next.js) + abre o Bing em nova aba;
  saldo foi de 8127 → 8132 (+5, origem incerta), mas o cartão **seguia isCompleted:false** após ~10 min. ⚠️ Pendente
  confirmar se credita com atraso ou se precisa de algo mais na página do Bing.
- ✅ 2026-12-03 (**Mais atividades**, não o Daily Set): `.click()` de script no cartão do /earn (com ou sem `preventDefault`)
  dispara `POST /earn` (server action) e o Rewards marca `isCompleted: true` **na hora, sem abrir o Bing**. Testado na conta do
  usuário em "Guardiões do kelp", "Magia do mangal" (10 pts, destino com `rnoreward`) e "Você ouviu esta citação?" (5 pts); saldo subiu.
  Destinos são buscas no bing.com (`form=ML2UYA`/`ML2BFU`). O `self.__next_f` não existe no mundo isolado: ler pelo `fetch("/earn")`.
- ✅ 2026-12-04 **Quiz do Daily Set** (`form=dsetqu`, filtro `BingQA_QuizLanding_Layout`) virou um cartão na busca do Bing:
  `.btq_card.btq_quesP` (pergunta; respostas = `.btq_opt a[href]`, cada uma navega para a página da resposta, `FORM=BTJQOD`,
  `rnoreward=1`) → `.btq_card.btq_ansP` (`.btq_ansItem btq_correct|btq_wrong` + botão `.btq_nxtQues button` "Avançar"; a próxima
  pergunta já vem escondida com `.btq_hideCompulsary`) → na última, `.btq_viewRes a[href]` "Exibir resultado" → `.btq_card.btq_sumP`
  ("Você acertou X de 3"). Rodapé `.btq_foot` = "1/3". Clique de script funciona; o clique no `<acf-button-standard>` em si não faz nada
  (tem que ser no `<a>`/`<button>` de dentro, que fica no DOM normal, sem shadow root).
- Decisão antiga (Daily Set, até 1.4.1): a extensão NÃO tentava creditar sozinha. Botão "Fazer" da barra abre o dashboard, abre o acordeão
  e destaca o cartão; **o usuário clica** (caminho oficial). Após o clique, sincroniza em 20 s e 90 s.
- Acordeão: `button[aria-expanded][aria-label="Definido diariamente"]` (comparação exata).
  ❌ NÃO clicar no botão com texto "Conjunto Diário…" — é o card da série e abre painel lateral.
  Existe também `aria-label="Sobre Definido diariamente"` (info) — evitar.
- Cartões: `a[href][target=_blank]` cujo texto começa com o `title` do item.

Valores `"$undefined"` no JSON = undefined. Datas vêm como `"$D2026-12-01T04:00:00.000Z"`.
Deslogado: sem `"balance":` no flight do /dashboard → `needsLogin`.

## 6. Anti-detecção — o que sabemos

- ⚠️ Os termos da Microsoft proíbem buscas automatizadas; contas detectadas podem ser suspensas
  e perder os pontos. Nenhuma técnica garante segurança — reduzir risco, não eliminá-lo.
- Princípios adotados: poucas buscas por sessão (o limite BR é baixo: 5–20/dia), intervalos longos e
  irregulares, termos variados e reais, espalhar ao longo do dia, sem VPN, uma conta por navegador.
- Não expor recursos da extensão para páginas (`web_accessible_resources` com `<all_urls>` permite
  que sites detectem a extensão) → remover.
- Navegar via `chrome.tabs.update(url)` com URL de busca normal (`/search?q=...&form=QBLH`) ⚠️ —
  avaliar contra digitar no campo de busca via content script.

| Estratégia | Resultado | Data |
|---|---|---|
| Digitar no `#sb_form_q` + `requestSubmit()` | gera URL idêntica à busca manual (`form=QBLH`, `pq`, `cvid`) | 2026-11-30 |
| Pontuação das buscas automáticas | ✅ contou: `pc.progress 15/15` após a sessão automática | 2026-11-30 |

Ideias futuras: termos do Google Trends BR (precisa de host permission extra); clicar num resultado
de vez em quando (spec 2.1) — adiado: abre sites de terceiros; espalhar buscas ao longo do dia.

## 7. O que funcionou ✅

- Parser + storage testados com node e `chrome.storage` mockado (JSON de exemplo, não real): virada
  de dia, streak (mantém se ativo ontem, zera se inativo, +1 só com atividade real) — 2026-11-30.
- `node --check` em todos os arquivos JS — 2026-11-30.

## 8. Erros / armadilhas (NUNCA repetir)

Encontrados no esqueleto inicial (2026-11-30) — todos **corrigidos** na etapa 1:

1. `default_locale` sem pasta `_locales/` → extensão não carrega. Removido. Se um dia usar i18n, criar `_locales/pt_BR/messages.json` antes.
2. Content script com `import` → SyntaxError (content scripts do manifest não são módulos). Agora é IIFE autocontida; lógica compartilhada fica no SW.
3. `search-engine.js` chamava `rand()` inexistente.
4. `toISOString()` para "hoje" → UTC; no Brasil o dia vira às 21h. Usar sempre `localDateString()`.
5. Streak contava +1 só por abrir o navegador. Agora: `withActivityToday()` só com atividade real.
6. Restantes de busca calculados a partir de booleano → agora vem do contador do dashboard.
7. `web_accessible_resources` com `<all_urls>` permitia sites detectarem a extensão → removido.
8. README citava `rewards-api.js`/`public/` inexistentes (o papel ficou com `dashboard-parser.js`).
9. Pontos estimados localmente → fonte da verdade é o dashboard.
10. Barra de nível usava `totalPoints % 500` (sem sentido: saldo ≠ pontos do mês). Agora só mostra se o
    dashboard informar `levelInfo.progress/progressMax`.

11. (UX) Botão "Fazer tudo possível agora" ficou só abrindo o Bing na etapa 1 e o usuário ligou a
    busca automática esperando que funcionasse. Placeholder visível para o usuário → avisar claramente
    na interface ("ainda não implementado") ou não expor o controle.

12. Confiar em endpoint de projetos open-source (`/api/getuserinfo`) sem testar → morto no dashboard novo.
    A extensão mostrava "tarefa pendente" mesmo com as 15/15 pesquisas contadas. **Sempre validar a
    fonte de dados na conta real** (via Claude in Chrome) antes de construir em cima dela.

13. SVG com `<linearGradient id>` repetido: se a 1ª cópia estiver em `display:none`, a 2ª fica sem cor.
    Cada cópia precisa de id próprio.
14. Barra horizontal com rolagem: controles (minimizar!) sumiam para fora em telas estreitas → `sticky`.
15. Dashboard respondeu **HTTP 503** de vez em quando → content tenta de novo 2x (2,5 s, 5 s) e o popup
    mostra o erro junto com "dados de há X min" em vez de parecer que nada funciona.
16. "Progresso para Prata" com 116/750: o progresso mensal mira `membership.targetLevel` (aqui Ouro=3),
    não necessariamente o próximo nível → usar `levelTarget`.

17. Primeira tentativa de achar o acordeão por texto pegou "Conjunto Diário" (card da série) e abriu um painel
    lateral no dashboard do usuário. Sempre preferir `aria-label` exato + `aria-expanded` e testar no DOM real.

18. Daily Set feito no Rewards, mas a barra não mostrava: (a) sync só 20/90 s após o clique — quiz conta só
    ao terminar → agora 20/90/180/360 s + sync ao voltar para a aba do Rewards (`visibilitychange`, 30 s de
    intervalo mínimo); (b) reset à meia-noite local quando o dia do Rewards vira à 01:00 → `rewardsDayEndsAt`.
    **Antes de mexer, conferir no Rewards real se o problema é da Microsoft ou nosso.**

19. Popup listava Visual Search, Image Creator e Punch Cards (herdados do esqueleto) que a extensão não detecta
    → ficavam sempre desmarcados e confundiam o usuário ("são missões diferentes da barra?"). Removidos.
    **Regra: só mostrar como tarefa o que conseguimos ler do Rewards ou o usuário marca manualmente.**
    Barra e popup devem usar as mesmas tarefas e o mesmo placar (pesquisas + Daily Set + Xbox).

20. Bash do Windows quebrou um heredoc grande com emoji/aspas ("unexpected EOF"). Para patches grandes,
    escrever o script Python num arquivo no scratchpad (Write) e rodar com `PYTHONUTF8=1 python arquivo.py`.

21. "A barra parou de aparecer" (v1.1.0): no Chrome do usuário o host existia mas com `display:none` — a barra
    se esconde se ✕ foi clicado (até amanhã), se `showOverlay` está desligado ou se não havia dados. O ✕ **não
    tinha como desfazer**. Corrigido: popup mostra "👁 Você escondeu a barra hoje – toque para mostrar de novo"
    (ou "desligada – toque para ligar"); sem dados a barra aparece mesmo assim (com "?" e Sincronizar);
    o host ganha `data-rmbr = visivel | escondida-hoje | desligada-nas-configuracoes` para diagnóstico
    (dá para ler pela página: `document.getElementById("rmbr-root").dataset.rmbr`).
    **Regra: todo "esconder" precisa de um caminho visível para desfazer.**

22. Mesmo com a 1.1.1, o usuário viu a barra "piscar e sumir": `data-rmbr = escondida-hoje` (o ✕ tinha sido clicado
    de novo) e o host aparecia vazio por um instante antes de ler o storage. Corrigido (1.1.2): **✕ removido da
    barra** (para tirar da frente existe o – minimizar e a bolinha arrastável; para desligar, as Configurações);
    `overlayHiddenDate` antigo é ignorado e o SW apaga no install/update; o host nasce com `display:none` e só
    aparece após o 1º render. Lição: botão destrutivo perto de botões comuns é clicado sem querer.

23. `node --check` deixou passar um `addEventListener(..., () => { ... }` sem o `);` final num patch. Depois de
    patch por script, **ler o trecho alterado** e validar com o parser de módulos de verdade:
    `node --experimental-vm-modules -e "new (require('vm').SourceTextModule)(src)"` (o truque de `new Function` dá
    falso erro com `import` em várias linhas).

24. "Clico na bolinha e a barra não abre" (1.2.1): no Chrome do usuário o clique parado funcionava (testado em
    example.com e YouTube), mas o limite de **5 px** transformava clique com mouse sensível/touchpad em arrasto, e o arrasto
    ligava `suppressBubbleClick`, que engolia também o clique seguinte. Corrigido (1.2.2): limite 10 px, abre no
    `pointerup` sem flag. Testado com PointerEvents no Edge headless (tremido 7 px abre; arrasto 30 px não; clique após arrasto abre).

25. "A extensão não avisa que tem atualização, só mostra NEW quando clico no rodapé" (1.2.1): a consulta ao GitHub era
    só no install/reload e a cada **6 h**, e o popup mostrava "✔ atualizada" com dado de horas atrás. Corrigido (1.2.2):
    alarm de 1 h, consulta no `onStartup` e o popup consulta sozinho ao abrir se `checkedAt` tiver > 10 min.
    **Regra: nunca afirmar "atualizada" com base em consulta velha.**

26. "O Rewards diz que hoje dava até 75 pts e fiz todos, mas a extensão não mostra": `pointbreakdown.totalPoints` (257) era usado
    como "pontos de hoje", mas é o total do mês. E o "máximo de hoje" não existia (o popup mostrava um "Objetivo 50" fixo).
    Corrigido (1.3.1): `today` calculado no parser + "Máx. hoje". ⚠️ Não achei o texto "até 75 pontos" no /dashboard, /earn
    nem no panelflyout — perguntar ao usuário onde aparece para conferir se a soma bate.
27. "O card do app Bing não reconheceu que usei o Bing no celular": o Rewards real dizia `bingapp 0/1, isCurrentDayCompleted:false`.
    ❌ Eu (Claude) chutei que precisava tocar num "check-in" (a partir de fóruns): **o usuário confirmou que NÃO existe botão de
    check-in no app** e que **abrir notícias no app Microsoft Bing marcou como feito** (no app). Às 00:49 o dashboard do PC ainda
    mostrava 0/1 → há **atraso** entre o app e o Rewards do PC. Ajuda corrigida (1.3.2): "use o app (notícias/pesquisa), o PC pode
    demorar, faça antes da 01:00". **Regra: não escrever passo a passo de app/tela que eu não vi; perguntar ao usuário.**
    ✅ 00:53: Rewards ainda "Check-in: 0/1". O próprio flight traz o texto OFICIAL (`bingapp_SidePanel_HowItWorksBody`):
    "Faça logon no Bing em dispositivos móveis, navegue até a seção Recompensas e clique no ícone 'Fazer check-in'… toque no
    dia atual". Ou seja, **o check-in existe segundo a Microsoft** e abrir notícias NÃO creditou essa missão. A extensão só vê o
    que o Rewards do PC mostra. 1.3.3: ajuda usa o texto oficial (`streaks.<partner>.howItWorks`, lido do flight) e pede print
    do app se o usuário não achar. Selos (texto oficial): **1 selo por série de 7 dias seguidos completa; 12 selos = +1.000**.

28. "Reinstalei e não faz login" – popup mostrava só **"Failed to fetch"** (1.3.3): deslogado, `fetch("/dashboard")`
    redireciona para outro domínio e o fetch LANÇA erro (não vem 401 nem HTML), então `needsLogin` nunca ligava e não
    aparecia botão de login. ✅ Reproduzido no navegador interno deslogado. Corrigido (1.3.4): no erro, sonda com
    `redirect:"manual"`; `opaqueredirect` = precisa de login. **Regra: testar o fluxo deslogado de verdade e nunca
    mostrar erro cru do navegador na interface.**

29. "Fazer tudo possível agora não pesquisa mais" (1.3.4): reinstalar a extensão apaga `settings` → `autoSearch` volta a `false`
    (padrão) e o botão só abria o Bing **sem avisar** (o seletor do Bing `#sb_form_q` seguia igual, conferido 2026-12-03).
    Corrigido (1.4.0): pergunta se quer ligar. **Regra: quando uma opção desligada bloqueia um botão, o botão explica e oferece ligar.**

30. "No Edge faz login, mas ao sincronizar diz que não está logado" (1.4.0 antes da correção): o Edge proíbe extensões
    no rewards.bing.com, então o content script nunca respondia e o timeout de 45 s virava `needsLogin`. Corrigido: no Edge
    lê pelo panelflyout do www.bing.com. **Regra: timeout ≠ deslogado; e testar cada navegador de verdade.**

31. "No Edge a barra tem poucas missões" (1.4.0): a cópia do Edge tem storage próprio e o painel do Bing não manda as séries,
    então os cards Série Bing/Edge/App sumiam sem explicação. Agora tenta o Rewards direto e, se não der, mostra o card `p-limited`.
    **Regra: nunca sumir com uma missão sem dizer por quê.**

32. "O Daily Set automático não fez nada" (1.4.2): o job abriu o /dashboard em segundo plano e ficou parado sem clicar (o chip
    ficou "Rodando"; 2 abas do Rewards sobrando). O clique de script credita (testado na aba visível), então o problema é a aba de
    fundo / o fluxo, e não deu para reproduzir no dia (Daily Set já feito). Corrigido (1.4.3) de forma defensiva: passo atual visível
    na barra (`current`), job travado é refeito, conferência pelo Rewards depois dos cliques e plano B mostrando a aba por alguns segundos.
    **Regra: automação em aba de fundo precisa de conferência no Rewards + progresso visível; "mandei clicar" ≠ "contou".**
    ⚠️ Conferir no próximo Daily Set pendente qual texto a barra mostra se travar de novo.

33. "Não achei o card 🎮 Navegar 30 min" (1.4.4): o card só aparecia no Edge e ficava no fim da lista (escondido atrás da seta ›);
    no Chrome não existia. Corrigido (1.4.5): sempre visível, logo depois do 🤖. Na 1.4.6 o usuário pediu para tirar o card 🎮 e pôr a função no 🌐 Navegar no Edge. **Regra: recurso novo tem que ser achável em todo navegador;
    se só funciona num, o card aparece no outro explicando.**

34. "Abri o navegador e não aconteceu nada" (1.4.7): no Chrome do usuário tudo já estava feito (pesquisas 60/60, Daily Set 3/3, Mais 5/5;
    sync de 5 min antes) e o único retorno era uma notificação do Windows, que passou despercebida. Além disso o `onStartup` não dispara se o
    navegador continua em segundo plano. Corrigido (1.4.8): resultado visível na barra + gatilho da 1ª janela. **Regra: automação que decide
    "não fazer nada" precisa dizer isso na barra, não só numa notificação.**

35. "A barra fica por cima dos botões do site e, minimizada, continua bloqueando os cliques" (1.4.9): o `.wrap` é `position: fixed` com
    178 px × altura toda (vertical) e seguia lá com a barra minimizada (só a `.bar` sumia). Corrigido (1.5.0): `.wrap.collapsed` com
    `pointer-events: none` e tamanho 0 (só a bolinha recebe clique) + `pushPage()` põe `<style id="rmbr-push">` no site com margem no `<html>`
    do tamanho da barra (esquerda/direita/cima/baixo), tirada ao minimizar, em tela cheia ou com a opção `overlayPushPage` desligada.
    ⚠️ Menus fixos do próprio site (grudados no canto) ainda podem ficar embaixo da barra. Teste: `elementFromPoint` no Edge headless.
    Armadilha do teste: URL com `#top` faz o navegador rolar para o topo e parecia que a margem não funcionava.
    **Regra: elemento fixo que some precisa liberar os cliques (`pointer-events`), não só esconder o conteúdo.**

Regras derivadas:
- Mudou o manifest? Conferir que todo arquivo/pasta citado existe.
- Content script novo? Sem `import` estático.
- `mapLevel("Level2")` → prata é **chute**: no sistema antigo global Level2 era o topo. Confirmar com o JSON real.

## 9. Skills do projeto

| Skill / ferramenta | Caminho | Para quê |
|---|---|---|
| **ler-dados-rewards** | `skills/ler-dados-rewards/SKILL.md` | snippet + passo a passo para ler/validar os models do Rewards no Chrome do usuário antes de criar uma missão; mapa de onde está cada dado |
| **REA – Reverse Engineer Anything** (MCP, 274 ferramentas) + skill `reverse-engineer-anything` | `.mcp.json` (projeto) + `.claude/skills/` — **ambos no .gitignore** | engenharia reversa de apps/sites/binários (ex.: entender o JS do dashboard do Rewards) |

REA (github.com/morluto/rea, MIT) instalado em 2026-12-01 a pedido do usuário:
- Pacote `rea-agents@7.0.0` em `C:/Users/gresk/tools/rea` (fora do projeto; sem scripts de instalação).
- Exige Node ≥ 24.22.1; o do sistema é 24.20.0 → **Node portátil 24.23.0** em `C:/Users/gresk/tools/node24`
  (zip oficial do nodejs.org, SHA256 conferido). Node do sistema **não** foi alterado.
- Registro só neste projeto via `.mcp.json` (o app pede aprovação ao abrir sessão nova). Teste: `initialize` → rea 7.0.0, `tools/list` → 274.
- Não há CLI `claude` no PATH do Windows (app desktop) → registro por arquivo, não por `claude mcp add`.
- Atualizar: `npm install rea-agents@<versão>` em `C:/Users/gresk/tools/rea` (e conferir o requisito de Node).

## 10. Decisões tomadas

- 2026-11-30: fonte da verdade dos pontos = dashboard oficial; storage local é cache.
- 2026-11-30: datas sempre no fuso local do navegador.
- 2026-11-30: ler dados via JSON da página (mesma origem) em vez de raspar DOM; DOM só como fallback.
- 2026-11-30: content script só busca e repassa o JSON cru; o parse fica num módulo puro testável.
- 2026-11-30: `autoSearch` desligado por padrão (opt-in consciente do risco de ban).
- 2026-12-03: teste de velocidade usa `speed.cloudflare.com/__down?bytes=` e `/__up` (CORS `*`, sem host_permission).
  Exceção consciente à regra 5: nenhum dado do usuário vai junto (só bytes zerados); a Cloudflare vê o IP, como qualquer site.
  Só roda quando o usuário clica. Ping = tempo da requisição − `Server-Timing cfSpeed*` (mediana de 7). ✅ Testado: 71/12,5 Mbps, 28 ms.
- 2026-11-30: permissões mínimas — removidos `scripting`, `activeTab` e hosts `microsoft.com`/`account.microsoft.com`. Readicionar só quando uma etapa precisar.

## 11. Pendências de verificação

- [x] Fonte de dados → flight data do /dashboard e /earn (seção 5).
- [x] Níveis = números 1/2/3. Limites 15/30/60 confirmados.
- [x] Buscas automáticas contam pontos.
- [ ] `pointsCounters.mobile` aparece quando pesquisa no celular? (soma já prevista no parser)
- [x] Deslogado: /dashboard e /earn redirecionam (fetch falha; `redirect:"manual"` → `opaqueredirect`). 2026-12-03.
- [x] 1.3.4: login completo e reconhecimento da conta confirmados pelo usuário no navegador dele (2026-12-03).
- [ ] `totalPoints` do pointbreakdown inclui Daily Set? (visto: `dailyOffer: 119` incluiu os 117 reivindicados)
- [x] Clique real no cartão credita: o usuário fez o quiz "Segredos Parasitários?" pelo fluxo da barra →
  `isCompleted: true`, +10 pts, série 1/3 (2026-12-01 00:02). O teste anterior (cartão 1) provavelmente não
  marcou porque é preciso de fato interagir/concluir a atividade na página do Bing.

## 12. Log de sessões

- 2026-11-30 (1): leitura do esqueleto, criação deste arquivo, levantamento de bugs.
- 2026-11-30 (2): etapa 1 — extensão carregável, sincronização com o dashboard, popup com dados reais,
  streak/datas corrigidos. Não testado no navegador ainda.
- 2026-11-30 (3): tela "Fazer login" aberta automaticamente quando deslogado (pedido do usuário).
- 2026-11-30 (4): etapa 2 — motor de buscas: a extensão digita termos aleatórios no Bing sozinha,
  com progresso e botão Parar no popup. Seletores do Bing verificados.
- 2026-11-30 (5): usuário confirmou buscas automáticas feitas, mas tarefa seguia pendente. Investigado no
  Chrome dele: pesquisas CONTARAM (15/15); `/api/getuserinfo` morreu. Parser reescrito para o flight
  data do Next.js (/dashboard + /earn), validado nos dados reais. Popup ganhou alerta de pontos a reivindicar.
- 2026-11-30 (6): barra gamer nas páginas (4 posições, minimizar, esconder até amanhã), ícone de
  controle, retry no 503, nível-alvo correto. Testado visualmente com Edge headless + dados mockados.
- 2026-11-30 (7): usuário não entendia o Daily Set ("Definido diariamente" fica fechado). Testes de crédito
  (ver seção 5). Barra ganhou painel do Daily Set com botão Fazer que abre e destaca o cartão no Rewards.
- 2026-12-01 (8): usuário fez o quiz e a barra não atualizou. No Rewards estava feito. Corrigidos virada do
  dia (01:00 BRT) e momentos de sincronização. Botão "🔄 Sincronizar" visível na barra e no painel.
- 2026-12-01 (9): popup igualado à barra: Pesquisas, Daily Set, Série Bing, Xbox Daily Play (clicável) + placar.
- 2026-12-01 (10): barra ganhou progresso do dia em %, botão ⚙️ e bolinha minimizada arrastável.
- 2026-12-01 (11): renomeado para Gresk Rewards MAX (logo empilhado), botões YouTube/Instagram/Doar
  (ocultos até ter links) e página de doação.
- 2026-12-01 (12): sistema de atualização pela nuvem (update.json no GitHub, selo NEW, notificação, página
  de atualização, ATUALIZAR.bat). Versão 1.1.0. Testado com node (mocks) + visual da página.
- 2026-12-01 (13): publicado no GitHub. Usuário: "barra parou de aparecer" → estava escondida (display:none);
  ✕ agora pode ser desfeito pelo popup e a barra aparece mesmo sem dados. Publicado como **1.1.1**.
- 2026-12-01 (14): "pisca e some" → escondida-hoje de novo; ✕ removido, sem piscar. Publicado como **1.1.2**.
- 2026-12-01 (15): rodapé do popup mostra status da versão e verifica no clique. Publicado como **1.1.3**.
- 2026-12-01 (16): botões YouTube/Instagram/Doar na barra. Publicado como **1.1.4**.
- 2026-12-01 (17): REA na extensão oficial do Rewards → ela só mostra o iframe `panelflyout` do Bing. Descoberto
  "Mais atividades" (`activityCards` no /earn). Implementado na barra e no popup; parser testado no /earn real
  (5 itens, 10/35 pts) e barra testada no Edge headless. Publicado como **1.2.0**. Edge 30 min: vídeo parado não conta (40 min de YouTube = só +5 min); simular uso foi descartado.
- 2026-12-02 (18): chip 🌐 Navegar no Edge (minutos de hoje) na barra e no popup. Versão 1.2.1 preparada.
- 2026-12-02 (19): bolinha minimizada não abria a barra (clique virava arrasto). Corrigido. Aviso de atualização passou a consultar a cada 1 h e ao abrir o popup. (Não publicado sozinho: entrou na 1.3.0.)
- 2026-12-02 (20): missões que faltavam (app Bing, série diária, selos, séries de 7 dias com pontos, bônus do mês) na
  barra e no popup; skill `ler-dados-rewards`. Publicado como **1.3.0** (inclui as correções da 1.2.2).
- 2026-12-02 (21): painéis de ajuda nos chips (Edge abre o Edge), pontos de hoje corrigidos (totalPoints era do mês),
  app Bing explicado (precisa do check-in). Versão 1.3.1 preparada.
- 2026-12-02 (22): usuário corrigiu: app Bing não tem botão de check-in, abrir notícias conta. Ajuda corrigida; versão 1.3.2 preparada.
- 2026-12-02 (23): app Bing segue 0/1 no Rewards; ajuda passa a usar o texto oficial da Microsoft (check-in existe). Versão 1.3.3 preparada.
- 2026-12-03 (24): "Failed to fetch" ao reinstalar deslogado. Detecção corrigida e botões Entrar/Reconhecer no popup. Publicado como **1.3.4** (inclui a 1.3.3).
- 2026-12-03 (25): "Fazer tudo" pergunta para ligar a busca automática (reinstalar desliga), cards da barra roláveis
  (setas + rodinha, barra compacta em tela estreita), teste de velocidade 📶, card 🤖 Modo automático na barra, modo automático faz as Mais atividades (clique de script
  credita, testado na conta real), sync no Edge pelo painel do Bing. Publicado como **1.4.1** (inclui tudo da 1.4.0, que não chegou a ser publicada).
- 2026-12-04 (26): modo automático faz o Daily Set (clica no /dashboard e responde o quiz no Bing). Quiz testado de ponta a ponta; crédito a conferir no próximo Daily Set pendente. Publicado como **1.4.2**.
- 2026-12-05 (27): Daily Set da 1.4.2 não clicou na aba de fundo (erro 32); confirmado que o clique de script credita até o quiz. Modo automático: reivindica pontos, barra de carregamento, card da fase pisca, conferência + plano B, job travado é refeito. Publicado como **1.4.3**.
- 2026-12-08 (28): modo navegação 30 min em sites de games com temporizador na barra (para a série do Edge). Publicado como **1.4.4**.
- 2026-12-08 (29): card 🎮 não era achado (erro 33): agora é o 2º card nos dois navegadores. Publicado como **1.4.5**.
- 2026-12-08 (30): card 🎮 apagado; a navegação de 30 min agora fica no card 🌐 Navegar no Edge. Publicado como **1.4.6**.
- 2026-12-09 (31): tarefas começam sozinhas ao abrir o navegador (Chrome e Edge), sempre sincronizando antes; avisos de "rodar extensão do Edge/Chrome" nos cards; aviso para não fechar o navegador. Publicado como **1.4.7**.
- 2026-12-09 (32): "não aconteceu nada" ao abrir (erro 34): barra mostra "Tudo em dia"/motivo e o início também dispara na 1ª janela. Publicado como **1.4.8**.
- 2026-12-09 (33): barra avisa cada etapa do início automático (contagem regressiva, sincronizando, preparando). Publicado como **1.4.9**.
- 2026-12-09 (34): barra não cobre mais o site (página abre espaço) e minimizada não bloqueia cliques (erro 35). Publicado como **1.5.0**.
- 2026-12-09 (35): popup simplificado (resumo do dia + interruptor para mostrar/esconder a barra). Publicado como **1.5.1**.
