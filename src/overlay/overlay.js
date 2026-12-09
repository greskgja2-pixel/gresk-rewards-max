/**
 * Barra horizontal "gamer" – Gresk Rewards MAX
 *
 * Aparece fixa (embaixo ou em cima) em qualquer site enquanto o usuário navega, mostrando
 * o que já foi feito e o que falta no dia. Lê direto do chrome.storage e atualiza ao vivo.
 *
 * Regras:
 * - Content script autocontido (sem import).
 * - Shadow DOM fechado: o CSS do site não quebra a barra e a barra não quebra o site.
 * - NÃO roda em domínios da Microsoft (exclude_matches no manifest) para não injetar DOM
 *   nas páginas que a Microsoft monitora.
 */

(() => {
  if (window.top !== window) return;                       // só na página principal, nunca em iframes
  if (document.getElementById("rmbr-root")) return;        // já injetada

  const LEVEL_LABELS = { membro: "Membro", prata: "Prata", ouro: "Ouro" };
  const SEARCH_LIMITS = { membro: 15, prata: 30, ouro: 60 };

  // Função: cada cópia precisa de um id de degradê próprio (defs dentro de display:none não renderizam)
  const joystickSvg = id => `
    <svg viewBox="1 12 62 46" aria-hidden="true">
      <defs>
        <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#ff3cac"/>
          <stop offset=".5" stop-color="#7b5cff"/>
          <stop offset="1" stop-color="#00d2ff"/>
        </linearGradient>
      </defs>
      <path d="M19 18h26c8.5 0 13.6 6.3 15.4 14.4l2 9.6c1.3 6.4-2.8 11-8.3 11-4 0-6.2-2.2-9-6l-2.6-3.6H21.5L18.9 47c-2.8 3.8-5 6-9 6-5.5 0-9.6-4.6-8.3-11l2-9.6C5.4 24.3 10.5 18 19 18z" fill="url(#${id})"/>
      <rect x="12.5" y="31" width="13" height="4.4" rx="1.2" fill="#fff"/>
      <rect x="16.8" y="26.7" width="4.4" height="13" rx="1.2" fill="#fff"/>
      <circle cx="45" cy="28.5" r="3.2" fill="#39ff14"/>
      <circle cx="51.5" cy="34.5" r="3.2" fill="#ffd60a"/>
      <circle cx="38.5" cy="34.5" r="3.2" fill="#00e5ff"/>
      <circle cx="45" cy="40.5" r="3.2" fill="#ff4d6d"/>
    </svg>`;

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .wrap {
      position: fixed; left: 0; right: 0; z-index: 2147483646;
      font-family: "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
      color: #f4f1ff; font-size: 12.5px; line-height: 1.2;
    }
    .wrap.bottom { bottom: 0; }
    .wrap.top { top: 0; }
    .wrap.left, .wrap.right { top: 0; bottom: 0; right: auto; width: 178px; }
    .wrap.right { left: auto; right: 0; }

    .bar {
      display: flex; align-items: center; gap: 8px;
      height: 46px; padding: 0 10px;
      background: linear-gradient(90deg, #130b2e 0%, #1b0f3d 45%, #0b1838 100%);
      box-shadow: 0 -6px 24px rgba(123, 92, 255, .25);
      overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
      position: relative;
    }
    .bar::-webkit-scrollbar { display: none; }
    .wrap.bottom .bar { border-top: 3px solid transparent; border-image: linear-gradient(90deg,#ff3cac,#ffd60a,#39ff14,#00e5ff,#7b5cff) 1; }
    .wrap.top .bar { border-bottom: 3px solid transparent; border-image: linear-gradient(90deg,#ff3cac,#ffd60a,#39ff14,#00e5ff,#7b5cff) 1; box-shadow: 0 6px 24px rgba(123,92,255,.25); }

    .logo { display: flex; align-items: center; gap: 6px; flex-shrink: 0; padding-right: 4px; }
    .logo svg { width: 30px; height: 30px; filter: drop-shadow(0 0 6px rgba(255,60,172,.6)); }
    /* Marca: "REWARDS MAX" e, embaixo do MAX, "GRESK" com metade do tamanho */
    .brand { display: inline-flex; align-items: flex-start; gap: 5px; font-weight: 900; text-transform: uppercase; line-height: 1; }
    .brand .w, .brand .max {
      font-size: 16px; letter-spacing: .5px;
      background: linear-gradient(90deg,#ff3cac,#ffd60a,#39ff14,#00e5ff);
      -webkit-background-clip: text; background-clip: text; color: transparent;
    }
    .brand .max { background: linear-gradient(90deg,#39ff14,#00e5ff); -webkit-background-clip: text; background-clip: text; }
    .brand .maxcol { display: inline-flex; flex-direction: column; align-items: center; }
    .brand .gresk { font-size: 8px; letter-spacing: 1.5px; color: #ffd60a; margin-top: 2px; text-shadow: 0 0 6px rgba(255,214,10,.6); }

    .score {
      flex-shrink: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 3px 10px; border-radius: 8px;
      background: #000; border: 2px solid #39ff14; box-shadow: 0 0 10px rgba(57,255,20,.45) inset;
      font-family: "Consolas", "Courier New", monospace;
    }
    .score small { font-size: 9px; color: #9dffb0; letter-spacing: 1px; }
    .score b { font-size: 15px; color: #39ff14; text-shadow: 0 0 6px #39ff14; }

    .chip {
      flex-shrink: 0; display: flex; align-items: center; gap: 7px;
      height: 34px; padding: 0 10px; border-radius: 10px;
      background: rgba(255,255,255,.06); border: 1.5px solid var(--c, #7b5cff);
      cursor: pointer; transition: transform .12s, background .12s; white-space: nowrap;
      font: inherit; color: inherit;
    }
    .chip:hover { transform: translateY(-1px); background: rgba(255,255,255,.12); }
    .chip .ico { font-size: 16px; }
    .chip .txt { display: flex; flex-direction: column; gap: 2px; align-items: flex-start; }
    .chip .lbl { font-size: 10px; text-transform: uppercase; letter-spacing: .6px; opacity: .8; }
    .chip .val { font-weight: 800; font-size: 13px; }
    .chip .meter { width: 56px; height: 4px; border-radius: 3px; background: rgba(255,255,255,.15); overflow: hidden; }
    .chip .meter i { display: block; height: 100%; background: var(--c); width: 0; }
    .chip .hint { font-size: 8.5px; letter-spacing: 0 !important; font-weight: 800; color: #ffd60a; white-space: nowrap; letter-spacing: .2px; line-height: 1.1; }
    .xp .nofechar { color: #ff4d6d; font-weight: 800; }
    .panel .nofechar { color: #ff8fa3; }
    .chip.done { --c: #39ff14; background: rgba(57,255,20,.12); }
    .chip.done .val::after { content: " ✔"; color: #39ff14; }
    .chip.todo { --c: #ffd60a; }
    .chip.alert { --c: #ff8a00; animation: pulse 1.4s infinite; }
    .chip.running { --c: #00e5ff; animation: rmbrBlink .9s ease-in-out infinite; }
    @keyframes pulse { 50% { box-shadow: 0 0 14px var(--c); } }
    /* Card do que o modo automático está fazendo agora: pisca (pedido do usuário 2026-12-05) */
    @keyframes rmbrBlink { 0%, 100% { opacity: 1; box-shadow: 0 0 14px var(--c); border-color: var(--c); } 50% { opacity: .4; box-shadow: none; } }

    .spacer { flex: 1; min-width: 6px; }

    /* Cards das missões roláveis (setas ‹ › + rodinha do mouse) – pedido do usuário 2026-12-03 */
    .chipsbox { flex: 1 1 auto; min-width: 120px; height: 100%; display: flex; align-items: center; gap: 4px; }
    .chips { flex: 1; min-width: 0; height: 100%; display: flex; align-items: center; gap: 8px;
      overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
    .chips::-webkit-scrollbar { display: none; }
    .nav { display: none; flex-shrink: 0; width: 24px; height: 34px; padding: 0; border-radius: 8px;
      border: 1.5px solid #00e5ff; background: rgba(0,229,255,.15); color: #fff;
      font: 900 20px/1 "Segoe UI", system-ui, sans-serif; cursor: pointer; }
    .chipsbox.over .nav { display: inline-flex; align-items: center; justify-content: center; }
    .nav:hover:not(:disabled) { background: rgba(0,229,255,.35); }
    .nav:disabled { opacity: .25; cursor: default; }
    .wrap.left .chipsbox, .wrap.right .chipsbox, .wrap.left .chips, .wrap.right .chips { display: contents; }
    .wrap.left .nav, .wrap.right .nav { display: none !important; }

    /* Tela estreita: barra compacta para sobrar espaço para os cards */
    @media (max-width: 1280px) {
      .wrap.top .brand, .wrap.bottom .brand, .wrap.top .sync-info, .wrap.bottom .sync-info,
      .wrap.top .ctrls .syncbtn .sl, .wrap.bottom .ctrls .syncbtn .sl { display: none; }
      .wrap.top .ctrls .syncbtn, .wrap.bottom .ctrls .syncbtn { padding: 0 8px; }
    }
    @media (max-width: 900px) {
      .wrap.top .xp, .wrap.bottom .xp, .wrap.top .ctrls .soc, .wrap.bottom .ctrls .soc, .wrap.top .ctrls .sep, .wrap.bottom .ctrls .sep { display: none; }
    }

    .speed { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; margin: 6px 0 10px; }
    .speed div { background: rgba(255,255,255,.06); border-radius: 8px; padding: 6px; text-align: center; }
    .speed small { display: block; font-size: 10px; opacity: .7; }
    .speed b { font-size: 16px; color: #00e5ff; }
    .panel .ghost { background: rgba(255,255,255,.1); color: #fff; box-shadow: none; }

    .coins { --c: #ffd60a; cursor: default; }
    .level { --c: #ff3cac; cursor: default; }

    .btn {
      flex-shrink: 0; width: 30px; height: 30px; border-radius: 8px; border: none;
      background: rgba(255,255,255,.08); color: #fff; font-size: 15px; cursor: pointer;
    }
    .btn:hover { background: rgba(255,255,255,.18); }
    .sync-info { flex-shrink: 0; font-size: 10.5px; opacity: .7; }

    /* Botão Sincronizar bem visível */
    .syncbtn {
      flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      height: 30px; padding: 0 12px; border: none; border-radius: 8px; cursor: pointer;
      background: linear-gradient(135deg, #00e5ff, #39ff14); color: #0b1838;
      font: 800 12px "Segoe UI", system-ui, sans-serif; white-space: nowrap;
      box-shadow: 0 0 10px rgba(0, 229, 255, .45);
    }
    .syncbtn:hover { filter: brightness(1.1); }
    .syncbtn .ic { display: inline-block; font-size: 14px; }
    .syncbtn.spin { background: linear-gradient(135deg, #7b5cff, #00e5ff); color: #fff; cursor: progress; }
    .syncbtn.spin .ic { animation: rmbrSpin 1s linear infinite; }
    .syncbtn.ok { background: #39ff14; }
    @keyframes rmbrSpin { to { transform: rotate(360deg); } }
    .wrap.left .syncbtn, .wrap.right .syncbtn { width: 100%; }
    .panel .syncbtn { width: 100%; margin-top: 4px; }
    .panel .edgebtn { display: flex; justify-content: center; text-decoration: none; margin-bottom: 6px;
      background: linear-gradient(135deg, #0078d4, #00b7c3); color: #fff; }
    .sync-info.err { color: #ff8a8a; opacity: 1; }

    .bubble {
      position: fixed; right: 16px; width: 52px; height: 52px; border-radius: 50%;
      border: 3px solid transparent; cursor: grab; padding: 6px; touch-action: none; user-select: none;
      background: linear-gradient(#130b2e,#130b2e) padding-box, linear-gradient(135deg,#ff3cac,#ffd60a,#39ff14,#00e5ff) border-box;
      box-shadow: 0 4px 18px rgba(123,92,255,.5); z-index: 2147483646; display: none;
    }
    .bubble svg { width: 100%; height: 100%; display: block; pointer-events: none; }
    .bubble.dragging { cursor: grabbing; transform: scale(1.08); box-shadow: 0 8px 26px rgba(255,60,172,.6); }
    .bubble.custom { right: auto !important; bottom: auto !important; }

    /* Barra de progresso do dia (estilo XP de videogame) */
    .xp {
      flex-shrink: 0; width: 190px; display: flex; flex-direction: column; gap: 3px;
      padding: 4px 9px; border-radius: 9px; background: rgba(0,0,0,.35); border: 1.5px solid #7b5cff;
    }
    .xp-top { display: flex; justify-content: space-between; align-items: baseline; font-size: 9.5px; letter-spacing: .8px; text-transform: uppercase; }
    .xp-top b { font: 900 14px "Consolas","Courier New",monospace; color: #00e5ff; text-shadow: 0 0 6px #00e5ff; letter-spacing: 0; }
    .xp-bar {
      position: relative; height: 9px; border-radius: 5px; overflow: hidden;
      background: repeating-linear-gradient(90deg, rgba(255,255,255,.1) 0 9px, rgba(255,255,255,.04) 9px 10px);
    }
    .xp-bar i {
      position: absolute; top: 0; bottom: 0; left: 0; border-radius: 5px; width: 0; overflow: hidden;
      background: linear-gradient(90deg,#ff3cac,#ffd60a,#39ff14,#00e5ff);
      box-shadow: 0 0 8px rgba(0,229,255,.6); transition: width .5s;
    }
    .xp-bar i::after {
      content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 50%;
      background: linear-gradient(90deg, transparent, rgba(255,255,255,.45), transparent);
      animation: xpShine 2.2s infinite;
    }
    @keyframes xpShine { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
    .xp small { font-size: 9.5px; opacity: .75; }
    .xp.full { border-color: #ffd60a; box-shadow: 0 0 12px rgba(255,214,10,.5); }
    .xp.full .xp-top b { color: #ffd60a; text-shadow: 0 0 8px #ffd60a; }
    .wrap.left .xp, .wrap.right .xp { width: 100%; }
    /* Barra de carregamento do modo automático (fica no lugar do progresso do dia enquanto trabalha) */
    .xp.autoxp { width: 230px; border-color: #00e5ff; box-shadow: 0 0 10px rgba(0,229,255,.45); cursor: pointer; }
    .xp.autoxp .xp-bar i { background: repeating-linear-gradient(45deg,#00e5ff 0 8px,#39ff14 8px 16px); background-size: 22px 22px; animation: rmbrStripes .8s linear infinite; }
    @keyframes rmbrStripes { to { background-position: 22px 0; } }
    .xp.autoxp small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .xp.autoxp.fin { border-color: #39ff14; box-shadow: 0 0 12px rgba(57,255,20,.5); }
    .xp.autoxp.fin .xp-top b { color: #39ff14; text-shadow: 0 0 8px #39ff14; }
    .xp.autoxp.fin .xp-bar i { background: #39ff14; animation: none; }
    @media (max-width: 900px) { .wrap.top .xp.autoxp, .wrap.bottom .xp.autoxp { display: flex; width: 170px; } }
    .xp.autoxp.browse { border-color: #ff8a00; box-shadow: 0 0 10px rgba(255,138,0,.5); }
    .xp.autoxp.browse .xp-bar i { background: repeating-linear-gradient(45deg,#ff8a00 0 8px,#ffd60a 8px 16px); background-size: 22px 22px; }
    .xp.autoxp.browse .xp-top b { color: #ffd60a; font-variant-numeric: tabular-nums; }
    .bigtimer { font: 800 30px/1.1 ui-monospace, Consolas, monospace; color: #ffd60a; text-shadow: 0 0 10px #ff8a00; text-align: center; margin: 6px 0; }

    /* Barra vertical (esquerda/direita) */
    .wrap.left .bar, .wrap.right .bar {
      flex-direction: column; align-items: stretch; height: 100%; padding: 10px 8px;
      overflow-y: auto; overflow-x: hidden; gap: 7px;
    }
    .wrap.left .bar { border-right: 3px solid transparent; border-image: linear-gradient(180deg,#ff3cac,#ffd60a,#39ff14,#00e5ff,#7b5cff) 1; box-shadow: 6px 0 24px rgba(123,92,255,.25); }
    .wrap.right .bar { border-left: 3px solid transparent; border-image: linear-gradient(180deg,#ff3cac,#ffd60a,#39ff14,#00e5ff,#7b5cff) 1; box-shadow: -6px 0 24px rgba(123,92,255,.25); }
    .wrap.left .chip, .wrap.right .chip { height: auto; min-height: 40px; padding: 6px 8px; }
    .wrap.left .chip .meter, .wrap.right .chip .meter { width: 100%; }
    .wrap.left .chip .txt, .wrap.right .chip .txt { flex: 1; min-width: 0; }
    .wrap.left .chip .val, .wrap.right .chip .val { white-space: normal; }
    .wrap.left .logo, .wrap.right .logo { justify-content: center; }
    .wrap.left .score, .wrap.right .score { align-self: center; }

    .wrap.top .long, .wrap.bottom .long { display: none; }
    /* Controles sempre visíveis, mesmo quando os chips rolam */
    .wrap.top .ctrls, .wrap.bottom .ctrls {
      position: sticky; right: -10px; margin-right: -10px; padding: 0 10px 0 8px; height: 100%;
      background: linear-gradient(90deg, rgba(11,24,56,0), #0b1838 14px);
    }
    .wrap.left .ctrls, .wrap.right .ctrls {
      position: sticky; bottom: -10px; margin-bottom: -10px; padding: 8px 0 10px;
      background: linear-gradient(180deg, rgba(19,11,46,0), #130b2e 12px);
    }
    .ctrls { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .wrap.left .ctrls, .wrap.right .ctrls { flex-wrap: wrap; justify-content: center; }
    .wrap.left .sync-info, .wrap.right .sync-info { width: 100%; text-align: center; }
    .btn.min { background: linear-gradient(135deg,#ff3cac,#7b5cff); font-weight: 900; }

    /* Botões do criador (YouTube, Instagram, Doar) */
    .soc { display: inline-flex; align-items: center; justify-content: center; padding: 0; }
    .soc svg { width: 17px; height: 17px; display: block; }
    .soc.yt { background: #ff0033; }
    .soc.ig { background: radial-gradient(circle at 30% 110%, #fdf497 0%, #fd5949 45%, #d6249f 60%, #285aeb 90%); }
    .soc.donate { background: linear-gradient(135deg,#ffd60a,#ff8a00); font-size: 15px; }
    .soc:hover { filter: brightness(1.15); transform: translateY(-1px); }
    .sep { width: 1px; height: 22px; background: rgba(255,255,255,.15); flex-shrink: 0; }
    .wrap.left .sep, .wrap.right .sep { display: none; }
    .bubble .dot {
      position: absolute; top: -4px; right: -4px; min-width: 20px; height: 20px; padding: 0 5px;
      border-radius: 10px; background: #ff4d6d; color: #fff; font: 800 11px/20px "Segoe UI", sans-serif; text-align: center;
    }
    .bubble .dot.ok { background: #39ff14; color: #0b1838; }
    .wrap.bottom .bubble, .wrap.left .bubble, .wrap.right .bubble { bottom: 16px; }
    .wrap.top .bubble { top: 16px; }
    .wrap.left .bubble { right: auto; left: 16px; }
    /* Painel do Daily Set */
    .panel {
      position: fixed; width: 320px; max-width: calc(100vw - 20px); display: none;
      border-radius: 12px; padding: 12px; color: #f4f1ff;
      border: 2px solid transparent;
      background: linear-gradient(#130b2e,#130b2e) padding-box, linear-gradient(135deg,#ff3cac,#ffd60a,#39ff14,#00e5ff) border-box;
      box-shadow: 0 8px 28px rgba(0,0,0,.45); z-index: 2147483647;
    }
    .panel.open { display: block; }
    .wrap.bottom .panel { bottom: 58px; left: 10px; }
    .wrap.top .panel { top: 58px; left: 10px; }
    .wrap.left .panel { left: 188px; top: 10px; }
    .wrap.right .panel { right: 188px; top: 10px; }
    .panel h4 { font-size: 14px; font-weight: 900; margin-bottom: 4px; display: flex; justify-content: space-between; align-items: center; }
    .panel p { font-size: 11.5px; opacity: .8; margin-bottom: 10px; line-height: 1.35; }
    .panel .x { background: none; border: none; color: #fff; font-size: 16px; cursor: pointer; opacity: .7; }
    .item { display: flex; align-items: center; gap: 8px; padding: 8px; border-radius: 9px; background: rgba(255,255,255,.06); margin-bottom: 6px; }
    .item .n { width: 22px; height: 22px; border-radius: 50%; background: #ffd60a; color: #130b2e; font-weight: 900; font-size: 12px; display: grid; place-items: center; flex-shrink: 0; }
    .item.ok .n { background: #39ff14; }
    .item .t { flex: 1; font-size: 12.5px; font-weight: 700; line-height: 1.25; }
    .item .t small { display: block; font-weight: 500; opacity: .7; font-size: 10.5px; }
    .item .go {
      flex-shrink: 0; border: none; border-radius: 8px; padding: 6px 10px; cursor: pointer;
      background: linear-gradient(135deg,#ff3cac,#7b5cff); color: #fff; font-weight: 800; font-size: 12px;
    }
    .item.ok .go { background: rgba(57,255,20,.2); color: #39ff14; cursor: default; }

    .collapsed .bar, .collapsed .panel { display: none; }
    .collapsed .bubble { display: block; }
    /* Pedido do usuário 2026-12-09: minimizada, a barra sumia mas continuava "por cima" e o site não recebia clique */
    .wrap.collapsed { pointer-events: none; width: 0; height: 0; }
    .wrap.collapsed .bubble { pointer-events: auto; }
  `;

  // ---------- DOM ----------
  const host = document.createElement("div");
  host.id = "rmbr-root";
  host.style.display = "none";          // só aparece depois de ler o storage (evita piscar vazia)
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>${CSS}</style>
    <div class="wrap bottom" id="wrap">
      <div class="bar" id="bar"></div>
      <div class="panel" id="panel"></div>
      <button class="bubble" id="bubble" title="Clique para abrir a barra · Arraste para mover · Duplo clique volta ao canto">${joystickSvg("rmbrPadBubble")}<span class="dot" id="dot"></span></button>
    </div>`;
  const $ = id => root.getElementById(id);

  let data = null, settings = {}, session = null, collapsed = false, hiddenToday = false, panelOpen = null, update = null;
  let creator = {}; // { youtube, instagram, donate } – booleans publicados pelo SW
  let speed = null;  // último teste de velocidade (storage.local.speedTest)
  let autoMsg = "";
  let actsJob = null; // atividades automáticas em andamento (storage.session.autoActivities)
  let actsDone = null; // último job terminado há menos de 15 min (barra "Tudo feito!" e card Reivindicado ✔)
  const RECENT_MS = 15 * 60 * 1000;
  let browse = null;  // modo navegação (storage.session.browseSession)
  let prep = null;    // sincronizando antes de trabalhar (storage.session.autoPrep)
  let autoRun = null; // resultado do início automático ao abrir o navegador (storage.local.lastAutoRun), 15 min
  // Avisos nos cards do que este navegador não faz sozinho (pedido do usuário 2026-12-09)
  const HINT_OTHER = "⚠ rodar extensão do Chrome";
  const IN_EDGE = !!navigator.userAgentData?.brands?.some(b => /Edge/i.test(b.brand));
  let lastRunningChip = null;  // resposta do SW ao pedir para começar (ex.: "pesquisas de hoje já completas")

  const YT_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M9.5 7.8v8.4l7-4.2z"/></svg>`;
  const IG_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#fff" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.6"/><circle cx="17" cy="7" r="1" fill="#fff" stroke="none"/></svg>`;

  function socialButtons() {
    const b = [];
    if (creator.youtube) b.push(`<button class="btn soc yt" data-act="yt" title="YouTube do Gresk">${YT_SVG}</button>`);
    if (creator.instagram) b.push(`<button class="btn soc ig" data-act="ig" title="Instagram do Gresk">${IG_SVG}</button>`);
    if (creator.donate) b.push(`<button class="btn soc donate" data-act="donate" title="Apoie o Gresk – doação via Pix">❤️</button>`);
    return b.length ? b.join("") + `<span class="sep"></span>` : "";
  }
  // Estado do botão Sincronizar: "idle" | "syncing" | "ok"
  let syncState = "idle", syncBaseline = null, syncTimer = null;

  function syncButton(label = "Sincronizar") {
    if (syncState === "syncing") return `<button class="syncbtn spin" data-act="sync" title="Lendo seus pontos no Rewards…"><span class="ic">🔄</span><span class="sl">Sincronizando…</span></button>`;
    if (syncState === "ok") return `<button class="syncbtn ok" data-act="sync" title="Dados atualizados"><span class="ic">✔</span><span class="sl">Atualizado!</span></button>`;
    return `<button class="syncbtn" data-act="sync" title="Buscar agora seus pontos e tarefas no Rewards"><span class="ic">🔄</span><span class="sl">${esc(label)}</span></button>`;
  }

  function finishSync(ok) {
    clearTimeout(syncTimer);
    syncState = ok ? "ok" : "idle";
    render();
    if (ok) setTimeout(() => { if (syncState === "ok") { syncState = "idle"; render(); } }, 3000);
  }

  async function startSync() {
    if (syncState === "syncing") return;
    syncState = "syncing";
    syncBaseline = { lastSync: data?.lastSync || null, syncError: data?.syncError || null };
    render();
    // Segurança: se em 60 s nada mudou, volta ao normal
    syncTimer = setTimeout(() => finishSync(false), 60000);
    const res = await send({ type: "SYNC_NOW" });
    if (res && res.success === false) finishSync(false);
  }

  const pct = (c, m) => (m > 0 ? Math.min(100, Math.round((c / m) * 100)) : 0);
  const fmt = n => Number(n || 0).toLocaleString("pt-BR");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function ago(iso) {
    if (!iso) return "nunca";
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return "agora";
    if (m < 60) return `há ${m} min`;
    const h = Math.round(m / 60);
    return h < 24 ? `há ${h} h` : `há ${Math.round(h / 24)} d`;
  }
  const send = msg => chrome.runtime.sendMessage(msg).catch(() => {});

  function chip({ id, cls, color, ico, lbl, val, meter, title, hint }) {
    const style = color ? ` style="--c:${color}"` : "";
    const m = hint ? `<span class="hint">${esc(hint)}</span>`
      : meter != null ? `<span class="meter"><i style="width:${meter}%"></i></span>` : "";
    return `<button class="chip ${cls || ""}" data-act="${id}"${style} title="${esc(title || "")}">
      <span class="ico">${ico}</span>
      <span class="txt"><span class="lbl">${esc(lbl)}</span><span class="val">${esc(val)}</span>${m}</span>
    </button>`;
  }

  // ---------- Espaço na página (a barra não cobre o site) ----------
  // Pedido do usuário 2026-12-09: "a barra fica por cima dos botões e links do site". Abrimos espaço com margem no <html>
  // do tamanho da barra. Elementos fixos do próprio site (menus grudados no canto) podem continuar embaixo dela.
  const PUSH_ID = "rmbr-push";
  function pushPage(pos) {
    let st = document.getElementById(PUSH_ID);
    if (!pos) { st?.remove(); return; }
    const side = { left: "margin-left", right: "margin-right", top: "margin-top", bottom: "margin-bottom" }[pos];
    const size = pos === "left" || pos === "right" ? $("wrap").offsetWidth || 178 : $("bar").offsetHeight || 49;
    const css = `html { ${side}: ${size}px !important; }${pos === "left" || pos === "right" ? ` html { width: auto !important; }` : ""}`;
    if (!st) { st = document.createElement("style"); st.id = PUSH_ID; (document.head || document.documentElement).appendChild(st); }
    if (st.textContent === css) return;
    const atTop = scrollY === 0;
    st.textContent = css;
    // O "scroll anchoring" do navegador rola a página junto com a margem nova; no topo, fica no topo
    if (atTop && document.documentElement.getBoundingClientRect() && scrollY !== 0) scrollTo(scrollX, 0);
  }

  // ---------- Render ----------
  function render() {
    const wrap = $("wrap");
    const pos = ["top", "bottom", "left", "right"].includes(settings.overlayPosition) ? settings.overlayPosition : "bottom";
    wrap.className = `wrap ${pos}${collapsed ? " collapsed" : ""}`;

    // Motivo de estar escondida fica no atributo data-rmbr (facilita diagnosticar pelo DevTools)
    if (settings.showOverlay === false || hiddenToday) {
      host.dataset.rmbr = settings.showOverlay === false ? "desligada-nas-configuracoes" : "escondida-hoje";
      host.style.display = "none";
      pushPage(null);
      return;
    }
    host.dataset.rmbr = "visivel";
    host.style.display = "";
    requestAnimationFrame(() => pushPage(collapsed || document.fullscreenElement || settings.overlayPushPage === false ? null : pos));

    const level = data.level || "membro";
    const synced = !!data.lastSync;
    const sp = data.searchProgress || {};
    const sMax = sp.max || SEARCH_LIMITS[level];
    const sDone = synced && sp.current >= sMax;
    const ds = data.dailySet || {};
    const dsDone = ds.total > 0 && ds.completed >= ds.total;
    const bing = data.streaks?.bing;
    const xboxDone = data.tasks?.xboxDaily === true;
    const running = session?.status === "running";
    // Mais atividades ("Continuar ganhando" do /earn): só entra no placar se o Rewards listou alguma
    const ma = data.moreActivities?.total > 0 ? data.moreActivities : null;
    const maDone = !!ma && ma.completed >= ma.total;
    // Série do Edge (minutos de navegação no Edge): só se o Rewards oferecer para esta conta
    const edge = data.streaks?.edge?.enabled && data.streaks.edge.total > 0 ? data.streaks.edge : null;
    const edgeDone = !!edge && (edge.todayDone || edge.done >= edge.total);
    // Check-in no app Bing (celular)
    const app = data.streaks?.bingapp?.enabled && data.streaks.bingapp.total > 0 ? data.streaks.bingapp : null;
    const appDone = !!app && (app.todayDone || app.done >= app.total);

    // Placar: tarefas do dia que contam
    const goals = [sDone, dsDone, ...(ma ? [maDone] : []), ...(edge ? [edgeDone] : []), ...(app ? [appDone] : []), xboxDone];
    const doneCount = goals.filter(Boolean).length;

    const ap = autoProgress();
    let html = `
      <div class="logo">${joystickSvg("rmbrPadBar")}<span class="brand"><span class="w">Rewards</span><span class="maxcol"><span class="max">Max</span><span class="gresk">Gresk</span></span></span></div>
      <div class="score" title="Tarefas do dia concluídas"><small>HOJE</small><b>${doneCount}/${goals.length}</b></div>
      ${ap ? autoBar(ap) : browseOn() ? browseBar() : xpBar(synced, sp, sMax, ds, xboxDone, ma, [edge && { pts: edge.todayPoints, done: edgeDone, lbl: "Edge" }, app && { pts: app.todayPoints, done: appDone, lbl: "App Bing" }])}
      <div class="chipsbox" id="chipsbox"><button class="nav prev" data-act="chips-prev" title="Ver os cards anteriores">‹</button><div class="chips" id="chips">`;

    // Modo automático (pedido do usuário 2026-12-03): liga/desliga e começa as pesquisas pela barra
    const autoOn = settings.autoSearch === true;
    html += ap?.running
      ? chip({ id: "p-auto", cls: "running", color: "#00e5ff", ico: "🤖", lbl: "Modo automático", val: ap.wait ? "Começo já" : ap.prep ? (/^Sincroniz/.test(ap.current) ? "Sincronizando…" : "Preparando…") : `Fazendo ${ap.done}/${ap.total}`, meter: ap.pct, title: "Trabalhando sozinho – clique para ver ou parar" })
      : ap ? chip({ id: "p-auto", cls: "done", ico: "🤖", lbl: "Modo automático", val: ap.fin ? ap.fin.replace(/^\S+ /, "") : "Concluído", meter: 100, title: "Terminou! Clique para ver as opções" })
      : chip({ id: "p-auto", cls: autoOn ? "done" : "", color: autoOn ? "#39ff14" : "#8a84a8", ico: "🤖", lbl: "Modo automático", val: autoOn ? "Ligado" : "Desligado",
          title: autoOn ? "Clique para começar as pesquisas ou desligar" : "Clique para ligar o modo automático" });

    if (update?.available) {
      html += chip({ id: "update", cls: "alert", color: "#ff3cac", ico: "🚀", lbl: "Nova versão", val: `Atualizar p/ ${update.latest}`, title: "Clique para ver como atualizar a extensão" });
    }

    if (data.needsLogin) {
      html += chip({ id: "login", cls: "alert", ico: "🔐", lbl: "Conta", val: "Fazer login", title: "Clique para entrar na sua conta Microsoft" });
    }

    html += running
      ? chip({ id: "noop", cls: "running", ico: "🔎", lbl: "Pesquisando…", val: `${session.index}/${session.total}`, meter: pct(session.index, session.total), title: "Pesquisas automáticas em andamento" })
      : chip({ id: "search", cls: sDone ? "done" : "todo", ico: "🔎", lbl: "Pesquisas", val: synced ? `${sp.current}/${sMax}` : `?/${sMax}`, meter: pct(sp.current, sMax), title: sDone ? "Pesquisas de hoje completas" : "Clique para fazer as pesquisas" });

    const ph = actsJob?.phase;
    html += chip({ id: "dailyset", cls: ph === "daily" ? "running" : dsDone ? "done" : "todo", ico: "📅", lbl: ph === "daily" ? "Fazendo sozinho…" : "Daily Set", val: ds.total ? `${ds.completed}/${ds.total}` : "–", meter: pct(ds.completed, ds.total), title: "Clique para ver as 3 atividades de hoje",
      hint: IN_EDGE && ds.total && !dsDone ? HINT_OTHER : null });

    if (ma) {
      html += chip({ id: "more", cls: ph === "more" ? "running" : maDone ? "done" : "todo", color: "#00e5ff", ico: "⭐", lbl: ph === "more" ? "Fazendo sozinho…" : "Mais atividades",
        val: `${ma.completed}/${ma.total}`, meter: pct(ma.completed, ma.total), title: `Atividades extras do Rewards: ${ma.pointsEarned}/${ma.pointsMax} pts. Clique para ver a lista`,
        hint: IN_EDGE && !maDone ? HINT_OTHER : null });
    }

    if (bing) {
      html += chip({ id: "streak", cls: bing.todayDone ? "done" : "todo", color: "#ff8a00", ico: "🔥", lbl: "Série Bing", val: `${bing.days}/7 dias`, title: "Pesquise no Bing todo dia para manter a série" });
    }

    // Navegar no Edge: o mesmo card faz a navegação automática de 30 min com temporizador (pedido do usuário 2026-12-08).
    // No Edge aparece mesmo sem a série (o painel do Bing não manda os minutos); pisca com o tempo restante enquanto roda.
    if (browseOn()) {
      html += chip({ id: "p-edge", cls: "running", color: "#00b7c3", ico: "🌐", lbl: "Navegando no Edge", val: mmss(browse.endsAt - Date.now()), meter: browsePct(), title: "Lendo sites de games – clique para ver ou parar" });
    } else if (edge || IN_EDGE) {
      html += chip({ id: "p-edge", cls: edgeDone ? "done" : "todo", color: "#00b7c3", ico: "🌐", lbl: "Navegar no Edge",
        val: edgeDone ? "30 min ✔" : edge ? `${edge.done}/${edge.total} min` : "30 min ▶", meter: edge ? pct(edge.done, edge.total) : null,
        title: IN_EDGE ? "Clique para eu navegar sozinho por 30 min (com temporizador)" : "Só o Edge conta esses minutos: rode a extensão no Edge. Clique para abrir o Edge",
        hint: !IN_EDGE && !edgeDone ? "⚠ rodar extensão do Edge" : null });
    }

    if (app) {
      html += chip({ id: "p-app", cls: appDone ? "done" : "todo", color: "#0078d4", ico: "📱", lbl: "App Bing", val: appDone ? "Check-in ✔" : "Check-in", title: "Clique para ver como fazer o check-in no celular",
        hint: appDone ? null : "📱 fazer no celular" });
    }

    const dsk = data.dailyStreak, stamp = data.stampBonus;
    if (dsk || stamp) {
      html += chip({ id: "p-streak", cls: "", color: "#ffd60a", ico: "🧩", lbl: dsk ? `Série diária ${dsk.days} dia${dsk.days === 1 ? "" : "s"}` : "Selos",
        val: stamp ? `Selos ${stamp.done}/${stamp.total}` : "–", meter: stamp ? pct(stamp.done, stamp.total) : null,
        title: "Clique para entender a série e os selos" });
    }

    // Edge: o painel do Bing não traz as séries (Bing, Edge, app) — avisa em vez de sumir com elas (erro 31)
    const inEdge = IN_EDGE;
    if ((data.syncVia === "bing" || (inEdge && data.syncVia !== "rewards")) && !bing && !edge && !app) {
      html += chip({ id: "p-limited", color: "#8a84a8", ico: "🔥", lbl: "Séries Bing · Edge · app", val: "ver no Rewards", title: "No Edge a extensão não consegue ler essas missões. Clique para entender" });
    }

    html += chip({ id: "p-xbox", cls: xboxDone ? "done" : "todo", ico: "🎮", lbl: "Xbox Daily Play", val: xboxDone ? "Feito" : "Jogar 15 min", title: "Clique para ver como fazer e marcar",
      hint: xboxDone ? null : "🎮 jogar e marcar aqui" });

    const claim = data.pointsToClaim;
    const claimedRecently = (actsJob || actsDone)?.claimed || 0;
    if (claim?.points > 0 && !(claimedRecently && !actsJob)) {
      const until = claim.expiresAt ? ` até ${new Date(claim.expiresAt).toLocaleDateString("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit" })}` : "";
      html += ph === "claim"
        ? chip({ id: "p-claim", cls: "running", ico: "🎁", lbl: "Reivindicando…", val: `${fmt(claim.points)} pts`, title: "A extensão está reivindicando seus pontos" })
        : chip({ id: "p-claim", cls: "alert", ico: "🎁", lbl: `Reivindicar${until}`, val: `${fmt(claim.points)} pts`, title: "Pontos esperando para reivindicar – eles expiram! Clique para reivindicar",
          hint: IN_EDGE ? HINT_OTHER : null });
    } else if (claimedRecently) {
      html += chip({ id: "p-claim", cls: "done", ico: "🎁", lbl: "Reivindicado", val: `${fmt(claimedRecently)} pts`, title: "Pontos reivindicados pela extensão" });
    }

    html += `<span class="spacer"></span>`;

    html += chip({ id: "noop", cls: "coins", ico: "🪙", lbl: "Saldo", val: synced ? fmt(data.totalPoints) : "–" });
    const lp = data.levelProgress;
    const target = LEVEL_LABELS[data.levelTarget] || (level === "membro" ? "Prata" : "Ouro");
    html += chip({
      id: "noop", cls: "level", ico: level === "ouro" ? "🥇" : level === "prata" ? "🥈" : "🎖️",
      lbl: LEVEL_LABELS[level], val: level === "ouro" ? "Nível máximo" : lp ? `${fmt(lp.current)}/${fmt(lp.max)} → ${target}` : `rumo à ${target}`,
      meter: level === "ouro" ? 100 : lp ? pct(lp.current, lp.max) : null, title: "Pontos do mês para o próximo nível"
    });

    html += `</div><button class="nav next" data-act="chips-next" title="Ver os próximos cards">›</button></div>`;

    const err = data.syncError && !data.needsLogin;
    html += `<div class="ctrls">
      <span class="sync-info ${err ? "err" : ""}" title="${esc(data.syncError || "")}">${err ? "⚠️ " : ""}<span class="long">Sincronizado </span>${ago(data.lastSync)}</span>
      ${syncButton()}
      ${socialButtons()}
      <button class="btn" data-act="p-speed" title="Testar a velocidade da internet">📶</button>
      <button class="btn" data-act="options" title="Configurações">⚙️</button>
      <button class="btn min" data-act="collapse" title="Minimizar (vira um botão de controle no canto)">–</button>
    </div>`;

    const prevScroll = $("chips")?.scrollLeft || 0;   // re-render não pode voltar a rolagem para o começo
    $("bar").innerHTML = html;
    if ($("chips")) $("chips").scrollLeft = prevScroll;
    // Card que começou a piscar (o modo automático passou para ele): rola até ele uma vez, sem brigar com o usuário
    const runChip = $("chips")?.querySelector('.chip.running:not([data-act="p-auto"])');
    const runId = runChip?.dataset.act || null;
    if (runChip && runId !== lastRunningChip) {
      const c = $("chips"), r = runChip.getBoundingClientRect(), cr = c.getBoundingClientRect();
      if (r.left < cr.left || r.right > cr.right) c.scrollLeft += r.left - cr.left - (cr.width - r.width) / 2;
    }
    lastRunningChip = runId;
    updateNav();
    applyBubblePos();

    renderPanel(ds, ma, { edge, edgeDone, app, appDone, xboxDone, running, sDone, autoOn });

    const pending = goals.length - doneCount + (claim?.points > 0 ? 1 : 0);
    const dot = $("dot");
    dot.textContent = pending > 0 ? String(pending) : "✔";
    dot.className = `dot${pending > 0 ? "" : " ok"}`;
  }

  // Painéis de ajuda: cada chip de missão explica o que fazer (pedido do usuário 2026-12-02)
  function helpPanel(kind, ctx) {
    const head = t => `<h4>${t} <button class="x" data-act="ds-close" title="Fechar">✕</button></h4>`;
    if (kind === "edge") {
      const e = ctx.edge;
      if (browseOn()) {
        return `${head("🌐 Navegando no Edge")}
          <div class="bigtimer" data-left>${mmss(browse.endsAt - Date.now())}</div>
          <div class="item"><span class="n">📰</span><span class="t">Lendo: ${esc(browse.site || "…")}<small>${browse.pages} página${browse.pages === 1 ? "" : "s"} até agora · troco de notícia a cada 2–5 min</small></span></div>
          <p>Deixe a aba que eu abri <b>na frente</b> e a janela do Edge aberta (não minimizada): o Edge só conta o tempo em que está sendo usado.</p>
          <p class="nofechar">⚠️ <b>Não feche o navegador</b> até eu terminar. Se fechar, eu paro e continuo da próxima vez que você abrir.</p>
          <button class="syncbtn ghost" data-act="browse-stop">⏹ Parar</button>`;
      }
      const recent = browse?.status === "done" && Date.now() - (browse.finishedAt || 0) < RECENT_MS;
      return `${head("🌐 Navegar no Edge")}
        ${e ? `<div class="item ${ctx.edgeDone ? "ok" : ""}"><span class="n">${ctx.edgeDone ? "✔" : "⏱"}</span>
          <span class="t">${ctx.edgeDone ? "Feito hoje!" : `${e.done} de ${e.total} minutos hoje`}<small>${e.todayPoints ? `+${e.todayPoints} pts hoje · ` : ""}série ${e.days}/${e.totalDays || 7}${e.finalBonus ? ` (+${e.finalBonus} no 7º dia)` : ""}</small></span></div>` : ""}
        ${recent ? `<div class="item ok"><span class="n">✔</span><span class="t">Naveguei ${browse.minutes} min<small>${browse.pages} páginas lidas · os minutos aparecem no Rewards com atraso</small></span></div>` : ""}
        <p>A série pede <b>30 min por dia</b> navegando no <b>Microsoft Edge</b> (mesma conta Microsoft). Eu posso fazer isso:
        abro sites de <b>games</b> (Adrenaline, IGN, Jovem Nerd, GameVicio, Voxel, ge eSports, Eurogamer) e vou lendo sozinho,
        rolando a página e abrindo outras notícias, com um <b>temporizador</b> mostrando quanto falta.</p>
        ${IN_EDGE ? `<p>⚠️ Não é garantido que a Microsoft conte rolagem automática (quem mede é o próprio Edge). Mexer um pouco na página ajuda.</p>
        <button class="syncbtn" data-act="browse-start">▶ Navegar 30 min sozinho${recent ? " de novo" : ""}</button>`
        : `<p>⚠️ Você está no <b>Chrome</b>: aqui os minutos <b>não contam</b>. Abra o Edge e clique neste mesmo card na barra de lá.
        O navegador pergunta se pode abrir o Microsoft Edge: clique em <b>Abrir</b>.</p>
        <a class="syncbtn edgebtn" href="microsoft-edge:https://www.adrenaline.com.br/" data-act="open-edge">🌐 Abrir o Edge</a>`}
        ${autoMsg ? `<p>ℹ️ ${esc(autoMsg)}</p>` : ""}
        ${syncButton("Já usei? Sincronizar")}`;
    }
    if (kind === "app" && ctx.app) {
      const a = ctx.app;
      return `${head("📱 Check-in no app Bing")}
        <div class="item ${ctx.appDone ? "ok" : ""}"><span class="n">${ctx.appDone ? "✔" : "!"}</span>
          <span class="t">${ctx.appDone ? "Feito hoje!" : "Pendente hoje"}<small>${a.todayPoints ? `+${a.todayPoints} pts hoje · ` : ""}série ${a.days}/${a.totalDays || 7}${a.finalBonus ? ` (+${a.finalBonus} no 7º dia)` : ""}</small></span></div>
        <p><b>Como fazer</b> (no celular, app <b>Microsoft Bing</b> logado na mesma conta):<br>
        1. Na página inicial do app, toque no botãozinho <b>Rewards</b>.<br>
        2. Desça até o subtítulo <b>Sequências</b>.<br>
        3. Toque em <b>Check-in</b>.<br>
        4. Toque na <b>moeda dourada</b> do dia.</p>
        <p>Só abrir notícias ou pesquisar no app <b>não</b> faz o check-in.</p>
        <p>A extensão não vê o celular: ela mostra o que o Rewards informa
        ${ctx.appDone ? "(lá já está como feito ✔)." : `(lá ainda está <b>Check-in ${a.done}/${a.total}</b>). Depois do check-in, clique em Sincronizar.`}
        ⚠️ Faça antes da 01:00 (Brasília), quando o dia do Rewards vira.</p>
        ${syncButton("Já fiz? Sincronizar")}`;
    }
    if (kind === "streak") {
      const d = data.dailyStreak, st = data.stampBonus;
      return `${head("🧩 Série diária e selos")}
        ${d ? `<div class="item"><span class="n">🔥</span><span class="t">Série diária: ${d.days} dia${d.days === 1 ? "" : "s"}<small>${d.protectionOn ? `proteção de série ligada (${d.protectionDays} dias)` : "proteção de série desligada"}</small></span></div>` : ""}
        ${st ? `<div class="item ${st.done >= st.total ? "ok" : ""}"><span class="n">🧩</span><span class="t">Selos: ${st.done} de ${st.total}<small>completando todos: +${fmt(st.points)} pts</small></span></div>` : ""}
        <p>Cada <b>série de 7 dias seguidos</b> completa (Pesquisar no Bing, Conjunto diário, Edge ou app Bing) dá pontos
        extras e <b>um selo</b>. Juntando ${st ? st.total : 12} selos você ganha ${st ? `+${fmt(st.points)}` : "+1.000"} pts.
        Se pular um dia, aquela série recomeça.</p>
        ${syncButton("Sincronizar")}`;
    }
    if (kind === "search") {
      return `${head("🔎 Pesquisas no Bing")}
        <p>A <b>busca automática está desligada</b> (reinstalar a extensão apaga as configurações).
        Ligando, eu faço as pesquisas de hoje no Bing sozinho, devagar, como uma pessoa.</p>
        <p>⚠️ A Microsoft proíbe automação: existe risco de bloqueio da conta. Se preferir, pesquise você mesmo.</p>
        <button class="syncbtn" data-act="search-on">⚡ Ligar e começar</button>
        <button class="syncbtn ghost" data-act="open-bing">🔎 Só abrir o Bing (pesquiso eu)</button>`;
    }
    if (kind === "claim") {
      const claim = data.pointsToClaim;
      const claimed = (actsJob || actsDone)?.claimed || 0;
      if (actsJob?.phase === "claim") {
        return `${head("🎁 Reivindicar pontos")}
          <div class="item"><span class="n">⏳</span><span class="t">Reivindicando…<small>${esc(actsJob.current || "numa aba do Rewards em segundo plano")}</small></span></div>`;
      }
      if (!(claim?.points > 0)) {
        return `${head("🎁 Reivindicar pontos")}
          <div class="item ok"><span class="n">✔</span><span class="t">${claimed ? `${fmt(claimed)} pontos reivindicados` : "Nada para reivindicar"}<small>quando aparecerem pontos pendentes eu aviso aqui</small></span></div>`;
      }
      return `${head("🎁 Reivindicar pontos")}
        <p>Você tem <b>${fmt(claim.points)} pontos</b> prontos para reivindicar no Rewards. Se não reivindicar, eles <b>expiram</b>.</p>
        <button class="syncbtn" data-act="claim-run">🤖 Reivindicar sozinho</button>
        <button class="syncbtn ghost" data-act="open-rewards">🏆 Abrir o Rewards (faço eu)</button>
        ${autoMsg ? `<p>ℹ️ ${esc(autoMsg)}</p>` : ""}
        <p>O modo automático também reivindica sozinho sempre que roda.</p>`;
    }
    if (kind === "auto") {
      const msg = autoMsg ? `<p>ℹ️ ${esc(autoMsg)}</p>` : "";
      if (prep && !actsJob && !ctx.running) {
        return `${head("🤖 Modo automático")}
          <div class="item"><span class="n">🔄</span><span class="t">Sincronizando…<small>vejo no Rewards o que já foi feito para não refazer nada</small></span></div>`;
      }
      if (actsJob && !ctx.running) {
        return `${head("🤖 Modo automático")}
          <div class="item"><span class="n">⏳</span><span class="t">Fazendo ${actsJob.done} de ${actsJob.total || actsJob.titles.length}<small>${esc(actsJob.current || "numa aba do Rewards em segundo plano")}</small></span></div>
          <p>Pode continuar usando o navegador. A aba do Rewards fica em segundo plano e fecha sozinha no fim.</p>
          <p class="nofechar">⚠️ <b>Não feche o navegador</b> até eu terminar. Se fechar, eu paro e continuo da próxima vez que você abrir.</p>
          <button class="syncbtn ghost" data-act="acts-stop">⏹ Parar</button>`;
      }
      if (ctx.running) {
        return `${head("🤖 Modo automático")}
          <div class="item"><span class="n">🔎</span><span class="t">Pesquisando: ${session.index} de ${session.total}<small>${session.index > 0 ? `última: "${esc(session.terms[session.index - 1])}"` : "abrindo o Bing…"}</small></span></div>
          <p>Pode continuar usando o navegador. Não feche a aba do Bing que eu abri.</p>
          <p class="nofechar">⚠️ <b>Não feche o navegador</b> até eu terminar. Se fechar, eu paro e continuo da próxima vez que você abrir.</p>
          <button class="syncbtn ghost" data-act="search-stop">⏹ Parar as pesquisas</button>`;
      }
      if (ctx.autoOn) {
        return `${head("🤖 Modo automático")}
          <div class="item ok"><span class="n">✔</span><span class="t">Ligado<small>${settings.autoStart === false ? "" : "começo sozinho quando você abre o navegador · "}antes de tudo sincronizo para não refazer o que já foi feito</small></span></div>
          ${msg}
          <button class="syncbtn" data-act="search-start">▶ Começar as pesquisas agora</button>
          <button class="syncbtn ghost" data-act="auto-off">⏸ Desligar o modo automático</button>`;
      }
      return `${head("🤖 Modo automático")}
        <div class="item"><span class="n">⏸</span><span class="t">Desligado<small>as pesquisas ficam por sua conta</small></span></div>
        <p>Ligando, eu faço as pesquisas de hoje no Bing sozinho (abro uma aba, digito letra por letra e espero entre uma e outra)
        e também as <b>Mais atividades</b> pendentes.</p>
        <p>⚠️ A Microsoft proíbe automação: existe risco de bloqueio da conta.</p>
        <button class="syncbtn" data-act="search-on">⚡ Ligar e começar agora</button>
        <button class="syncbtn ghost" data-act="auto-on">Só ligar (começo depois)</button>`;
    }
    if (kind === "limited") {
      return `${head("🔥 Séries: Bing, Edge e app")}
        <p>No <b>Microsoft Edge</b>, a Microsoft proíbe extensões no site do Rewards. Por isso aqui eu leio seus pontos
        pelo painel do Bing, que <b>não informa</b> as séries (Série Bing, minutos no Edge, check-in no app), o nível e os bônus.</p>
        <p>As missões continuam valendo normalmente. Para ver o progresso delas, abra o Rewards ou use a extensão no <b>Chrome</b>,
        que mostra tudo.</p>
        <button class="syncbtn" data-act="open-rewards">🏆 Abrir o Rewards</button>`;
    }
    if (kind === "speed") {
      const st = speed;
      const busy = st?.status === "running" && Date.now() - Date.parse(st.at) < 60000;
      const phase = { ping: "medindo o ping…", download: "medindo o download…", upload: "medindo o upload…" }[st?.phase] || "…";
      const v = (x, u) => (x != null ? `${x}<small>${u}</small>` : "–");
      return `${head("📶 Velocidade da internet")}
        <div class="speed">
          <div><small>⬇ Download</small><b>${v(st?.down, "Mbps")}</b></div>
          <div><small>⬆ Upload</small><b>${v(st?.up, "Mbps")}</b></div>
          <div><small>⏱ Ping</small><b>${v(st?.ping, "ms")}</b></div>
        </div>
        <p>${busy ? `Testando: ${phase}` : st?.status === "error" ? `⚠️ ${esc(st.error)}` : st?.status === "done" ? `Medido ${ago(st.at)}.` : "Ainda não testada."}
        Usa o servidor de teste da Cloudflare e gasta até ~70 MB de internet.</p>
        <button class="syncbtn" data-act="speed-run" ${busy ? "disabled" : ""}>${busy ? "⏳ Testando…" : "▶ Testar agora"}</button>`;
    }
    if (kind === "xbox") {
      return `${head("🎮 Xbox Daily Play")}
        <p>Jogue <b>qualquer jogo do Game Pass por 15 min</b> no console ou no app Xbox do PC (~10 pts).
        A extensão <b>não consegue ler</b> isso do Rewards: depois de jogar, marque aqui.</p>
        <button class="syncbtn" data-act="xbox">${ctx.xboxDone ? "↩ Desmarcar" : "✔ Joguei hoje – marcar como feito"}</button>`;
    }
    return null;
  }

  function renderPanel(ds, ma, ctx = {}) {
    const panel = $("panel");
    if (panelOpen === "more" && !ma) panelOpen = null;
    const help = panelOpen?.startsWith("p-") ? helpPanel(panelOpen.slice(2), ctx) : undefined;
    if (help === null) panelOpen = null;
    panel.classList.toggle("open", !!panelOpen);
    if (!panelOpen) return;
    if (help) { panel.innerHTML = help; return; }
    if (panelOpen === "more") {
      panel.innerHTML = `
        <h4>⭐ Mais atividades <button class="x" data-act="ds-close" title="Fechar">✕</button></h4>
        <p>Atividades extras do Rewards ("Continuar ganhando"). Clique em <b>Fazer</b>: abro a página Ganhar
        com o cartão destacado. Clique nele lá e faça a atividade (é o clique no Rewards que conta).</p>
        ${actsJob ? `<p>🤖 Fazendo sozinho: ${actsJob.done} de ${actsJob.titles.length}…</p>`
          : ma.completed < ma.total ? `<button class="syncbtn" data-act="acts-run">🤖 Fazer todas sozinho</button>${autoMsg ? `<p>ℹ️ ${esc(autoMsg)}</p>` : ""}` : ""}
        ${ma.items.map((it, i) => `
          <div class="item ${it.complete ? "ok" : ""}">
            <span class="n">${it.complete ? "✔" : i + 1}</span>
            <span class="t">${esc(it.title)}<small>${it.points} pontos</small></span>
            <button class="go" data-act="ma-item" data-index="${i}">${it.complete ? "Feito" : "Fazer ▶"}</button>
          </div>`).join("")}
        ${syncButton("Já fiz? Sincronizar")}`;
      return;
    }
    const items = ds.items || [];
    const list = items.length
      ? items.map((it, i) => `
          <div class="item ${it.complete ? "ok" : ""}">
            <span class="n">${it.complete ? "✔" : i + 1}</span>
            <span class="t">${esc(it.title)}<small>${it.points} pontos</small></span>
            <button class="go" data-act="ds-item" data-index="${i}">${it.complete ? "Feito" : "Fazer ▶"}</button>
          </div>`).join("")
      : `<p>Ainda não tenho a lista de hoje. Clique em Sincronizar.</p>`;
    panel.innerHTML = `
      <h4>📅 Daily Set de hoje <button class="x" data-act="ds-close" title="Fechar">✕</button></h4>
      <p>Clique em <b>Fazer</b>: abro o Rewards com o cartão destacado. Clique nele lá (é o clique no
      Rewards que conta os pontos). Se for quiz ou enquete, responda.</p>
      ${actsJob ? `<p>🤖 Fazendo sozinho em segundo plano (os quizzes são respondidos numa aba do Bing)…</p>`
        : ds.total && ds.completed < ds.total ? `<button class="syncbtn" data-act="acts-run">🤖 Fazer o Daily Set sozinho</button>${autoMsg ? `<p>ℹ️ ${esc(autoMsg)}</p>` : ""}` : ""}
      ${list}
      ${syncButton("Já fiz? Sincronizar")}`;
  }

  /**
   * Progresso do dia em pontos: pesquisas + Daily Set + Mais atividades + Xbox Daily Play
   * (Xbox estimado em 10 pts, marcado à mão). Só conta o que a extensão acompanha — não inclui bônus avulsos.
   */
  const XBOX_DAILY_PTS = 10;

  /**
   * Progresso do modo automático (pesquisas + reivindicar + Daily Set + Mais atividades) para a barra de
   * carregamento. null = nada rodando nem terminado há pouco.
   */
  function autoProgress() {
    let total = 0, done = 0;
    const now = [];
    const sRun = session?.status === "running";
    const sRecent = session && (sRun || (session.status === "done" && Date.now() - Date.parse(session.finishedAt || 0) < RECENT_MS));
    if (sRecent && session.total) {
      total += session.total;
      done += sRun ? Math.min(session.index, session.total) : session.total;
      if (sRun) now.push(session.index > 0 ? `Pesquisa ${Math.min(session.index + 1, session.total)} de ${session.total}` : "Abrindo o Bing…");
    }
    const j = actsJob || actsDone;
    if (j) {
      const jt = j.total || j.titles?.length || 0;
      total += jt;
      done += actsJob ? Math.min(j.done, jt) : jt;
      if (actsJob) now.push(j.current || "Trabalhando…");
    }
    if (!total && prep) return { total: 1, done: 0, running: true, prep: true, current: prep.text, pct: 2 };
    // Início automático: aguardando (contagem regressiva), sincronizando ou passando de uma etapa para a outra
    if (!total && autoRun) {
      const age = Date.now() - autoRun.at;
      if (autoRun.result === "waiting" && Date.now() < autoRun.startsAt + 60 * 1000)
        return { total: 1, done: 0, running: true, prep: true, wait: true, current: `${autoRun.text}`, pct: 1 };
      if (autoRun.result === "syncing" && age < 2 * 60 * 1000)
        return { total: 1, done: 0, running: true, prep: true, current: autoRun.text, pct: 2 };
      if ((autoRun.result === "next" || autoRun.result === "started") && age < 60 * 1000)
        return { total: 1, done: 0, running: true, prep: true, current: autoRun.text, pct: 3 };
    }
    // Início automático que não tinha nada a fazer (ou falhou): mostra o resultado em vez de ficar calado
    if (!total && autoRun && (autoRun.result === "uptodate" || autoRun.result === "error")) {
      const ok = autoRun.result === "uptodate";
      return { total: 1, done: 1, running: false, pct: ok ? 100 : 0, fin: ok ? "✔ Tudo em dia" : "⚠ Não comecei", finSmall: autoRun.text };
    }
    if (!total) return null;
    const running = sRun || !!actsJob;
    return { total, done, running, current: now.join(" · "), pct: running ? Math.min(99, Math.round(done * 100 / total)) : 100 };
  }

  function browseOn() { return browse?.status === "running" && Date.now() < browse.endsAt; }
  function browsePct() { return browse ? Math.min(100, Math.round((Date.now() - browse.startedAt) * 100 / (browse.endsAt - browse.startedAt))) : 0; }
  function mmss(ms) { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
  function browseBar() {
    return `<div class="xp autoxp run browse" data-act="p-edge" title="Navegando sozinho em sites de games – clique para ver ou parar">
      <div class="xp-top"><span class="nofechar">🌐 Não feche o navegador</span><b data-left>${mmss(browse.endsAt - Date.now())}</b></div>
      <div class="xp-bar"><i data-bpct style="width:${Math.max(browsePct(), 3)}%"></i></div>
      <small>${esc(browse.site || "abrindo…")} · ${browse.pages} pág.</small>
    </div>`;
  }

  function autoBar(ap) {
    return `<div class="xp autoxp ${ap.running ? "run" : "fin"}" data-act="autobar" title="${esc(ap.running ? `${ap.current} – clique para ver ou parar` : "O modo automático terminou")}">
      <div class="xp-top"><span${ap.running && !ap.wait ? ` class="nofechar"` : ""}>${ap.wait ? `🤖 Começo sozinho em <b data-wait>${mmss(autoRun.startsAt - Date.now())}</b>` : ap.running ? "🤖 Não feche o navegador" : ap.fin || "✔ Tudo feito!"}</span><b>${ap.wait ? "" : `${ap.pct}%`}</b></div>
      <div class="xp-bar"><i style="width:${ap.running ? Math.max(ap.pct, 5) : 100}%"></i></div>
      <small>${esc(ap.prep ? ap.current : ap.running ? `${ap.done} de ${ap.total} · ${ap.current}` : ap.finSmall || `${ap.total} tarefa${ap.total === 1 ? "" : "s"} concluída${ap.total === 1 ? "" : "s"}`)}</small>
    </div>`;
  }
  function xpBar(synced, sp, sMax, ds, xboxDone, ma, extras = []) {
    // ✅ Preferência: pontos de hoje calculados no parser (mesmas fontes do Rewards). Xbox só entra se marcado.
    const t = data?.today;
    if (t && t.max > 0) {
      const earned = t.earned + (xboxDone ? XBOX_DAILY_PTS : 0);
      const max = t.max + (xboxDone ? XBOX_DAILY_PTS : 0);
      const p = pct(earned, max);
      const tip = t.parts.map(x => `${x.label} ${x.earned}/${x.max}`).join(" · ") + (xboxDone ? ` · Xbox ${XBOX_DAILY_PTS}` : "") + ` · Rewards: até ${t.max} pts hoje`;
      return `<div class="xp ${p >= 100 ? "full" : ""}" title="${esc(tip)}">
        <div class="xp-top"><span>Pontos de hoje</span><b>${p >= 100 ? "100% 🏆" : p + "%"}</b></div>
        <div class="xp-bar"><i style="width:${p}%"></i></div>
        <small>${earned} de ${max} pts possíveis</small>
      </div>`;
    }
    const sPts = synced ? Math.min(sp.current || 0, sMax) : 0;
    const dsMax = ds.pointsMax || 30;
    const dsPts = Math.min(ds.pointsEarned ?? (ds.completed || 0) * 10, dsMax);
    const maMax = ma?.pointsMax || 0;
    const maPts = Math.min(ma?.pointsEarned || 0, maMax);
    // Séries com pontos do dia conhecidos (Edge, app Bing): dailyPoints[currentDay] do dashboard
    const ex = extras.filter(e => e && e.pts > 0);
    const exPts = ex.reduce((a, e) => a + (e.done ? e.pts : 0), 0);
    const exMax = ex.reduce((a, e) => a + e.pts, 0);
    const earned = sPts + dsPts + maPts + exPts + (xboxDone ? XBOX_DAILY_PTS : 0);
    const max = sMax + dsMax + maMax + exMax + XBOX_DAILY_PTS;
    const p = pct(earned, max);
    const tip = `Pesquisas ${sPts}/${sMax} · Daily Set ${dsPts}/${dsMax}${ma ? ` · Mais atividades ${maPts}/${maMax}` : ""}${ex.map(e => ` · ${e.lbl} ${e.done ? e.pts : 0}/${e.pts}`).join("")} · Xbox ${xboxDone ? XBOX_DAILY_PTS : 0}/${XBOX_DAILY_PTS}`;
    return `<div class="xp ${p >= 100 ? "full" : ""}" title="${esc(tip)}">
      <div class="xp-top"><span>Progresso do dia</span><b>${p >= 100 ? "100% 🏆" : p + "%"}</b></div>
      <div class="xp-bar"><i style="width:${p}%"></i></div>
      <small>${earned}/${max} pts de hoje</small>
    </div>`;
  }

  // ---------- Bolinha arrastável ----------
  // Posição salva em storage.local (overlayBubblePos = { x, y } em px a partir do canto superior esquerdo)
  let bubblePos = null, drag = null;
  const BUBBLE = 52;
  // Até 10 px de movimento ainda é clique (5 px era pouco: mouse sensível/touchpad "arrastava" sem querer
  // e a barra não abria — erro registrado no CLAUDE.md).
  const DRAG_THRESHOLD = 10;

  function openBar() {
    collapsed = false;
    chrome.storage.local.set({ overlayCollapsed: false });
    render();
  }

  function applyBubblePos() {
    const b = $("bubble");
    if (!bubblePos) { b.classList.remove("custom"); b.style.left = ""; b.style.top = ""; return; }
    const x = Math.max(4, Math.min(window.innerWidth - BUBBLE - 4, bubblePos.x));
    const y = Math.max(4, Math.min(window.innerHeight - BUBBLE - 4, bubblePos.y));
    b.classList.add("custom");
    b.style.left = `${x}px`;
    b.style.top = `${y}px`;
  }

  const bubbleEl = $("bubble");
  bubbleEl.addEventListener("pointerdown", (e) => {
    const r = bubbleEl.getBoundingClientRect();
    drag = { sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false };
    try { bubbleEl.setPointerCapture(e.pointerId); } catch { /* evento sintético */ }
  });
  bubbleEl.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;   // pouco movimento = clique, não arrasto
    drag.moved = true;
    bubbleEl.classList.add("dragging");
    bubblePos = { x: drag.ox + dx, y: drag.oy + dy };
    applyBubblePos();
  });
  // A barra abre no pointerup (sem arrasto), não no "click": não depende de o click chegar
  // (antes, um arrasto deixava uma flag ligada e o clique seguinte era ignorado).
  const endDrag = (e, cancelled) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    bubbleEl.classList.remove("dragging");
    if (moved) chrome.storage.local.set({ overlayBubblePos: bubblePos });
    else if (!cancelled && (e.button === 0 || e.button === undefined)) openBar();
  };
  bubbleEl.addEventListener("pointerup", e => endDrag(e, false));
  bubbleEl.addEventListener("pointercancel", e => endDrag(e, true));
  bubbleEl.addEventListener("dblclick", () => {             // duplo clique: volta ao canto padrão
    bubblePos = null;
    chrome.storage.local.remove("overlayBubblePos");
    applyBubblePos();
  });
  window.addEventListener("resize", applyBubblePos);

  // ---------- Rolagem dos cards ----------
  function updateNav() {
    const c = $("chips"), box = $("chipsbox");
    if (!c || !box) return;
    box.classList.toggle("over", c.scrollWidth > c.clientWidth + 2);
    box.querySelector(".prev").disabled = c.scrollLeft <= 2;
    box.querySelector(".next").disabled = c.scrollLeft + c.clientWidth >= c.scrollWidth - 2;
  }
  const barEl = $("bar");
  barEl.addEventListener("scroll", updateNav, true);      // scroll não borbulha: captura
  // Rodinha do mouse (para cima/baixo) rola os cards para os lados
  barEl.addEventListener("wheel", (e) => {
    const c = $("chips");
    if (!c || !e.target.closest?.("#chipsbox") || c.scrollWidth <= c.clientWidth) return;
    const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (!d) return;
    c.scrollLeft += d;
    e.preventDefault();
    updateNav();
  }, { passive: false });
  window.addEventListener("resize", updateNav);

  // ---------- Ações ----------
  root.addEventListener("click", async (e) => {
    if (e.target.closest("#bubble")) {
      // Clique do mouse já foi tratado no pointerup. detail 0 = Enter/Espaço no teclado ou .click() de teste.
      if (e.detail === 0) openBar();
      return;
    }
    const el = e.target.closest("[data-act]");
    if (!el) return;
    switch (el.dataset.act) {
      case "search":
        // Busca automática desligada: explica e pergunta (antes abria o Bing calado e parecia quebrado)
        if (settings.autoSearch !== true) { panelOpen = "p-search"; render(); }
        else send({ type: "START_SEARCHES" });
        break;
      case "search-on": {
        await send({ type: "ENABLE_AUTOSEARCH" });
        const res = await send({ type: "START_SEARCHES" });
        autoMsg = res?.message || res?.error || "";
        if (!/já completas/.test(autoMsg)) panelOpen = null;
        render();
        break;
      }
      case "search-start": {
        const res = await send({ type: "START_SEARCHES" });
        autoMsg = res?.message || res?.error || "";
        if (!/já completas/.test(autoMsg)) panelOpen = null;
        render();
        break;
      }
      case "search-stop": send({ type: "STOP_SEARCHES" }); break;
      case "claim-run": {
        const res = await send({ type: "START_CLAIM" });
        autoMsg = res?.message || res?.error || "";
        render();
        break;
      }
      case "acts-stop": send({ type: "STOP_ACTIVITIES" }); break;
      case "browse-start": {
        autoMsg = "";
        autoMsg = "Sincronizando para ver o que já foi feito…"; render();
        const res = await send({ type: "START_BROWSE" });
        if (res && (res.success === false || res.already)) { autoMsg = res.error || res.message || "Não deu para começar."; render(); }
        else { autoMsg = ""; panelOpen = null; render(); }
        break;
      }
      case "browse-stop": send({ type: "STOP_BROWSE" }); break;
      case "autobar": panelOpen = panelOpen === "p-auto" ? null : "p-auto"; autoMsg = ""; render(); break;
      case "acts-run": {
        const res = await send({ type: "START_ACTIVITIES" });
        if (res?.needsOptIn) panelOpen = "p-auto";
        autoMsg = res?.needsOptIn ? "" : (res?.message || res?.error || "");
        render();
        break;
      }
      case "auto-on": send({ type: "ENABLE_AUTOSEARCH" }); break;
      case "auto-off": send({ type: "DISABLE_AUTOSEARCH" }); break;
      case "open-bing":
        panelOpen = null;
        render();
        send({ type: "OPEN_BING" });
        break;
      case "speed-run": send({ type: "SPEED_TEST" }); break;
      case "chips-prev": case "chips-next": {
        const c = $("chips");
        if (c) {
          const before = c.scrollLeft, step = (el.dataset.act === "chips-next" ? 1 : -1) * Math.max(120, c.clientWidth * 0.7);
          c.scrollBy({ left: step, behavior: "smooth" });
          // Se o navegador não animou (ex.: "reduzir movimento"), rola direto
          setTimeout(() => { if (c.scrollLeft === before) c.scrollLeft = before + step; updateNav(); }, 450);
        }
        break;
      }
      case "dailyset":
        panelOpen = panelOpen === "ds" ? null : "ds";
        render();
        break;
      case "p-edge": case "p-app": case "p-streak": case "p-xbox": case "p-speed": case "p-auto": case "p-limited": case "p-claim":
        autoMsg = "";
        panelOpen = panelOpen === el.dataset.act ? null : el.dataset.act;
        render();
        break;
      case "open-edge": break;   // o próprio link microsoft-edge: abre o Edge (o navegador pergunta antes)
      case "more":
        panelOpen = panelOpen === "more" ? null : "more";
        render();
        break;
      case "ds-close":
        panelOpen = null;
        render();
        break;
      case "ds-item": {
        const it = data?.dailySet?.items?.[Number(el.dataset.index)];
        if (it && !it.complete) send({ type: "OPEN_DAILYSET", index: Number(el.dataset.index), title: it.title });
        break;
      }
      case "ma-item": {
        const it = data?.moreActivities?.items?.[Number(el.dataset.index)];
        if (it && !it.complete) send({ type: "OPEN_DAILYSET", section: "more", index: Number(el.dataset.index), title: it.title });
        break;
      }
      case "claim": case "open-rewards": send({ type: "OPEN_DASHBOARD" }); break;
      case "login": send({ type: "OPEN_LOGIN" }); break;
      case "sync": startSync(); break;
      case "options": send({ type: "OPEN_OPTIONS" }); break;
      case "update": send({ type: "OPEN_UPDATE" }); break;
      case "yt": send({ type: "OPEN_CREATOR", target: "youtube" }); break;
      case "ig": send({ type: "OPEN_CREATOR", target: "instagram" }); break;
      case "donate": send({ type: "OPEN_CREATOR", target: "donate" }); break;
      case "xbox": send({ type: "TOGGLE_TASK", taskKey: "xboxDaily" }); break;
      case "collapse":
        collapsed = true;
        chrome.storage.local.set({ overlayCollapsed: true });
        render();
        break;
    }
  });

  // ---------- Dados ----------
  async function load() {
    try {
      const local = await chrome.storage.local.get(["rewardsData", "settings", "overlayCollapsed", "overlayHiddenDate", "overlayBubblePos", "updateInfo", "creatorLinks", "speedTest", "lastAutoRun"]);
      autoRun = local.lastAutoRun && Date.now() - local.lastAutoRun.at < RECENT_MS ? local.lastAutoRun : null;
      speed = local.speedTest || null;
      creator = local.creatorLinks || {};
      update = local.updateInfo || null;
      if (!drag) bubblePos = local.overlayBubblePos || null;
      // Sem dados ainda (nunca sincronizou): mostra a barra mesmo assim, com "?" e o botão Sincronizar
      data = local.rewardsData || {};
      settings = local.settings || {};
      collapsed = !!local.overlayCollapsed;
      hiddenToday = false; // ✕ "esconder até amanhã" foi removido na 1.1.2 (overlayHiddenDate antigo é ignorado)
      try {
        const ss = await chrome.storage.session.get(["searchSession", "autoActivities", "browseSession", "autoPrep"]);
        session = ss.searchSession || null;
        browse = ss.browseSession || null;
        prep = ss.autoPrep && Date.now() - ss.autoPrep.at < 90 * 1000 ? ss.autoPrep : null;
        const job = ss.autoActivities;
        // Job sem notícia há mais de 3 min = travado: não fica "Rodando" para sempre na barra
        actsJob = job?.status === "running" && Date.now() - (job.updatedAt || job.at) < 3 * 60 * 1000 && Date.now() - job.at < 10 * 60 * 1000 ? job : null;
        actsDone = job?.status === "done" && Date.now() - (job.finishedAt || 0) < RECENT_MS ? job : null;
      } catch { session = null; } // sem acesso ao storage.session neste contexto

      // Terminou a sincronização pedida pelo botão? (lastSync novo = ok; erro novo = falhou)
      if (syncState === "syncing" && data && syncBaseline) {
        if (data.lastSync && data.lastSync !== syncBaseline.lastSync) { finishSync(true); return; }
        if (data.syncError && data.syncError !== syncBaseline.syncError) { finishSync(false); return; }
      }
      render();
    } catch {
      // extensão recarregada: este content script ficou órfão
      host.remove();
    }
  }

  chrome.storage.onChanged.addListener(() => load());

  // Esconde em tela cheia (vídeos, jogos)
  document.addEventListener("fullscreenchange", () => {
    host.style.visibility = document.fullscreenElement ? "hidden" : "";
    render();
  });

  // ---------- Modo navegação: a aba que o SW abriu lê sites de games sozinha ----------
  // Igual às buscas: a cada página carregada a aba pergunta ao SW (BROWSE_TICK) se é a aba da sessão.
  let reading = false, ourNav = false;
  const nap = ms => new Promise(r => setTimeout(r, ms));
  // Fechar o navegador/aba durante a navegação: o navegador pergunta antes (se a página recebeu algum clique do usuário)
  window.addEventListener("beforeunload", e => { if (reading && !ourNav && browseOn()) { e.preventDefault(); e.returnValue = ""; } });
  function pickArticle() {
    const here = location.href.split("#")[0];
    const bad = /login|entrar|assin|cadastr|conta|newsletter|privacidade|termos|anuncie|whatsapp|forum|\/autor|\/tag\/|\/categoria|\/page\//i;
    const links = [...document.querySelectorAll("a[href]")].filter(a => {
      try {
        const u = new URL(a.href);
        return u.hostname === location.hostname && u.href.split("#")[0] !== here && u.pathname.length > 25
          && u.pathname.includes("-") && !bad.test(u.pathname) && a.offsetParent !== null;
      } catch { return false; }
    });
    return links.length ? links[Math.floor(Math.random() * Math.min(links.length, 40))].href : null;
  }
  async function browseTick() {
    if (reading || !browseOn()) return;
    let res;
    try { res = await chrome.runtime.sendMessage({ type: "BROWSE_TICK" }); } catch { return; }
    if (res?.action !== "read") return;
    reading = true;
    const pageEnd = Math.min(Date.now() + res.pageMs, res.endsAt);
    await nap(3000 + Math.random() * 3000);           // página carregando / olhando o topo
    let dir = 1;
    while (Date.now() < pageEnd) {
      if (!browseOn()) { reading = false; return; }   // parou pelo botão ou acabou o tempo
      if (document.visibilityState === "hidden") { await nap(2000); continue; }
      if (Math.random() < 0.12) await nap(8000 + Math.random() * 12000);   // parou para ler um trecho
      const max = document.documentElement.scrollHeight - innerHeight;
      if (scrollY >= max - 40) dir = -1; else if (scrollY <= 10) dir = 1;
      const step = (120 + Math.random() * 380) * (dir > 0 ? 1 : -0.7);
      window.scrollBy({ top: Math.random() < 0.1 ? -step / 2 : step, behavior: "smooth" });
      await nap(1800 + Math.random() * 4500);
    }
    if (!browseOn()) { reading = false; return; }
    // Próxima página: uma notícia deste site (como quem clica numa manchete) ou outro site da lista
    ourNav = true;
    location.href = (Math.random() < 0.7 && pickArticle()) || res.nextUrl;
  }

  // Temporizador: atualiza só os textos a cada segundo (sem redesenhar a barra inteira)
  setInterval(() => {
    if (autoRun?.result === "waiting") {
      const left = autoRun.startsAt - Date.now();
      root.querySelectorAll("[data-wait]").forEach(el => { el.textContent = left > 0 ? mmss(left) : "instantes"; });
    }
    if (!browse || browse.status !== "running") return;
    if (!browseOn()) { load(); return; }              // tempo acabou: o SW fecha pelo alarm; a barra já some
    const left = mmss(browse.endsAt - Date.now());
    root.querySelectorAll('[data-left], .chip.running[data-act="p-edge"] .val').forEach(el => { el.textContent = left; });
    root.querySelectorAll("[data-bpct]").forEach(el => { el.style.width = `${Math.max(browsePct(), 3)}%`; });
  }, 1000);

  (document.body || document.documentElement).appendChild(host);
  load().then(() => { if (browseOn()) browseTick(); });
})();
