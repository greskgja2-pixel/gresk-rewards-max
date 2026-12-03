/**
 * Service Worker principal – Gresk Rewards MAX
 * - Inicialização e alarms
 * - Sincronização com o dashboard oficial (via content script)
 * - Mensagens do popup / content
 */

import {
  getData, getSettings, resetDailyTasksIfNeeded,
  applyDashboardSnapshot, setSyncError, withActivityToday, setData
} from "../utils/storage.js";
import { sendNotification, log, rewardsDateKey, randomInt, todayString } from "../utils/helpers.js";
import { generateDailySearches } from "../utils/search-engine.js";
import { parseRewards } from "../utils/dashboard-parser.js";
import { checkForUpdate, getUpdateInfo, openUpdatePage, registerUpdateNotificationClick } from "../utils/updater.js";
import { URLS, LEVEL_LIMITS, LEVELS, UPDATE, CREATOR_LINKS, hasDonationOption } from "../utils/constants.js";

const SYNC_TAB_KEY = "syncTabId";      // em chrome.storage.session (o SW pode ser descarregado)
const SYNC_TIMEOUT_MS = 45_000;
const LOGIN_PENDING_KEY = "loginPending"; // em chrome.storage.session
const LOGIN_PAGE = chrome.runtime.getURL("src/login/login.html");
const NOT_LOGGED_MSG = "Você não está logado na conta Microsoft.";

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
  await scheduleAlarms();
  checkForUpdate().catch(err => log("Checagem de atualização falhou:", err));
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  log("Alarm disparado:", alarm.name);
  await resetDailyTasksIfNeeded();

  if (alarm.name === "checkUpdate") {
    checkForUpdate().catch(err => log("Checagem de atualização falhou:", err));
  }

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
    const snap = await applyDashboardSnapshot(result.snapshot);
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

  const data = await resetDailyTasksIfNeeded();
  const settings = await getSettings();

  if (data.needsLogin) {
    await openLoginPage();
    return { success: false, error: "Faça login primeiro." };
  }

  if (!settings.autoSearch) {
    await chrome.tabs.create({ url: URLS.BING, active: true });
    return { success: true, message: "Busca automática está desligada nas Configurações. Abri o Bing para você." };
  }

  const count = searchesRemaining(data);
  if (count === 0) {
    return { success: true, message: "As pesquisas de hoje já estão completas! ✅" };
  }

  const { [RECENT_TERMS_KEY]: recent = [] } = await chrome.storage.local.get(RECENT_TERMS_KEY);
  const terms = generateDailySearches(count, recent.map(x => x.t));

  const tab = await chrome.tabs.create({ url: URLS.BING, active: true });
  await saveSession({
    tabId: tab.id, terms, index: 0, total: terms.length,
    status: "running", startedAt: new Date().toISOString()
  });
  log(`Sessão de buscas iniciada: ${terms.length} buscas`);
  return { success: true, message: `Iniciando ${terms.length} pesquisas no Bing...` };
}

async function finishSearchSession(session, status) {
  await saveSession({ ...session, status, finishedAt: new Date().toISOString() });
  if (status === "done") {
    sendNotification("Pesquisas concluídas! 🔎", `${session.total} pesquisas feitas. Conferindo seus pontos...`);
    // Fecha a aba do Bing depois de um tempinho e confere os pontos no dashboard
    setTimeout(() => chrome.tabs.remove(session.tabId).catch(() => {}), 4000);
    setTimeout(() => syncNow().catch(err => log("Sync pós-busca falhou:", err)), 6000);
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
// Mensagens
// ======================
const handlers = {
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
    await chrome.tabs.create({ url: URLS.REWARDS_LOGIN, active: true });
    return { success: true };
  },

  async START_SEARCHES() {
    return startSearchSession();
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
