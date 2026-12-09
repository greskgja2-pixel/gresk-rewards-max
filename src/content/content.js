/**
 * Content Script – Gresk Rewards MAX
 * Roda nas páginas do Bing e do dashboard de Rewards.
 *
 * IMPORTANTE: content scripts declarados no manifest NÃO são módulos ES.
 * Nada de `import` aqui (erro registrado no CLAUDE.md). Este arquivo é autocontido.
 *
 * No dashboard: busca o JSON que a própria página usa (mesma origem, cookies do usuário)
 * e repassa CRU ao service worker, que faz o parse (dashboard-parser.js).
 */

(() => {
  const TAG = "[Gresk Rewards MAX]";
  const log = (...a) => console.log(TAG, ...a);

  const host = window.location.hostname;
  const isRewardsDashboard = host === "rewards.bing.com" || host === "rewards.microsoft.com";
  const isBing = host === "www.bing.com" || host === "bing.com";
  const isBingSearch = isBing && window.location.pathname.startsWith("/search");

  // Pedido do usuário 2026-12-09: se fechar o navegador (ou esta aba) enquanto ela trabalha, o navegador pergunta antes.
  // O texto da pergunta é do próprio navegador, e ele só pergunta se a página recebeu algum clique/tecla do usuário.
  // ourNav: as navegações da própria automação não podem disparar a pergunta.
  let workingHere = false, ourNav = false;
  window.addEventListener("beforeunload", e => { if (workingHere && !ourNav) { e.preventDefault(); e.returnValue = ""; } });
  const navTo = url => { ourNav = true; location.href = url; };

  // ✅ 2026-11-30: o dashboard novo (Next.js) embute os dados no HTML ("flight data").
  // /api/getuserinfo NÃO funciona mais (redireciona e o fetch falha) — ver CLAUDE.md.
  const PAGES = { dashboard: "/dashboard", earn: "/earn" };

  let syncInFlight = null;

  // Erro que indica que o usuário não está logado
  class NotLoggedInError extends Error {}

  // Mesma lógica de extractFlight() em dashboard-parser.js (content script não pode importar módulos)
  function extractFlight(html) {
    const parts = [];
    const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
    let m;
    while ((m = re.exec(html))) {
      try { parts.push(JSON.parse(m[1])); } catch { /* ignora */ }
    }
    return parts.join("");
  }

  /**
   * fetch() falhou sem resposta. Deslogado, o /dashboard redireciona para o login em OUTRO domínio e o
   * navegador só diz "Failed to fetch" (✅ reproduzido em 2026-12-03). Com redirect "manual" dá para
   * distinguir esse redirecionamento de uma falha de rede de verdade.
   */
  async function explainFetchFailure(path) {
    try {
      const probe = await fetch(path, { credentials: "include", redirect: "manual" });
      if (probe.type === "opaqueredirect") return new NotLoggedInError("Rewards pediu login (redirecionamento)");
    } catch { /* sem rede mesmo */ }
    return new Error("Não consegui falar com o Rewards. Confira a internet e tente de novo.");
  }

  async function fetchFlight(path, attempt = 1) {
    let res;
    try {
      res = await fetch(path, { credentials: "include" });
    } catch {
      throw await explainFetchFailure(path);
    }
    // 5xx = instabilidade do servidor da Microsoft (visto: 503). Tenta de novo até 2x com espera.
    if (res.status >= 500 && attempt < 3) {
      await new Promise(r => setTimeout(r, 2500 * attempt + Math.random() * 1500));
      return fetchFlight(path, attempt + 1);
    }
    if (res.status === 401 || res.status === 403) throw new NotLoggedInError(`HTTP ${res.status}`);
    if (res.redirected && /login|signin|welcome/i.test(res.url)) throw new NotLoggedInError(`Redirecionado para ${res.url}`);
    if (res.status >= 500) throw new Error(`Rewards instável (HTTP ${res.status}). Tente de novo em alguns minutos.`);
    if (!res.ok) throw new Error(`HTTP ${res.status} em ${path}`);
    return extractFlight(await res.text());
  }

  async function fetchDashboardFlights() {
    const dashboard = await fetchFlight(PAGES.dashboard);
    // Sem saldo no cabeçalho = página de boas-vindas (deslogado)
    if (!/"balance":\d+/.test(dashboard)) throw new NotLoggedInError("Dashboard sem saldo (deslogado)");
    // Pausa curta entre as páginas, como quem clica na aba "Ganhar"
    await new Promise(r => setTimeout(r, 600 + Math.random() * 900));
    let earn = "";
    try {
      earn = await fetchFlight(PAGES.earn);
    } catch (err) {
      log("Não consegui ler /earn:", err.message);
    }
    return { dashboard, earn };
  }

  function syncDashboard(reason) {
    if (syncInFlight) return syncInFlight;
    syncInFlight = (async () => {
      try {
        const flights = await fetchDashboardFlights();
        log("Dashboard lido:", reason);
        await chrome.runtime.sendMessage({ type: "DASHBOARD_FLIGHT", flights, href: location.href });
        return { success: true };
      } catch (err) {
        log("Falha ao ler dashboard:", err.message);
        const needsLogin = err instanceof NotLoggedInError;
        await chrome.runtime.sendMessage({ type: "DASHBOARD_SYNC_ERROR", error: err.message, needsLogin }).catch(() => {});
        return { success: false, error: err.message, needsLogin };
      } finally {
        syncInFlight = null;
      }
    })();
    return syncInFlight;
  }

  // ======================
  // Daily Set: abrir a seção e destacar o cartão escolhido na barra (o clique é do usuário)
  // ======================
  // ✅ pt-BR: o acordeão é "Definido diariamente". NÃO usar "Conjunto Diário": esse botão é o card
  // da série e abre um painel lateral (erro registrado no CLAUDE.md).
  const DAILY_SET_SECTION_LABELS = ["definido diariamente", "daily set"];

  function findDailySetToggle() {
    // ✅ 2026-11-30: <button aria-expanded aria-label="Definido diariamente"> (sem texto, é a setinha).
    // Comparação EXATA do aria-label: existe também "Sobre Definido diariamente" (botão de info).
    const buttons = [...document.querySelectorAll("button[aria-expanded][aria-label]")];
    for (const label of DAILY_SET_SECTION_LABELS) {
      const b = buttons.find(x => x.getAttribute("aria-label").trim().toLowerCase() === label);
      if (b) return b;
    }
    return null;
  }

  function findCardLink(title) {
    const t = title.trim().toLowerCase();
    return [...document.querySelectorAll("a[href]")].find(a => (a.textContent || "").trim().toLowerCase().startsWith(t)) || null;
  }

  async function focusDailySetCard(title) {
    for (let tries = 0; tries < 20; tries++) {        // espera a página montar (até ~10 s)
      const toggle = findDailySetToggle();
      if (toggle) {
        if (toggle.getAttribute("aria-expanded") === "false") toggle.click();
        await sleepMs(700);
        const card = findCardLink(title);
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
          card.classList.add("rewards-max-br-highlight");
          setTimeout(() => card.classList.remove("rewards-max-br-highlight"), 15000);
          return true;
        }
      }
      await sleepMs(500);
    }
    log("Não achei o cartão do Daily Set:", title);
    return false;
  }

  // ✅ 2026-12-01: Mais atividades = <section id="moreactivities"> no /earn ("Continuar ganhando"),
  // com um botão aria-expanded (acordeão, aberto por padrão) e cartões <a target=_blank>.
  async function focusMoreActivityCard(title) {
    const t = title.trim().toLowerCase();
    for (let tries = 0; tries < 20; tries++) {
      const sec = document.getElementById("moreactivities");
      if (sec) {
        const toggle = sec.querySelector("button[aria-expanded]");
        if (toggle && toggle.getAttribute("aria-expanded") === "false") {
          toggle.click();
          await sleepMs(700);
        }
        const card = [...sec.querySelectorAll("a[href]")].find(a => (a.textContent || "").trim().toLowerCase().startsWith(t));
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
          card.classList.add("rewards-max-br-highlight");
          setTimeout(() => card.classList.remove("rewards-max-br-highlight"), 15000);
          return true;
        }
      }
      await sleepMs(500);
    }
    log("Não achei o cartão de Mais atividades:", title);
    return false;
  }

  /** Espera o cartão de "Mais atividades" aparecer (até ~10 s). */
  async function findMoreActivityCard(title) {
    const t = title.trim().toLowerCase();
    for (let tries = 0; tries < 20; tries++) {
      const sec = document.getElementById("moreactivities");
      if (sec) {
        const toggle = sec.querySelector("button[aria-expanded]");
        if (toggle && toggle.getAttribute("aria-expanded") === "false") {
          toggle.click();
          await sleepMs(700);
        }
        const card = [...sec.querySelectorAll("a[href]")].find(a => (a.textContent || "").trim().toLowerCase().startsWith(t));
        if (card) return card;
      }
      await sleepMs(500);
    }
    return null;
  }

  /**
   * Modo automático: clica nas "Mais atividades" pendentes (só na aba que o SW abriu para isso).
   * ✅ 2026-12-03: o clique (mesmo de script) dispara o POST /earn e o Rewards marca como feita.
   * O preventDefault só impede a nova aba (o navegador bloquearia); o SW abre o destino em segundo plano.
   */
  let autoClicking = false;   // nossos cliques não disparam as sincronizações do clique manual

  const autoStatus = (phase, text) => chrome.runtime.sendMessage({ type: "AUTO_STATUS", phase, text }).catch(() => {});

  /** Clique de script num cartão sem abrir nova aba (o navegador bloquearia; o SW abre o destino se precisar). */
  function scriptClick(el) {
    autoClicking = true;
    el.addEventListener("click", e => e.preventDefault(), { once: true });
    el.click();
    autoClicking = false;
  }

  /**
   * Reivindicar os pontos pendentes (pedido do usuário 2026-12-05).
   * ✅ 2026-12-05 na conta do usuário: <button aria-expanded> "Pronto para reivindicar 3 Reivindicar" abre um
   * [role=dialog] "Reivindicar pontos" com o botão "3 Pendente Reivindicar pontos"; o clique (de script) faz um
   * POST /dashboard (server action, corpo []) e o card do topo vai para 0. Fechar = button[aria-label="Fechar"].
   */
  async function autoClaim(points) {
    autoStatus("claim", `Reivindicando ${points} pontos…`);
    await sleepMs(2000 + Math.random() * 2000);
    let ok = false, open = null;
    for (let tries = 0; tries < 20 && !open; tries++) {
      open = [...document.querySelectorAll("button[aria-expanded]")].find(b => /pronto para reivindicar/i.test(b.textContent || ""));
      if (!open) await sleepMs(500);
    }
    if (open) {
      if (open.getAttribute("aria-expanded") !== "true") open.click();
      let btn = null;
      for (let tries = 0; tries < 12 && !btn; tries++) {
        await sleepMs(500);
        btn = [...document.querySelectorAll("[role=dialog] button")].find(b => /reivindicar pontos/i.test(b.textContent || ""));
      }
      if (btn && !btn.disabled && btn.getAttribute("aria-disabled") !== "true") {
        await sleepMs(1200 + Math.random() * 1500);
        scriptClick(btn);
        ok = true;
        await sleepMs(3000);
      }
      document.querySelector('[role=dialog] button[aria-label="Fechar"]')?.click();
    }
    await chrome.runtime.sendMessage({ type: "CLAIM_DONE", ok, points }).catch(() => {});
    await sleepMs(1500);
  }

  /**
   * Confere no Rewards se os cartões contaram; se não, e a aba estiver em segundo plano, pede ao SW para
   * mostrá-la por alguns segundos e clica de novo (plano B). find(title) acha o cartão na página.
   */
  async function verifyAndRetry(kind, label, find) {
    autoStatus(kind, `Conferindo ${label} no Rewards…`);
    await syncDashboard(`conferir ${label}`);
    let res = null;
    try { res = await chrome.runtime.sendMessage({ type: "AUTO_VERIFY", kind }); } catch { return; }
    const pending = res?.pending || [];
    if (!pending.length) return;
    log(`${label}: ${pending.length} cartão(ões) não contaram, tentando de novo`);
    const hidden = document.visibilityState === "hidden";
    if (hidden) {
      await chrome.runtime.sendMessage({ type: "AUTO_FOCUS" }).catch(() => {});
      await sleepMs(2500);
    }
    for (const title of pending) {
      autoStatus(kind, `Tentando de novo: ${title}`);
      const card = await find(title);
      if (card) {
        scriptClick(card);
        chrome.runtime.sendMessage({ type: "ACTIVITY_CLICKED", kind: kind === "daily" ? "dailyset" : "more", title, retry: true }).catch(() => {});
      }
      await sleepMs(3000 + Math.random() * 2000);
    }
    if (hidden) await chrome.runtime.sendMessage({ type: "AUTO_UNFOCUS" }).catch(() => {});
    await syncDashboard(`conferir ${label} (2ª vez)`);
  }

  async function findDailySetCard(title) {
    // ✅ 2026-12-04: os cartões já ficam no DOM com o acordeão fechado (aria-expanded "false" mesmo depois do
    // clique de script) → só clica no acordeão se não achar o cartão, para não ficar abrindo e fechando.
    for (let tries = 0; tries < 20; tries++) {
      const toggle = findDailySetToggle();
      const card = toggle ? findCardLink(title) : null;
      if (card) return card;
      if (toggle?.getAttribute("aria-expanded") === "false" && tries % 4 === 0) { toggle.click(); await sleepMs(900); continue; }
      await sleepMs(500);
    }
    return null;
  }

  /**
   * Daily Set automático (pedido do usuário 2026-12-04), só no /dashboard da aba que o SW abriu.
   * Abre o acordeão "Definido diariamente" e clica em cada cartão pendente (como nas Mais atividades);
   * o SW abre o destino numa aba de fundo e, se for quiz, o content do Bing responde (autoQuizTick).
   */
  async function autoDailySet(titles) {
    log(`Daily Set automático: ${titles.length} cartão(ões)`);
    autoStatus("daily", `Daily Set: abrindo os cartões (${titles.length})…`);
    await sleepMs(2500 + Math.random() * 2500);
    for (const [i, title] of titles.entries()) {
      autoStatus("daily", `Daily Set ${i + 1}/${titles.length}: ${title}`);
      const card = await findDailySetCard(title);
      if (!card) { log("Cartão do Daily Set não encontrado:", title); continue; }
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("rewards-max-br-highlight");
      await sleepMs(1500 + Math.random() * 2000);
      const destination = card.href;
      scriptClick(card);
      chrome.runtime.sendMessage({ type: "ACTIVITY_CLICKED", kind: "dailyset", title, destination }).catch(() => {});
      await sleepMs(8000 + Math.random() * 7000);
      card.classList.remove("rewards-max-br-highlight");
    }
    await verifyAndRetry("daily", "o Daily Set", findDailySetCard);
    let res = null;
    try { res = await chrome.runtime.sendMessage({ type: "DAILYSET_AUTO_DONE" }); } catch { return; }
    await sleepMs(3000);
    if (res?.more) navTo("/earn");                    // segue para as Mais atividades na mesma aba
    else {
      await syncDashboard("depois do Daily Set automático");
      workingHere = false;
      chrome.runtime.sendMessage({ type: "ACTIVITIES_DONE", done: titles.length }).catch(() => {});
    }
  }

  async function autoActivitiesTick() {
    const onEarn = location.pathname.startsWith("/earn");
    const onDashboard = /^\/(dashboard)?\/?$/.test(location.pathname);
    if (!onEarn && !onDashboard) return;
    let res;
    try { res = await chrome.runtime.sendMessage({ type: "ACTIVITIES_TICK" }); } catch { return; }
    if (res?.claim || res?.daily?.length || res?.titles?.length) workingHere = true;
    if (onDashboard) {
      if (res?.claim) await autoClaim(res.claim);
      if (res?.daily?.length) await autoDailySet(res.daily);
      else if (res?.titles?.length) navTo("/earn");
      else if (res?.claim) {
        autoStatus("claim", "Conferindo os pontos…");
        await syncDashboard("depois de reivindicar");
        workingHere = false;
        chrome.runtime.sendMessage({ type: "ACTIVITIES_DONE", done: 1 }).catch(() => {});
      }
      return;
    }
    const titles = res?.titles || [];
    if (!titles.length) return;
    log(`Fazendo ${titles.length} atividade(s) automaticamente`);
    autoStatus("more", `Mais atividades: abrindo os cartões (${titles.length})…`);
    await sleepMs(2500 + Math.random() * 2500);
    let done = 0;
    for (const [i, title] of titles.entries()) {
      autoStatus("more", `Mais atividades ${i + 1}/${titles.length}: ${title}`);
      const card = await findMoreActivityCard(title);
      if (!card) { log("Atividade não encontrada:", title); continue; }
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("rewards-max-br-highlight");
      await sleepMs(1500 + Math.random() * 2000);       // "lendo" o cartão
      const destination = card.href;
      scriptClick(card);
      done++;
      chrome.runtime.sendMessage({ type: "ACTIVITY_CLICKED", title, destination }).catch(() => {});
      await sleepMs(6000 + Math.random() * 6000);       // intervalo entre uma atividade e outra
      card.classList.remove("rewards-max-br-highlight");
    }
    await sleepMs(3000);
    await verifyAndRetry("more", "as Mais atividades", findMoreActivityCard);
    workingHere = false;
    chrome.runtime.sendMessage({ type: "ACTIVITIES_DONE", done }).catch(() => {});
  }

  async function checkDailySetFocus() {
    let focus;
    try {
      focus = (await chrome.storage.session.get("dailySetFocus")).dailySetFocus;
    } catch { return; }
    if (!focus || Date.now() - focus.at > 2 * 60 * 1000) return;
    // Só age na página certa (a aba pode estar no /dashboard enquanto o SW a leva para o /earn)
    const wantsEarn = focus.section === "more";
    if (wantsEarn !== location.pathname.startsWith("/earn")) return;
    await chrome.storage.session.remove("dailySetFocus");
    if (wantsEarn) await focusMoreActivityCard(focus.title);
    else await focusDailySetCard(focus.title);
  }

  const sleepMs = ms => new Promise(r => setTimeout(r, ms));

  if (isRewardsDashboard) {
    checkDailySetFocus();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "session" && changes.dailySetFocus?.newValue) checkDailySetFocus();
    });

    // Depois que o usuário clica num cartão do Daily Set, sincroniza algumas vezes:
    // quiz só conta quando termina de responder (pode levar minutos) — 20/90 s não bastava.
    document.addEventListener("click", (e) => {
      if (autoClicking) return;
      const a = e.target.closest?.("a[href]");
      if (!a) return;
      const isDailySet = /bing\.com\/search/.test(a.href) && /DailySet|dset|ML2X/i.test(a.href);
      const isMore = !!a.closest("#moreactivities");
      if (!isDailySet && !isMore) return;
      const what = isMore ? "Mais atividades" : "Daily Set";
      for (const s of [20, 90, 180, 360]) {
        setTimeout(() => syncDashboard(`${s}s depois do clique em ${what}`), s * 1000);
      }
    }, true);

    // Voltou para a aba do Rewards (ex.: depois de responder o quiz no Bing) → sincroniza
    let lastVisibleSync = 0;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastVisibleSync < 30000) return;
      lastVisibleSync = Date.now();
      setTimeout(() => syncDashboard("voltou para a aba do Rewards"), 1500 + Math.random() * 1500);
    });
  }

  if (isRewardsDashboard) {
    autoActivitiesTick();
    // Pequena espera aleatória: deixa a página terminar de carregar como um usuário normal.
    const wait = 1500 + Math.random() * 2500;
    setTimeout(() => syncDashboard("carregamento da página"), wait);
  }

  // ======================
  // Buscas automáticas (só age na aba que o service worker abriu para isso)
  // ======================
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rnd = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  // ⚠️ Seletores do Bing — conferir e registrar no CLAUDE.md seção 5
  const SEARCH_BOX_SELECTORS = ["#sb_form_q", "textarea[name='q']", "input[name='q']"];
  const findSearchBox = () => SEARCH_BOX_SELECTORS.map(s => document.querySelector(s)).find(Boolean) || null;

  /** "Lê" a página: rola para baixo e para cima algumas vezes durante o tempo de espera */
  async function humanBrowse(totalMs) {
    const end = Date.now() + totalMs;
    while (Date.now() < end) {
      const chunk = Math.min(rnd(1500, 4000), end - Date.now());
      await sleep(chunk);
      if (isBingSearch && Math.random() < 0.6) {
        window.scrollBy({ top: rnd(-150, 450), behavior: "smooth" });
      }
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
    await sleep(rnd(400, 900));
  }

  /** Digita letra por letra, como uma pessoa, e envia a busca */
  async function typeAndSearch(term) {
    const fallbackUrl = `https://www.bing.com/search?q=${encodeURIComponent(term)}&form=QBLH`;
    const box = findSearchBox();
    if (!box) {
      log("Caixa de busca não encontrada — usando URL direta");
      navTo(fallbackUrl);
      return;
    }

    box.focus();
    box.click();
    await sleep(rnd(300, 700));

    // Apaga o texto anterior
    box.value = "";
    box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
    await sleep(rnd(200, 500));

    for (const ch of term) {
      box.value += ch;
      box.dispatchEvent(new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" }));
      // Ritmo de digitação irregular, com pausas ocasionais "pensando"
      await sleep(Math.random() < 0.08 ? rnd(350, 800) : rnd(60, 200));
    }
    await sleep(rnd(500, 1300));

    const form = box.form || document.querySelector("#sb_form");
    // Se em 10 s a página não mudou, navega pela URL (não deixa a sessão travada)
    setTimeout(() => navTo(fallbackUrl), 10000);
    ourNav = true;
    if (form?.requestSubmit) form.requestSubmit();
    else if (form) form.submit();
    else navTo(fallbackUrl);
  }

  async function searchTick() {
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: "SEARCH_TICK" });
    } catch {
      return; // extensão recarregada/indisponível
    }
    if (res?.action !== "search") return;
    workingHere = true;
    log(`Próxima busca: "${res.term}" em ${Math.round(res.delayMs / 1000)} s`);
    await humanBrowse(res.delayMs);
    await typeAndSearch(res.term);
  }

  // ======================
  // Quiz do Daily Set (só nas abas que o SW abriu para o Daily Set automático)
  // ======================
  // ✅ 2026-12-04 (quiz "Matrix" na conta do usuário, Chrome): o quiz é um cartão .btq_card na busca do Bing.
  //   pergunta: .btq_card.btq_quesP com opções .btq_opt a[href] (cada resposta é um link → nova página)
  //   resposta: .btq_card.btq_ansP (.btq_ansItem btq_correct/btq_wrong) + "Avançar" .btq_nxtQues button
  //             (a próxima pergunta já vem escondida com .btq_hideCompulsary e aparece no clique)
  //   última:   "Exibir resultado" .btq_viewRes a[href] → .btq_card.btq_sumP ("Você acertou 2 de 3")
  //   Cliques de script funcionam (resposta errada também avança). Foot mostra "1/3".
  async function autoQuizTick() {
    let res;
    try { res = await chrome.runtime.sendMessage({ type: "QUIZ_TICK" }); } catch { return; }
    if (res?.action !== "quiz") return;
    const finish = (result, quiz) => chrome.runtime.sendMessage({ type: "QUIZ_DONE", result, quiz }).catch(() => {});
    await sleep(rnd(2500, 5000));                       // "lendo" a página
    let sawQuiz = false;
    for (let step = 0; step < 15; step++) {
      const cards = [...document.querySelectorAll(".btq_card")].filter(c => !c.classList.contains("btq_hideCompulsary"));
      const card = cards[cards.length - 1];
      if (!card) {
        if (step < 4) { await sleep(1500); continue; }
        return finish(sawQuiz ? "quiz sumiu da página" : "não é quiz (só visitou)", sawQuiz);
      }
      sawQuiz = true;
      if (card.classList.contains("btq_sumP")) return finish(`quiz terminado: ${card.innerText.replace(/\s+/g, " ").slice(0, 80)}`, true);
      const opts = [...card.querySelectorAll(".btq_opt a[href]")];
      if (card.classList.contains("btq_quesP") && opts.length) {
        await sleep(rnd(4000, 9000));                   // "pensando" na resposta
        opts[rnd(0, opts.length - 1)].click();          // navega para a página da resposta
        return;
      }
      const result = card.querySelector(".btq_viewRes a[href]");
      if (result) { await sleep(rnd(2500, 5000)); result.click(); return; }
      const next = card.querySelector(".btq_nxtQues button");
      if (next) { await sleep(rnd(3000, 6000)); next.click(); await sleep(1500); continue; }
      await sleep(1500);
    }
    finish("quiz: formato desconhecido", sawQuiz);
  }

  if (isBing) {
    searchTick();
    autoQuizTick();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    // Edge: o SW pede o painel de Rewards do Bing (mesma origem do bing.com, com os cookies do usuário)
    if (message?.type === "REQUEST_FLYOUT" && isBing) {
      fetch("/rewards/panelflyout?partnerId=BrowserExtensions", { credentials: "include", cache: "no-store" })
        .then(r => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then(html => sendResponse({ html }))
        .catch(err => sendResponse({ error: `Não consegui ler o painel do Bing (${err.message}).` }));
      return true;
    }
    if (message?.type === "REQUEST_SYNC" && isRewardsDashboard) {
      syncDashboard("pedido do popup").then(sendResponse);
      return true;
    }
    return false;
  });
})();
