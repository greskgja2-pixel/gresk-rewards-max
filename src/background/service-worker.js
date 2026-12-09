/**
 * Service Worker principal – Gresk Rewards MAX
 * - Inicialização e alarms
 * - Sincronização com o dashboard oficial (via content script)
 * - Mensagens do popup / content
 */

import {
  getData, getSettings, resetDailyTasksIfNeeded,
  applyDashboardSnapshot, setSyncError, withActivityToday, setData, setSettings, updateData
} from "../utils/storage.js";
import { sendNotification, log, rewardsDateKey, randomInt, todayString } from "../utils/helpers.js";
import { generateDailySearches } from "../utils/search-engine.js";
import { parseRewards, parsePanelFlyout, extractFlight } from "../utils/dashboard-parser.js";
import { runSpeedTest } from "../utils/speedtest.js";
import { checkForUpdate, getUpdateInfo, openUpdatePage, registerUpdateNotificationClick } from "../utils/updater.js";
import { URLS, LEVEL_LIMITS, LEVELS, UPDATE, CREATOR_LINKS, hasDonationOption, BROWSE_SITES, BROWSE_MINUTES } from "../utils/constants.js";

const SYNC_TAB_KEY = "syncTabId";      // em chrome.storage.session (o SW pode ser descarregado)
const SYNC_TIMEOUT_MS = 45_000;
const LOGIN_PENDING_KEY = "loginPending"; // em chrome.storage.session
const LOGIN_PAGE = chrome.runtime.getURL("src/login/login.html");
const NOT_LOGGED_MSG = "Você não está logado na conta Microsoft.";

// ✅ 2026-12-03: o Edge NÃO deixa extensões rodarem no rewards.bing.com ("The extensions gallery cannot be
// scripted"). Lá a sincronização usa o painel de Rewards do www.bing.com (panelflyout) — erro 30 no CLAUDE.md.
const IS_EDGE = !!navigator.userAgentData?.brands?.some(b => /Edge/i.test(b.brand));
const FLYOUT_URL = "https://www.bing.com/rewards/panelflyout?partnerId=BrowserExtensions";

// A barra (content script) precisa ler a sessão de buscas em chrome.storage.session
chrome.storage.session.setAccessLevel?.({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" }).catch(() => {});

// ======================
// Alarms
// ======================
function nextTimeAtHour(hour) {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return d.getTime();
}

async function scheduleAlarms() {
  const settings = await getSettings();
  await chrome.alarms.clear("dailyReminder");
  chrome.alarms.create("dailyReminder", {
    when: nextTimeAtHour(settings.dailyReminderHour ?? 9),
    periodInMinutes: 60 * 24
  });
  chrome.alarms.create("checkProgress", { periodInMinutes: 60 });
  chrome.alarms.create("checkUpdate", { delayInMinutes: 1, periodInMinutes: UPDATE.checkEveryMinutes });
}

chrome.runtime.onInstalled.addListener(async (details) => {
  log("Extensão instalada/atualizada:", details.reason);
  await resetDailyTasksIfNeeded();
  await scheduleAlarms();
  // Depois de instalar/atualizar (inclui "recarregar"): confere logo a versão, para limpar o selo NEW
  checkForUpdate({ notify: details.reason === "install" ? false : true }).catch(() => {});
  // 1.1.2: o ✕ "esconder até amanhã" saiu da barra — limpa o estado antigo para ela voltar a aparecer
  chrome.storage.local.remove("overlayHiddenDate").catch(() => {});

  // Edge: ao recarregar/atualizar, sincroniza logo pelo novo caminho (painel do Bing), sem esperar o usuário
  if (details.reason === "update" && IS_EDGE) {
    syncNow().catch(err => log("Sync após atualizar (Edge) falhou:", err));
  }

  if (details.reason === "install") {
    sendNotification(
      "Gresk Rewards MAX instalado!",
      "Vou ler seus pontos agora. Se precisar, abro a tela de login."
    );
    // Primeira sincronização automática; se estiver deslogado, abre a tela de login
    syncNow().catch(err => log("Sync inicial falhou:", err));
  }
});

chrome.runtime.onStartup.addListener(async () => {
  log("Navegador iniciado – Gresk Rewards MAX ativo");
  await resetDailyTasksIfNeeded();
  // Pedido do usuário 2026-12-09: com o modo automático ligado, faz as tarefas sozinho ao abrir o navegador.
  // Espera 1–2 min (a internet e as abas do usuário abrindo) e o resto vem pelo alarm (o SW pode dormir).
  await scheduleAutoStart();
  await scheduleAlarms();
  checkForUpdate().catch(err => log("Checagem de atualização falhou:", err));
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  log("Alarm disparado:", alarm.name);
  await resetDailyTasksIfNeeded();

  if (alarm.name === "checkUpdate") {
    checkForUpdate().catch(err => log("Checagem de atualização falhou:", err));
  }

  if (alarm.name === BROWSE_ALARM) await finishBrowse("done");
  if (alarm.name === AUTOSTART_ALARM) autoStartTasks().catch(err => log("Início automático falhou:", err));

  if (alarm.name === "dailyReminder") {
    const settings = await getSettings();
    if (settings.notifications) {
      sendNotification("Hora de farmar Rewards!", "Abra o popup e veja o que falta hoje.");
    }
  }
});

// Configurações mudaram (ex.: horário do lembrete) → reagendar
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) scheduleAlarms();
});

// ======================
// Sincronização com o dashboard
// ======================
async function closeSyncTabIfMatches(tabId) {
  const { [SYNC_TAB_KEY]: syncTabId } = await chrome.storage.session.get(SYNC_TAB_KEY);
  if (syncTabId != null && syncTabId === tabId) {
    await chrome.storage.session.remove(SYNC_TAB_KEY);
    chrome.tabs.remove(tabId).catch(() => {});
  }
}

/**
 * Abre a tela "Fazer login" da extensão.
 * Se tabId for a aba de sync em segundo plano, reaproveita ela; nunca sequestra abas do usuário.
 */
async function openLoginPage(tabId = null) {
  if (tabId != null) {
    try {
      await chrome.tabs.update(tabId, { url: LOGIN_PAGE, active: true });
      return;
    } catch { /* aba fechada — cai para criar outra */ }
  }
  const [existing] = await chrome.tabs.query({ url: LOGIN_PAGE });
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
  } else {
    await chrome.tabs.create({ url: LOGIN_PAGE, active: true });
  }
}

function broadcastUpdate() {
  // Popup pode estar fechado — ignorar erro de "sem receptor"
  chrome.runtime.sendMessage({ type: "DATA_UPDATED" }).catch(() => {});
}

async function handleDashboardFlight(flights, tabId) {
  const result = parseRewards(flights || {}, rewardsDateKey());
  const res = await handleParsed(result, tabId);
  if (result.ok) await updateData({ syncVia: "rewards" });
  return res;
}

/** Resultado do parser (dashboard ou panelflyout) → grava, avisa login feito, fecha aba de sync. */
async function handleParsed(result, tabId) {
  if (result.loggedOut) {
    return handlers.DASHBOARD_SYNC_ERROR({ error: NOT_LOGGED_MSG, needsLogin: true }, { tab: { id: tabId } });
  }

  // Guarda só a ESTRUTURA (nomes de chaves) + avisos, para aprender o formato real
  await chrome.storage.local.set({
    debugDashboard: { at: new Date().toISOString(), ok: result.ok, warnings: result.warnings, shape: result.shape }
  });
  if (result.warnings.length) log("Avisos do parser:", result.warnings);

  if (result.ok) {
    const before = await getData();
    const { [LOGIN_PENDING_KEY]: loginPending } = await chrome.storage.session.get(LOGIN_PENDING_KEY);
    let snapshot = result.snapshot;
    if (snapshot.source === "panelflyout") {
      // O painel do Bing não traz nível, séries nem bônus: mantém o que já tínhamos
      const keep = ["levelProgress", "levelTarget", "streaks", "pointsToClaim", "levelUp", "monthlyBonuses", "stampBonus", "monthEarned"];
      snapshot = { ...Object.fromEntries(keep.map(k => [k, before[k]])), ...snapshot };
    }
    const snap = await applyDashboardSnapshot(snapshot);
    if (before.needsLogin || loginPending) {
      await chrome.storage.session.remove(LOGIN_PENDING_KEY);
      sendNotification("Login feito! ✅", `Pontos sincronizados: ${snap.totalPoints.toLocaleString("pt-BR")} de saldo.`);
    }
  } else {
    await setSyncError("Formato do dashboard não reconhecido: " + result.warnings.join("; "));
  }

  await closeSyncTabIfMatches(tabId);
  broadcastUpdate();
  return { success: result.ok, warnings: result.warnings };
}

async function syncNow() {
  // 1) Se já existe uma aba do dashboard aberta, pede para ela sincronizar
  const tabs = await chrome.tabs.query({ url: ["https://rewards.bing.com/*", "https://rewards.microsoft.com/*"] });
  for (const tab of tabs) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: "REQUEST_SYNC" });
      if (res) return { success: !!res.success, error: res.error, via: "aba existente" };
    } catch {
      // aba sem content script (ex.: aberta antes de instalar a extensão) — tenta a próxima
    }
  }

  // No Edge o rewards.bing.com não aceita extensões: lê pelo painel do Bing
  if (IS_EDGE) return syncViaFlyout();

  // 2) Senão, abre o dashboard em segundo plano; o content script sincroniza e a aba é fechada
  const tab = await chrome.tabs.create({ url: URLS.REWARDS_DASHBOARD, active: false });
  await chrome.storage.session.set({ [SYNC_TAB_KEY]: tab.id });
  setTimeout(async () => {
    const { [SYNC_TAB_KEY]: pending } = await chrome.storage.session.get(SYNC_TAB_KEY);
    if (pending === tab.id) {
      // Sem resposta: quase sempre a aba foi redirecionada para login.live.com (onde não rodamos)
      await setSyncError(NOT_LOGGED_MSG, true);
      await chrome.storage.session.remove(SYNC_TAB_KEY);
      await openLoginPage(tab.id);
      broadcastUpdate();
    }
  }, SYNC_TIMEOUT_MS);

  return { success: true, pending: true, via: "aba em segundo plano" };
}


/**
 * Sincronização pelo painel de Rewards do www.bing.com (usada no Edge).
 * 1) fetch direto do SW (rápido, se o navegador mandar os cookies); 2) senão, pede a uma aba do Bing
 * (aberta ou nova, em segundo plano) para buscar na mesma origem — ✅ testado no Edge do usuário.
 */
async function syncViaFlyout() {
  // 0) Tenta o Rewards completo direto do SW (⚠️ não sabemos se o Edge libera a rede da extensão para o
  //    rewards.bing.com e manda os cookies). Se der, vêm todas as missões; se não, cai no painel do Bing (resumido).
  try {
    const page = async p => {
      const r = await fetch(URLS.REWARDS_DASHBOARD + p, { credentials: "include", cache: "no-store" });
      return r.ok ? extractFlight(await r.text()) : "";
    };
    const dashboard = await page("dashboard");
    if (/"balance":\d+/.test(dashboard)) {
      const earn = await page("earn").catch(() => "");
      const result = parseRewards({ dashboard, earn }, rewardsDateKey());
      if (result.ok) {
        await handleParsed(result, null);
        await updateData({ syncVia: "rewards" });
        log("Edge: Rewards completo lido direto pelo service worker");
        return { success: true, via: "Rewards (direto)" };
      }
    }
  } catch (err) {
    log("Edge: Rewards direto falhou:", err.message);
  }

  try {
    const res = await fetch(FLYOUT_URL, { credentials: "include", cache: "no-store" });
    if (res.ok) {
      const result = parsePanelFlyout(await res.text());
      if (result.ok) {
        await handleParsed(result, null);
        await updateData({ syncVia: "bing" });
        return { success: true, via: "painel do Bing (direto)" };
      }
    }
  } catch (err) {
    log("panelflyout direto falhou:", err.message);
  }

  const askTab = async (tabId) => {
    try { return await chrome.tabs.sendMessage(tabId, { type: "REQUEST_FLYOUT" }); } catch { return null; }
  };
  const finish = async (res, tabId) => {
    if (res?.html) {
      const result = parsePanelFlyout(res.html);
      await handleParsed(result, tabId);
      if (result.ok) await updateData({ syncVia: "bing" });
      return { success: !(await getData()).needsLogin, via: "painel do Bing" };
    }
    await setSyncError(res?.error || "Não consegui ler seus pontos pelo Bing.");
    broadcastUpdate();
    return { success: false, error: res?.error || "Não consegui ler seus pontos pelo Bing." };
  };

  for (const tab of await chrome.tabs.query({ url: ["https://www.bing.com/*", "https://bing.com/*"] })) {
    const res = await askTab(tab.id);
    if (res) return finish(res, null);
  }

  const tab = await chrome.tabs.create({ url: URLS.BING, active: false });
  try {
    for (let i = 0; i < 30; i++) {               // espera o content script do Bing carregar (até ~30 s)
      await new Promise(r => setTimeout(r, 1000));
      const res = await askTab(tab.id);
      if (res) return await finish(res, null);
    }
    return finish({ error: "O Bing não respondeu. Tente de novo." }, null);
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// No Edge o content script não roda no Rewards: quando a aba de login chega ao painel, sincroniza pelo Bing
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (!IS_EDGE || info.status !== "complete" || !/^https:\/\/rewards\.bing\.com\/(dashboard|$)/.test(tab.url || "")) return;
  const { loginTabId } = await chrome.storage.session.get("loginTabId");
  if (loginTabId !== tabId) return;
  await chrome.storage.session.remove("loginTabId");
  syncNow().catch(err => log("Sync após login (Edge) falhou:", err));
});

// ======================
// Sincronizar antes de trabalhar (pedido do usuário 2026-12-09: "antes de fazer, sincronizar pra ver o que já
// foi feito e não perder tempo refazendo"). Espera o resultado novo; se não der, não começa.
// ======================
const FRESH_MS = 2 * 60 * 1000;           // sync de menos de 2 min atrás vale
const PREP_KEY = "autoPrep";              // chrome.storage.session { at, text } → a barra mostra "Sincronizando…"
const AUTOSTART_ALARM = "autoStart";

async function syncBeforeWork() {
  const before = await getData();
  if (before.lastSync && !before.syncError && !before.needsLogin && Date.now() - Date.parse(before.lastSync) < FRESH_MS) {
    return { ok: true, data: await resetDailyTasksIfNeeded() };
  }
  await chrome.storage.session.set({ [PREP_KEY]: { at: Date.now(), text: "Sincronizando para ver o que já foi feito…" } });
  broadcastUpdate();
  try {
    const res = await syncNow().catch(err => ({ success: false, error: err.message }));
    let data = await getData();
    if (res?.pending) {
      // Chrome: o content script da aba do Rewards sincroniza; esperamos o lastSync mudar (até 50 s).
      // Cada leitura do storage é uma chamada de API e mantém o SW acordado.
      const t0 = Date.now();
      while (Date.now() - t0 < 50_000) {
        await new Promise(r => setTimeout(r, 2000));
        data = await getData();
        if (data.lastSync !== before.lastSync || data.needsLogin || (data.syncError && data.syncError !== before.syncError)) break;
      }
    }
    const ok = !!data.lastSync && data.lastSync !== before.lastSync && !data.needsLogin;
    log(ok ? "Sincronizado antes de trabalhar" : "Não deu para sincronizar antes de trabalhar");
    return { ok, needsLogin: !!data.needsLogin, data: await resetDailyTasksIfNeeded() };
  } finally {
    await chrome.storage.session.remove(PREP_KEY);
    broadcastUpdate();
  }
}

const SYNC_FAIL_MSG = "Não consegui ver no Rewards o que já foi feito (sincronização falhou). Tente de novo daqui a pouco.";

/** Ao abrir o navegador: pesquisas + Daily Set + Mais atividades + reivindicar (Chrome) e, no Edge, depois das pesquisas, 30 min de navegação. */
async function autoStartTasks() {
  const settings = await getSettings();
  if (!settings.autoSearch || settings.autoStart === false) return;
  const [s, b, j] = [await getSession(), await getBrowse(), await getActivitiesJob()];
  if (s?.status === "running" || (b?.status === "running" && Date.now() < b.endsAt) || j?.status === "running") return;
  // Não repete se já rodou há pouco (onStartup e a 1ª janela podem disparar juntos)
  const { lastAutoRun } = await chrome.storage.local.get("lastAutoRun");
  if (lastAutoRun && lastAutoRun.result !== "waiting" && Date.now() - lastAutoRun.at < 20 * 60 * 1000) return;
  log("Início automático ao abrir o navegador");
  // O resultado fica salvo e aparece na barra por 15 min (a notificação do Windows passa despercebida — 2026-12-09)
  const record = (result, text) => chrome.storage.local.set({ lastAutoRun: { at: Date.now(), result, text } });
  const LEFT = IS_EDGE ? "Daily Set, Mais atividades e Reivindicar ficam com a extensão do Chrome."
    : "Navegar no Edge fica com a extensão do Edge; App Bing no celular; Xbox à mão.";
  await record("syncing", "Sincronizando para ver o que já foi feito…");
  if (IS_EDGE) await chrome.storage.session.set({ autoChain: "browse" });
  const res = await startSearchSession();
  if (!res.success) {
    await chrome.storage.session.remove("autoChain");
    const msg = res.needsOptIn ? "O modo automático está desligado." : (res.error || SYNC_FAIL_MSG);
    await record("error", msg);
    if (!res.needsOptIn) sendNotification("Gresk Rewards MAX", msg);
    return;
  }
  let started = res.started || (await getActivitiesJob())?.status === "running";
  if (IS_EDGE && !res.started) started = (await maybeStartBrowse()) || started;
  if (started) {
    await record("started", "Fazendo as tarefas que faltavam");
    sendNotification("🤖 Fazendo as tarefas de hoje", "Já conferi o que estava feito. Não feche o navegador até eu avisar que terminei.");
  } else {
    await record("uptodate", `Tudo que dá para fazer sozinho aqui já está feito. ${LEFT}`);
    sendNotification("Tudo em dia ✅", `Conferi no Rewards: tudo que dá para fazer sozinho aqui já está feito. ${LEFT}`);
  }
}

// Chrome/Edge podem continuar abertos em segundo plano depois de fechar a janela: aí o onStartup não dispara.
// Por isso também conta como "abriu o navegador" quando aparece a 1ª janela normal (2026-12-09).
chrome.windows?.onCreated.addListener(async (win) => {
  if (win.type !== "normal") return;
  const wins = await chrome.windows.getAll({ windowTypes: ["normal"] }).catch(() => []);
  if (wins.length !== 1) return;
  await scheduleAutoStart();
});

/** Agenda o início automático (1–2 min) e já avisa na barra com contagem regressiva (pedido do usuário 2026-12-09:
 *  "preciso que avisem o que estão fazendo pra eu não achar que está travada"). */
async function scheduleAutoStart() {
  const st = await getSettings();
  if (!st.autoSearch || st.autoStart === false) return;
  const { lastAutoRun } = await chrome.storage.local.get("lastAutoRun");
  if (lastAutoRun?.result === "waiting" && Date.now() < lastAutoRun.startsAt + 60 * 1000) return;   // já agendado
  if (lastAutoRun && lastAutoRun.result !== "waiting" && Date.now() - lastAutoRun.at < 20 * 60 * 1000) return;
  const delayMs = (1 + Math.random()) * 60 * 1000;
  chrome.alarms.create(AUTOSTART_ALARM, { when: Date.now() + delayMs });
  await chrome.storage.local.set({ lastAutoRun: { at: Date.now(), result: "waiting", startsAt: Date.now() + delayMs,
    text: "Antes de tudo vou sincronizar com o Rewards para ver o que já foi feito" } });
}

/** Edge: navega 30 min se a série do Edge de hoje ainda não está feita (e se já não navegou hoje). */
async function maybeStartBrowse() {
  await chrome.storage.session.remove("autoChain");
  if (!IS_EDGE) return false;
  const data = await getData();
  const e = data.syncVia === "rewards" ? data.streaks?.edge : null;   // só confia nos minutos se vieram do Rewards completo
  if (e && (e.todayDone || e.done >= e.total)) { log("Edge: 30 min de hoje já feitos"); return false; }
  const { browseDoneDay } = await chrome.storage.local.get("browseDoneDay");
  if (browseDoneDay === rewardsDateKey()) { log("Edge: já naveguei 30 min hoje"); return false; }
  await startBrowse();
  sendNotification("🌐 Navegando 30 min no Edge", "Deixe a aba que eu abri na frente. Não feche o navegador até o temporizador acabar.");
  return true;
}

// ======================
// Sessão de buscas automáticas
// ======================
// A aba do Bing "puxa" o próximo termo (SEARCH_TICK) a cada carregamento de página.
// Assim o loop não depende do service worker ficar vivo entre uma busca e outra.
const SESSION_KEY = "searchSession";        // chrome.storage.session
const RECENT_TERMS_KEY = "recentSearchTerms"; // chrome.storage.local: [{ t, d }]

async function getSession() {
  const { [SESSION_KEY]: s } = await chrome.storage.session.get(SESSION_KEY);
  return s || null;
}

async function saveSession(s) {
  await chrome.storage.session.set({ [SESSION_KEY]: s });
  broadcastUpdate();
}

async function rememberTerm(term) {
  const { [RECENT_TERMS_KEY]: list = [] } = await chrome.storage.local.get(RECENT_TERMS_KEY);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 7);
  const minDate = cutoff.toISOString().slice(0, 10);
  const kept = list.filter(x => x.d >= minDate).slice(-200);
  kept.push({ t: term, d: todayString() });
  await chrome.storage.local.set({ [RECENT_TERMS_KEY]: kept });
}

/** Quantas buscas faltam hoje, com base no último sync (ou no limite do nível se nunca sincronizou). */
function searchesRemaining(data) {
  const limits = LEVEL_LIMITS[data.level] || LEVEL_LIMITS[LEVELS.MEMBRO];
  const sp = data.searchProgress || {};
  if (data.lastSync && sp.max > 0) {
    return Math.max(0, Math.ceil((sp.max - sp.current) / limits.pointsPerSearch));
  }
  return limits.searchesPerDay;
}

async function startSearchSession() {
  const current = await getSession();
  if (current?.status === "running") {
    return { success: true, message: `Buscas já em andamento (${current.index}/${current.total}).` };
  }

  const settings = await getSettings();
  if (!settings.autoSearch) {
    // Reinstalar apaga as configurações e a busca automática volta a ficar desligada (erro 29 no CLAUDE.md).
    return { success: false, needsOptIn: true, error: "A busca automática está desligada." };
  }

  // Sincroniza antes, para não refazer o que já foi feito (pedido do usuário 2026-12-09)
  const prep = await syncBeforeWork();
  const data = prep.data;
  if (data.needsLogin) {
    await openLoginPage();
    return { success: false, error: "Faça login primeiro." };
  }
  if (!prep.ok) return { success: false, error: SYNC_FAIL_MSG };

  if (!settings.autoSearch) {
    // Reinstalar apaga as configurações e a busca automática volta a ficar desligada (erro 29 no CLAUDE.md).
    // Antes só abria o Bing calado e parecia que o botão tinha quebrado: agora o popup/barra perguntam.
    return { success: false, needsOptIn: true, error: "A busca automática está desligada." };
  }

  // Modo automático também faz as "Mais atividades" pendentes (pedido do usuário 2026-12-03)
  const acts = await startActivities(data).catch(err => { log("Atividades falharam:", err); return 0; });
  const actsMsg = acts ? ` e ${acts} atividade${acts === 1 ? "" : "s"}` : "";

  const count = searchesRemaining(data);
  if (count === 0) {
    return { success: true, message: acts
      ? `Pesquisas de hoje já completas ✅. Fazendo ${acts} atividade${acts === 1 ? "" : "s"} em segundo plano...`
      : "As pesquisas de hoje já estão completas! ✅" };
  }

  const { [RECENT_TERMS_KEY]: recent = [] } = await chrome.storage.local.get(RECENT_TERMS_KEY);
  const terms = generateDailySearches(count, recent.map(x => x.t));

  const tab = await chrome.tabs.create({ url: URLS.BING, active: true });
  await saveSession({
    tabId: tab.id, terms, index: 0, total: terms.length,
    status: "running", startedAt: new Date().toISOString()
  });
  log(`Sessão de buscas iniciada: ${terms.length} buscas`);
  return { success: true, started: true, message: `Iniciando ${terms.length} pesquisas${actsMsg}...` };
}

// ======================
// Mais atividades automáticas ("Continuar ganhando" do /earn)
// ======================
// ✅ 2026-12-03 (testado na conta do usuário): um .click() de script no cartão do /earn dispara o
// "POST /earn" (server action do Next.js) e o Rewards marca isCompleted: true na hora, mesmo sem abrir o Bing.
// Para parecer o clique de uma pessoa, depois do clique abrimos o destino (bing.com) numa aba de fundo e fechamos.
// A aba do /earn "puxa" a lista (ACTIVITIES_TICK), igual às buscas: não depende do SW ficar vivo.
// Daily Set (pedido do usuário 2026-12-04): a mesma aba começa no /dashboard, clica nos cartões pendentes do
// Daily Set e depois vai para o /earn. O destino de cada cartão do Daily Set abre numa aba de fundo marcada em
// QUIZ_KEY: se for quiz, o content do Bing responde sozinho (QUIZ_TICK / QUIZ_DONE).
// 1.4.3: também reivindica os pontos pendentes (claim) e informa o passo atual (phase/current) para a barra
// mostrar o progresso. updatedAt muda a cada passo: job sem notícia há ACT_STALE_MS = travado (é refeito).
const ACT_KEY = "autoActivities";   // chrome.storage.session { tabId, claim, daily, more, titles, total, done, phase, current, status, at, updatedAt }
const ACT_STALE_MS = 150 * 1000;
const QUIZ_KEY = "autoQuizTabs";    // chrome.storage.session { [tabId]: abertoEm }
const QUIZ_MAX_MS = 4 * 60 * 1000;
const ACT_MAX_MS = 10 * 60 * 1000;

async function getActivitiesJob() {
  const { [ACT_KEY]: job } = await chrome.storage.session.get(ACT_KEY);
  return job || null;
}

/**
 * Abre o Rewards em segundo plano para reivindicar os pontos pendentes e clicar no Daily Set e nas Mais
 * atividades. only: "claim" = só reivindicar. Retorna quantas tarefas vai fazer.
 */
async function startActivities(data, { only } = {}) {
  if (IS_EDGE) return 0;   // o Edge bloqueia extensões no rewards.bing.com: não dá para clicar nos cartões
  const claim = data.pointsToClaim?.points > 0 ? data.pointsToClaim.points : 0;
  const daily = only === "claim" ? [] : (data.dailySet?.items || []).filter(i => !i.complete && i.title).map(i => i.title);
  const more = only === "claim" ? [] : (data.moreActivities?.items || []).filter(i => !i.complete).map(i => i.title);
  const total = (claim ? 1 : 0) + daily.length + more.length;
  if (!total) return 0;
  const job = await getActivitiesJob();
  if (job?.status === "running") {
    if (Date.now() - (job.updatedAt || job.at) < ACT_STALE_MS) return job.total || job.titles.length;
    log("Atividades automáticas: job anterior travado, recomeçando");
    chrome.tabs.remove(job.tabId).catch(() => {});
  }
  const tab = await chrome.tabs.create({ url: URLS.REWARDS_DASHBOARD + (claim || daily.length ? "dashboard" : "earn"), active: false });
  const now = Date.now();
  await chrome.storage.session.set({ [ACT_KEY]: {
    tabId: tab.id, claim, claimed: 0, claimDone: !claim, daily, dailyAll: daily, more, titles: [...daily, ...more], total, done: 0,
    phase: claim ? "claim" : daily.length ? "daily" : "more", current: "Abrindo o Rewards em segundo plano…",
    status: "running", at: now, updatedAt: now
  } });
  log(`Atividades automáticas: ${claim ? `reivindicar ${claim} pts + ` : ""}${daily.length} do Daily Set + ${more.length} Mais atividades`);
  return total;
}

async function updateJob(patch) {
  const job = await getActivitiesJob();
  if (!job) return null;
  const next = { ...job, ...patch, updatedAt: Date.now() };
  await chrome.storage.session.set({ [ACT_KEY]: next });
  return next;
}

async function getQuizTabs() {
  const { [QUIZ_KEY]: tabs } = await chrome.storage.session.get(QUIZ_KEY);
  return tabs || {};
}

/** Fecha abas de quiz esquecidas (o content não respondeu, a página mudou de formato...). */
async function cleanupQuizTabs() {
  const tabs = await getQuizTabs();
  let changed = false;
  for (const [id, at] of Object.entries(tabs)) {
    if (Date.now() - at > QUIZ_MAX_MS) {
      chrome.tabs.remove(Number(id)).catch(() => {});
      delete tabs[id];
      changed = true;
    }
  }
  if (changed) await chrome.storage.session.set({ [QUIZ_KEY]: tabs });
}

async function closeQuizTab(tabId, delayMs) {
  const tabs = await getQuizTabs();
  delete tabs[tabId];
  await chrome.storage.session.set({ [QUIZ_KEY]: tabs });
  setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), delayMs);
}

async function finishActivities(job, done) {
  done = Math.max(done, job.done || 0);
  await chrome.storage.session.set({ [ACT_KEY]: { ...job, done, status: "done", phase: "done", current: "", finishedAt: Date.now(), updatedAt: Date.now() } });
  if (done > 0) {
    const parts = [];
    if (job.claimed) parts.push(`${job.claimed} pts reivindicados`);
    const acts = done - (job.claim ? 1 : 0);
    if (acts > 0) parts.push(`${acts} atividade(s) do Daily Set / Mais atividades`);
    sendNotification("Tudo feito! ✅", `${parts.join(" e ") || `${done} tarefa(s)`}. Conferindo os pontos...`);
  }
  setTimeout(() => chrome.tabs.remove(job.tabId).catch(() => {}), 2000);
  broadcastUpdate();
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const job = await getActivitiesJob();
  if (job?.status === "running" && job.tabId === tabId) {
    await chrome.storage.session.set({ [ACT_KEY]: { ...job, status: "stopped" } });
  }
});

async function finishSearchSession(session, status) {
  await saveSession({ ...session, status, finishedAt: new Date().toISOString() });
  if (status === "done") {
    sendNotification("Pesquisas concluídas! 🔎", `${session.total} pesquisas feitas. Conferindo seus pontos...`);
    // Fecha a aba do Bing depois de um tempinho e confere os pontos no dashboard
    setTimeout(() => chrome.tabs.remove(session.tabId).catch(() => {}), 4000);
    setTimeout(() => syncNow().catch(err => log("Sync pós-busca falhou:", err)), 6000);
    const { autoChain } = await chrome.storage.session.get("autoChain");
    if (autoChain === "browse") {
      await chrome.storage.local.set({ lastAutoRun: { at: Date.now(), result: "next", text: "Pesquisas feitas ✔ · conferindo no Rewards e já começo a navegar 30 min" } });
      setTimeout(() => maybeStartBrowse().catch(err => log("Navegação falhou:", err)), 9000);
    }
  } else {
    await chrome.storage.session.remove("autoChain");
  }
}

async function handleSearchTick(tabId) {
  const session = await getSession();
  if (!session || session.status !== "running" || session.tabId !== tabId) return { action: "none" };

  if (session.index >= session.terms.length) {
    await finishSearchSession(session, "done");
    return { action: "done" };
  }

  const settings = await getSettings();
  const term = session.terms[session.index];
  const isFirst = session.index === 0;
  // Primeira busca começa logo; as outras esperam o "tempo de leitura" configurado
  const delayMs = isFirst
    ? randomInt(2000, 4000)
    : randomInt(settings.delayMin * 1000, settings.delayMax * 1000);

  await saveSession({ ...session, index: session.index + 1 });
  await rememberTerm(term);
  log(`Busca ${session.index + 1}/${session.total}: "${term}" em ${Math.round(delayMs / 1000)}s`);
  return { action: "search", term, delayMs };
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const session = await getSession();
  if (session?.status === "running" && session.tabId === tabId) {
    log("Aba de buscas fechada pelo usuário — sessão parada");
    await finishSearchSession(session, "stopped");
  }
});

// ======================
// Modo navegação (pedido do usuário 2026-12-08): ~30 min em sites de games, para a série "Navegar no Edge"
// ======================
// Mesmo padrão das buscas: a aba "puxa" o que fazer (BROWSE_TICK) a cada página carregada; quem lê e rola a
// página é o overlay.js (ele já roda nesses sites). O fim vem de um alarm (o SW pode dormir no meio).
// ⚠️ Os minutos quem mede é o próprio Edge; rolagem de script pode não contar (ver CLAUDE.md).
const BROWSE_KEY = "browseSession";   // chrome.storage.session { tabId, startedAt, endsAt, minutes, status, site, pages, finishedAt }
const BROWSE_ALARM = "browseEnd";

async function getBrowse() {
  const { [BROWSE_KEY]: b } = await chrome.storage.session.get(BROWSE_KEY);
  return b || null;
}

function pickSite(except) {
  const host = u => { try { return new URL(u).hostname; } catch { return ""; } };
  const pool = BROWSE_SITES.filter(u => host(u) !== except);
  return pool[randomInt(0, pool.length - 1)];
}

async function startBrowse(minutes = BROWSE_MINUTES) {
  const cur = await getBrowse();
  if (cur?.status === "running" && Date.now() < cur.endsAt) return { success: true, message: "Já estou navegando." };
  const url = pickSite();
  const tab = await chrome.tabs.create({ url, active: true });
  const now = Date.now();
  await chrome.storage.session.set({ [BROWSE_KEY]: {
    tabId: tab.id, startedAt: now, endsAt: now + minutes * 60_000, minutes,
    status: "running", site: new URL(url).hostname, pages: 0
  } });
  await chrome.alarms.create(BROWSE_ALARM, { when: now + minutes * 60_000 });
  broadcastUpdate();
  log(`Modo navegação: ${minutes} min, começando em ${url}`);
  return { success: true, message: `Navegando por ${minutes} min…` };
}

async function finishBrowse(status) {
  const b = await getBrowse();
  if (!b || b.status !== "running") return;
  await chrome.storage.session.set({ [BROWSE_KEY]: { ...b, status, finishedAt: Date.now() } });
  chrome.alarms.clear(BROWSE_ALARM).catch(() => {});
  broadcastUpdate();
  if (status === "done") {
    await chrome.storage.local.set({ browseDoneDay: rewardsDateKey() });
    const settings = await getSettings();
    if (settings.notifications !== false) {
      sendNotification("Navegação concluída! 🎮", `${b.minutes} minutos em ${b.pages} página${b.pages === 1 ? "" : "s"}. Confira os minutos do Edge no Rewards (podem demorar a aparecer).`);
    }
    syncNow().catch(() => {});
  }
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const b = await getBrowse();
  if (b?.status === "running" && b.tabId === tabId) await finishBrowse("stopped");
});

// ======================
// Mensagens
// ======================
const handlers = {
  async START_BROWSE(message) {
    const prep = await syncBeforeWork();
    if (prep.data.needsLogin) return { success: false, error: "Faça login primeiro." };
    const e = prep.ok && prep.data.syncVia === "rewards" ? prep.data.streaks?.edge : null;
    if (e && (e.todayDone || e.done >= e.total)) return { success: true, already: true, message: "Os 30 min do Edge de hoje já estão feitos ✅" };
    return startBrowse(message.minutes);
  },

  async STOP_BROWSE() { await finishBrowse("stopped"); return { success: true }; },

  /** Overlay da aba de navegação pergunta o que fazer ao carregar cada página. */
  async BROWSE_TICK(_message, sender) {
    const b = await getBrowse();
    if (!b || b.status !== "running" || b.tabId !== sender.tab?.id) return { action: "none" };
    if (Date.now() >= b.endsAt) { await finishBrowse("done"); return { action: "none" }; }
    let host = "";
    try { host = new URL(sender.tab.url || sender.url).hostname; } catch { /* sem url */ }
    await chrome.storage.session.set({ [BROWSE_KEY]: { ...b, site: host || b.site, pages: b.pages + 1 } });
    return {
      action: "read",
      endsAt: b.endsAt,
      pageMs: randomInt(150, 300) * 1000,     // 2,5–5 min por página
      nextUrl: pickSite(host)                 // outro site, se não achar uma notícia neste
    };
  },

  async GET_DATA() {
    const data = await resetDailyTasksIfNeeded();
    const settings = await getSettings();
    const searchSession = await getSession();
    const update = await getUpdateInfo();
    return { success: true, data, settings, searchSession, update };
  },

  async GET_SETTINGS() {
    return { success: true, settings: await getSettings() };
  },

  async SYNC_NOW() {
    return syncNow();
  },

  async DASHBOARD_FLIGHT(message, sender) {
    return handleDashboardFlight(message.flights, sender.tab?.id);
  },

  async DASHBOARD_SYNC_ERROR(message, sender) {
    const tabId = sender.tab?.id;
    const { [SYNC_TAB_KEY]: syncTabId } = await chrome.storage.session.get(SYNC_TAB_KEY);
    const isOurTab = syncTabId != null && syncTabId === tabId;

    if (message.needsLogin) {
      await setSyncError(NOT_LOGGED_MSG, true);
      if (isOurTab) {
        // Aba de sync em segundo plano caiu no login → vira a tela "Fazer login"
        await chrome.storage.session.remove(SYNC_TAB_KEY);
        await openLoginPage(tabId);
      }
      // Aba aberta pelo próprio usuário: ele já está vendo a página da Microsoft, não mexemos nela
    } else {
      await setSyncError(message.error || "Erro desconhecido ao ler o dashboard");
      await closeSyncTabIfMatches(tabId);
    }
    broadcastUpdate();
    return { success: true };
  },

  async OPEN_LOGIN() {
    await openLoginPage();
    return { success: true };
  },

  async LOGIN_STARTED() {
    await chrome.storage.session.set({ [LOGIN_PENDING_KEY]: true });
    return { success: true };
  },

  async START_LOGIN() {
    // Botão do popup: vai direto ao login oficial; ao voltar para o painel o content script sincroniza
    await chrome.storage.session.set({ [LOGIN_PENDING_KEY]: true });
    const tab = await chrome.tabs.create({ url: URLS.REWARDS_LOGIN, active: true });
    await chrome.storage.session.set({ loginTabId: tab.id });
    return { success: true };
  },

  async START_SEARCHES() {
    return startSearchSession();
  },

  async ENABLE_AUTOSEARCH() {
    const settings = await getSettings();
    await setSettings({ ...settings, autoSearch: true });
    return { success: true };
  },

  async START_ACTIVITIES() {
    const settings = await getSettings();
    if (!settings.autoSearch) return { success: false, needsOptIn: true, error: "O modo automático está desligado." };
    if (IS_EDGE) return { success: false, error: "No Edge a Microsoft bloqueia extensões no site do Rewards. Faça as atividades pelo Chrome." };
    const prep = await syncBeforeWork();
    const data = prep.data;
    if (data.needsLogin) return { success: false, error: "Faça login primeiro." };
    if (!prep.ok) return { success: false, error: SYNC_FAIL_MSG };
    const acts = await startActivities(data);
    return { success: true, message: acts ? `Fazendo ${acts} atividade${acts === 1 ? "" : "s"} em segundo plano...` : "Não há atividades pendentes. ✅" };
  },

  async ACTIVITIES_TICK(_message, sender) {
    cleanupQuizTabs().catch(() => {});
    const job = await getActivitiesJob();
    if (!job || job.status !== "running" || job.tabId !== sender.tab?.id) return { titles: [] };
    if (Date.now() - job.at > ACT_MAX_MS) { await finishActivities(job, job.done); return { titles: [] }; }
    await updateJob({});
    // Jobs antigos (antes do Daily Set) só tinham "titles" = Mais atividades
    return { claim: job.claimDone ? 0 : job.claim || 0, daily: job.daily || [], titles: job.more || job.titles };
  },

  /** Passo atual do modo automático (a barra mostra o texto e faz o card piscar). */
  async AUTO_STATUS(message, sender) {
    const job = await getActivitiesJob();
    if (!job || job.tabId !== sender.tab?.id) return { success: false };
    await updateJob({ phase: message.phase || job.phase, current: String(message.text || "").slice(0, 120) });
    broadcastUpdate();
    return { success: true };
  },

  async CLAIM_DONE(message, sender) {
    const job = await getActivitiesJob();
    if (!job || job.tabId !== sender.tab?.id) return { success: false };
    const claimed = message.ok ? Number(message.points) || job.claim : 0;
    await updateJob({ claimDone: true, claimed, done: job.done + 1, current: claimed ? `✔ ${claimed} pontos reivindicados` : "Não consegui reivindicar" });
    log(claimed ? `Reivindicados ${claimed} pts` : "Reivindicar: botão não encontrado");
    broadcastUpdate();
    return { success: true };
  },

  /** Depois de sincronizar: quais cartões ainda não foram marcados como feitos? */
  async AUTO_VERIFY(message, sender) {
    const job = await getActivitiesJob();
    if (!job || job.tabId !== sender.tab?.id) return { pending: [] };
    const data = await getData();
    const wanted = message.kind === "daily" ? job.dailyAll || [] : job.more || [];
    const items = message.kind === "daily" ? data.dailySet?.items || [] : data.moreActivities?.items || [];
    const pending = wanted.filter(t => items.some(i => i.title === t && !i.complete));
    return { pending };
  },

  /**
   * Plano B: numa aba de fundo o clique às vezes não conta (⚠️ 2026-12-05 o job ficou parado no /dashboard
   * sem clicar). Mostra a aba do Rewards por alguns segundos, clica de novo e volta para a aba do usuário.
   */
  async AUTO_FOCUS(_message, sender) {
    const job = await getActivitiesJob();
    if (!job || job.tabId !== sender.tab?.id) return { success: false };
    const [prev] = await chrome.tabs.query({ active: true, windowId: sender.tab.windowId });
    await updateJob({ prevTabId: prev?.id ?? null, current: "Conferindo: mostrando a aba do Rewards por alguns segundos…" });
    await chrome.tabs.update(sender.tab.id, { active: true });
    return { success: true };
  },

  async AUTO_UNFOCUS(_message, sender) {
    const job = await getActivitiesJob();
    if (!job || job.tabId !== sender.tab?.id) return { success: false };
    if (job.prevTabId != null) await chrome.tabs.update(job.prevTabId, { active: true }).catch(() => {});
    return { success: true };
  },

  async STOP_ACTIVITIES() {
    const job = await getActivitiesJob();
    if (job?.status === "running") {
      await chrome.storage.session.set({ [ACT_KEY]: { ...job, status: "stopped", phase: "done", finishedAt: Date.now() } });
      chrome.tabs.remove(job.tabId).catch(() => {});
    }
    broadcastUpdate();
    return { success: true };
  },

  /** Botão "Reivindicar sozinho" da barra (não precisa do modo automático ligado: é um clique só). */
  async START_CLAIM() {
    if (IS_EDGE) return { success: false, error: "No Edge a Microsoft bloqueia extensões no site do Rewards. Reivindique pelo Chrome ou no site." };
    const prep = await syncBeforeWork();
    const data = prep.data;
    if (data.needsLogin) return { success: false, error: "Faça login primeiro." };
    if (!prep.ok) return { success: false, error: SYNC_FAIL_MSG };
    if (IS_EDGE) return { success: false, error: "No Edge a Microsoft bloqueia extensões no site do Rewards. Reivindique pelo Chrome ou no site." };
    if (!(data.pointsToClaim?.points > 0)) return { success: true, message: "Não há pontos para reivindicar. ✅" };
    const n = await startActivities(data, { only: "claim" });
    return { success: true, message: n ? "Reivindicando em segundo plano..." : "Nada para fazer." };
  },

  /** A aba terminou o Daily Set no /dashboard: não refaz se a página recarregar. */
  async DAILYSET_AUTO_DONE(_message, sender) {
    const job = await getActivitiesJob();
    if (!job || job.tabId !== sender.tab?.id) return { success: false };
    await updateJob({ daily: [], phase: (job.more || []).length ? "more" : job.phase, current: (job.more || []).length ? "Indo para as Mais atividades…" : "Conferindo os pontos…" });
    return { success: true, more: (job.more || []).length };
  },

  async ACTIVITY_CLICKED(message, sender) {
    const job = await getActivitiesJob();
    if (!job || job.tabId !== sender.tab?.id) return { success: false };
    if (message.retry) return { success: true };   // 2ª tentativa (plano B): já foi contada e o destino já abriu
    await updateJob({ done: Math.min(job.done + 1, job.total || 99) });
    broadcastUpdate();
    if (message.kind === "dailyset") {
      // Daily Set: o destino abre numa aba de fundo que o content do Bing vai usar para responder o quiz
      try {
        const u = new URL(message.destination);
        if (u.protocol === "https:" && /(^|\.)bing\.com$/.test(u.hostname)) {
          const tab = await chrome.tabs.create({ url: u.href, active: false });
          const tabs = await getQuizTabs();
          tabs[tab.id] = Date.now();
          await chrome.storage.session.set({ [QUIZ_KEY]: tabs });
        }
      } catch { /* destino inválido: só não abre */ }
      return { success: true };
    }
    // Abre o destino (só bing.com) em segundo plano, como o clique de verdade faria, e fecha depois
    let url = null;
    try {
      const u = new URL(message.destination);
      if (u.protocol === "https:" && /(^|\.)bing\.com$/.test(u.hostname)) url = u.href;
    } catch { /* destino inválido: só não abre */ }
    if (url) {
      const tab = await chrome.tabs.create({ url, active: false });
      setTimeout(() => chrome.tabs.remove(tab.id).catch(() => {}), randomInt(10000, 20000));
    }
    return { success: true };
  },

  /** Aba do Bing pergunta se deve responder o quiz (só as abas abertas pelo Daily Set automático). */
  async QUIZ_TICK(_message, sender) {
    const tabs = await getQuizTabs();
    const at = tabs[sender.tab?.id];
    if (!at || Date.now() - at > QUIZ_MAX_MS) return { action: "none" };
    return { action: "quiz" };
  },

  async QUIZ_DONE(message, sender) {
    const tabId = sender.tab?.id;
    const tabs = await getQuizTabs();
    if (!tabs[tabId]) return { success: false };
    log(`Daily Set: ${message.result || "fim"}`);
    await closeQuizTab(tabId, message.quiz ? randomInt(3000, 6000) : randomInt(6000, 14000));
    // O quiz só conta quando termina: confere os pontos daqui a pouco
    if (message.quiz) setTimeout(() => syncNow().catch(() => {}), 8000);
    return { success: true };
  },

  async ACTIVITIES_DONE(message, sender) {
    const job = await getActivitiesJob();
    if (job?.tabId === sender.tab?.id) await finishActivities(job, Number(message.done) || 0);
    return { success: true };
  },

  async DISABLE_AUTOSEARCH() {
    const settings = await getSettings();
    await setSettings({ ...settings, autoSearch: false });
    return { success: true };
  },

  async OPEN_BING() {
    await chrome.tabs.create({ url: URLS.BING, active: true });
    return { success: true };
  },

  async SPEED_TEST() {
    return runSpeedTest();
  },

  async STOP_SEARCHES() {
    const session = await getSession();
    if (session?.status === "running") await finishSearchSession(session, "stopped");
    return { success: true };
  },

  async SEARCH_TICK(_message, sender) {
    return handleSearchTick(sender.tab?.id);
  },

  async TASK_COMPLETED(message) {
    const data = await resetDailyTasksIfNeeded();
    const points = Number(message.points) || 0;
    const updated = withActivityToday({
      ...data,
      tasks: { ...data.tasks, [message.taskKey]: true },
      pointsToday: data.pointsToday + points
    });
    await setData(updated);
    broadcastUpdate();
    return { success: true };
  },

  async TOGGLE_TASK(message) {
    const data = await resetDailyTasksIfNeeded();
    const key = message.taskKey;
    const value = !data.tasks[key];
    const updated = value
      ? withActivityToday({ ...data, tasks: { ...data.tasks, [key]: true } })
      : { ...data, tasks: { ...data.tasks, [key]: false } };
    await setData(updated);
    broadcastUpdate();
    return { success: true, value };
  },

  async OPEN_DAILYSET(message) {
    // O content script do Rewards lê isto, abre "Definido diariamente" e destaca o cartão.
    // Usamos storage.session (e não #hash na URL) para não deixar rastro visível para a página.
    // section "more" = Mais atividades ("Continuar ganhando"), que ficam na página /earn.
    const section = message.section === "more" ? "more" : "dailyset";
    const page = section === "more" ? "earn" : "dashboard";
    await chrome.storage.session.set({ dailySetFocus: { index: message.index, title: message.title, section, at: Date.now() } });
    const [tab] = await chrome.tabs.query({ url: ["https://rewards.bing.com/*"] });
    if (tab) {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      if (!new RegExp(`/${page}`).test(tab.url || "")) await chrome.tabs.update(tab.id, { url: URLS.REWARDS_DASHBOARD + page });
    } else {
      await chrome.tabs.create({ url: URLS.REWARDS_DASHBOARD + page, active: true });
    }
    return { success: true };
  },

  async CHECK_UPDATE() {
    return { success: true, update: await checkForUpdate({ notify: false }) };
  },

  async OPEN_CREATOR(message) {
    // Barra pede para abrir YouTube / Instagram / página de doação
    const target = message.target;
    let url = null;
    if (target === "youtube") url = CREATOR_LINKS.youtube;
    else if (target === "instagram") url = CREATOR_LINKS.instagram;
    else if (target === "donate" && hasDonationOption()) url = chrome.runtime.getURL("src/donate/donate.html");
    if (url) await chrome.tabs.create({ url, active: true });
    return { success: !!url };
  },

  async OPEN_UPDATE() {
    await openUpdatePage();
    return { success: true };
  },

  async OPEN_OPTIONS() {
    // content scripts não podem chamar openOptionsPage — a barra pede ao SW
    await chrome.runtime.openOptionsPage();
    return { success: true };
  },

  async OPEN_DASHBOARD() {
    await chrome.tabs.create({ url: URLS.REWARDS_DASHBOARD });
    return { success: true };
  }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler) return false;

  handler(message, sender)
    .then(sendResponse)
    .catch(err => {
      log("Erro em", message.type, err);
      sendResponse({ success: false, error: err.message });
    });
  return true; // resposta assíncrona
});

// Clique na notificação "nova versão" abre a página de atualização
registerUpdateNotificationClick();

// Fonte única dos links do criador = constants.js; a barra lê esta cópia do storage
chrome.storage.local.set({
  creatorLinks: {
    youtube: !!CREATOR_LINKS.youtube,
    instagram: !!CREATOR_LINKS.instagram,
    donate: hasDonationOption()
  }
}).catch(() => {});
