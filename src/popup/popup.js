/**
 * Popup principal – Gresk Rewards MAX
 * Mostra os dados sincronizados do dashboard oficial (cache em chrome.storage.local).
 */

import { LEVELS, LEVEL_LIMITS, TROPHY_LABELS, TASK_KEYS, CREATOR_LINKS, hasDonationOption } from "../utils/constants.js";
import { formatPoints } from "../utils/helpers.js";

const $ = id => document.getElementById(id);
const els = {
  levelBadge: $("levelBadge"),
  pointsToday: $("pointsToday"),
  totalPoints: $("totalPoints"),
  dailyGoal: $("dailyGoal"),
  syncBox: $("syncBox"),
  claimAlert: $("claimAlert"),
  syncText: $("syncText"),
  btnSync: $("btnSync"),
  loginCard: $("loginCard"),
  btnLogin: $("btnLogin"),
  btnRecognize: $("btnRecognize"),
  searchText: $("searchText"),
  searchProgressFill: $("searchProgressFill"),
  dailySetText: $("dailySetText"),
  dailySetFill: $("dailySetFill"),
  levelText: $("levelText"),
  levelPercent: $("levelPercent"),
  levelProgressFill: $("levelProgressFill"),
  taskScore: $("taskScore"),
  taskList: $("taskList"),
  trophiesList: $("trophiesList"),
  btnDoAll: $("btnDoAll"),
  searchStatus: $("searchStatus"),
  btnOpenDashboard: $("btnOpenDashboard"),
  btnXbox: $("btnXbox"),
  btnOptions: $("btnOptions")
};

const LEVEL_LABELS = {
  [LEVELS.MEMBRO]: "Membro",
  [LEVELS.PRATA]: "Prata",
  [LEVELS.OURO]: "Ouro"
};

let lastData = null;
let searchRunning = false;
const DO_ALL_LABEL = "⚡ Fazer tudo possível agora";

const pct = (cur, max) => (max > 0 ? Math.min(100, Math.round((cur / max) * 100)) : 0);

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function timeAgo(iso) {
  if (!iso) return null;
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "agora mesmo";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dia(s)`;
}

// ======================
// Carregar dados
// ======================
async function loadData() {
  try {
    const response = await chrome.runtime.sendMessage({ type: "GET_DATA" });
    if (response?.success) {
      render(response.data);
      renderSearchSession(response.searchSession);
      renderUpdate(response.update);
      maybeAutoCheckUpdate(response.update);
    } else {
      showSync("Erro ao carregar dados", true);
    }
  } catch (err) {
    console.error("Falha na comunicação com o service worker:", err);
    showSync("Falha ao falar com a extensão", true);
  }
}

// ======================
// Renderização
// ======================
function showSync(text, isError = false) {
  els.syncText.textContent = text;
  els.syncBox.classList.toggle("error", isError);
}

function render(data) {
  lastData = data;
  const level = data.level || LEVELS.MEMBRO;
  const limits = LEVEL_LIMITS[level];

  // Pontos
  // Pontos de hoje = soma das fontes do Rewards (parser); "Máx. hoje" = quanto o Rewards permite hoje
  els.pointsToday.textContent = data.today ? formatPoints(data.today.earned) : (data.lastSync ? "–" : "0");
  els.pointsToday.parentElement.title = data.today ? data.today.parts.map(p => `${p.label} ${p.earned}/${p.max}`).join(" · ") : "";
  els.totalPoints.textContent = data.lastSync ? formatPoints(data.totalPoints) : "–";
  els.dailyGoal.textContent = data.today ? formatPoints(data.today.max) : "–";
  els.dailyGoal.parentElement.title = data.monthEarned != null ? `Ganhos este mês: ${formatPoints(data.monthEarned)} pts` : "";
  els.levelBadge.textContent = LEVEL_LABELS[level] || "Membro";
  els.levelBadge.title = data.levelRaw ? `Nível no dashboard: ${data.levelRaw}` : "";

  // Sincronização
  const needsLogin = !!data.needsLogin;
  els.loginCard.hidden = !(needsLogin || data.syncError || !data.lastSync);
  if (needsLogin) {
    showSync("⚠️ Você não está logado", true);
  } else if (data.syncError && data.lastSync) {
    // Já temos dados: mostra o erro sem esconder de quando são os dados
    showSync(`⚠️ ${data.syncError} (dados de ${timeAgo(data.lastSync)})`, true);
  } else if (data.syncError) {
    showSync(`⚠️ ${data.syncError}`, true);
  } else if (data.lastSync) {
    showSync(`Sincronizado ${timeAgo(data.lastSync)}${data.syncVia === "bing" ? " (pelo Bing, resumido)" : ""}`);
  } else {
    showSync("Ainda não sincronizado");
  }

  // Pesquisas (em pontos, como o dashboard mostra)
  const sp = data.searchProgress || { current: 0, max: 0 };
  const searchMax = sp.max || limits.maxSearchPoints;
  els.searchText.textContent = data.lastSync ? `${sp.current} / ${searchMax} pts` : "–";
  els.searchProgressFill.style.width = `${pct(sp.current, searchMax)}%`;

  // Daily Set
  const ds = data.dailySet || { completed: 0, total: 0 };
  els.dailySetText.textContent = ds.total > 0 ? `${ds.completed} / ${ds.total}` : (data.lastSync ? "não encontrado" : "–");
  els.dailySetFill.style.width = `${pct(ds.completed, ds.total)}%`;

  // Nível (só mostra % se o dashboard informar o progresso mensal)
  if (level === LEVELS.OURO) {
    els.levelText.textContent = "Nível máximo";
    els.levelPercent.textContent = "100%";
    els.levelProgressFill.style.width = "100%";
  } else {
    const next = LEVEL_LABELS[data.levelTarget] || (level === LEVELS.MEMBRO ? "Prata" : "Ouro");
    const lp = data.levelProgress;
    els.levelText.textContent = `Progresso para ${next}`;
    if (lp && lp.max > 0) {
      els.levelPercent.textContent = `${formatPoints(lp.current)} / ${formatPoints(lp.max)}`;
      els.levelProgressFill.style.width = `${pct(lp.current, lp.max)}%`;
    } else {
      els.levelPercent.textContent = "–";
      els.levelProgressFill.style.width = "0%";
    }
  }

  // Pontos para reivindicar
  const claim = data.pointsToClaim;
  if (claim?.points > 0) {
    const until = claim.expiresAt ? ` até ${new Date(claim.expiresAt).toLocaleDateString("pt-BR", { timeZone: "UTC" })}` : "";
    els.claimAlert.textContent = `🎁 ${formatPoints(claim.points)} pontos para reivindicar${until} – toque para abrir`;
    els.claimAlert.hidden = false;
  } else {
    els.claimAlert.hidden = true;
  }

  renderTasks(data);
  renderTrophies(data.trophies || []);
}

/**
 * Mesmas tarefas e regras da barra (overlay.js): só o que a extensão consegue acompanhar.
 * Visual Search / Image Creator / Punch Cards saíram: não aparecem nos dados do Rewards da conta BR
 * e ficavam sempre desmarcados (ver CLAUDE.md).
 */
function renderTasks(data) {
  const tasks = data.tasks || {};
  const synced = !!data.lastSync;
  const sp = data.searchProgress || {};
  const ds = data.dailySet || {};
  const bing = data.streaks?.bing;
  const searchMax = sp.max || LEVEL_LIMITS[data.level || LEVELS.MEMBRO].maxSearchPoints;

  const sDone = synced && sp.current >= searchMax;
  const dsDone = ds.total > 0 && ds.completed >= ds.total;
  const xboxDone = tasks[TASK_KEYS.XBOX_DAILY] === true;
  // Mais atividades ("Continuar ganhando" do /earn) — só aparece se o Rewards listou alguma
  const ma = data.moreActivities?.total > 0 ? data.moreActivities : null;
  const maDone = !!ma && ma.completed >= ma.total;
  const maNext = ma?.items.find(i => !i.complete);
  // Série do Edge (minutos navegando no Edge) — só se o Rewards oferecer para esta conta
  const edge = data.streaks?.edge?.enabled && data.streaks.edge.total > 0 ? data.streaks.edge : null;
  const edgeDone = !!edge && (edge.todayDone || edge.done >= edge.total);
  // Check-in no app Bing (celular) — série "bingapp"
  const app = data.streaks?.bingapp?.enabled && data.streaks.bingapp.total > 0 ? data.streaks.bingapp : null;
  const appDone = !!app && (app.todayDone || app.done >= app.total);
  const dsStreak = data.streaks?.dailyset;

  const rows = [
    {
      key: TASK_KEYS.SEARCHES, done: sDone, name: "Pesquisas no Bing",
      hint: synced ? `${sp.current}/${searchMax} pts${sDone ? "" : " – clique para pesquisar"}` : "sincronize para ver",
      points: `${searchMax} pts`
    },
    {
      key: TASK_KEYS.DAILY_SET, done: dsDone, name: "Daily Set",
      hint: ds.total ? `${ds.completed}/${ds.total} atividades${dsDone ? "" : " – clique para fazer"}${dsStreak ? ` · série ${dsStreak.days}/${dsStreak.totalDays}` : ""}` : "sincronize para ver",
      points: ds.pointsMax ? `${ds.pointsMax} pts` : "30 pts"
    },
    ...(ma ? [{
      key: "moreActivities", done: maDone, name: "⭐ Mais atividades",
      hint: maDone ? `${ma.completed}/${ma.total} feitas` : `${ma.completed}/${ma.total} – próxima: ${maNext?.title || ""}`,
      points: `${ma.pointsEarned}/${ma.pointsMax} pts`
    }] : []),
    ...(bing ? [{
      key: "bingStreak", cls: "streak", done: bing.todayDone, name: "🔥 Série Bing",
      hint: `${bing.days}/7 dias seguidos${bing.todayDone ? " – hoje garantido" : " – faça 1 pesquisa hoje"}`,
      points: "+100 no 7º dia"
    }] : []),
    ...(edge ? [{
      key: "edgeStreak", done: edgeDone, name: "🌐 Navegar no Edge",
      hint: edgeDone ? `feito hoje – série ${edge.days}/7 dias` : `${edge.done}/${edge.total} min – clique para abrir o Edge`,
      help: "Use o Edge logado na mesma conta e navegue de verdade (ler, rolar, clicar). Vídeo parado quase não conta. O Chrome vai perguntar se pode abrir o Edge: clique em Abrir.",
      points: edge.todayPoints ? `+${edge.todayPoints} pts` : `série ${edge.days}/7`
    }] : []),
    ...(app ? [{
      key: "bingApp", done: appDone, name: "📱 Check-in no app Bing",
      hint: appDone ? `feito hoje – série ${app.days}/7 dias` : `pendente – clique para ver como · série ${app.days}/7`,
      help: `No app Microsoft Bing do celular: página inicial → botão Rewards → subtítulo "Sequências" → Check-in → toque na moeda dourada. Só abrir notícias não conta. (No Rewards agora: check-in ${app.done}/${app.total}.) Faça antes da 01:00.`,
      points: app.todayPoints ? `+${app.todayPoints} pts` : "celular"
    }] : []),
    {
      key: TASK_KEYS.XBOX_DAILY, done: xboxDone, name: "🎮 Xbox Daily Play",
      hint: xboxDone ? "marcado como feito – clique para desmarcar" : "jogue ~15 min e clique para marcar",
      points: "10+ pts"
    }
  ];

  // Placar = mesmo da barra: pesquisas + Daily Set (+ Mais atividades) + Xbox
  const goals = [sDone, dsDone, ...(ma ? [maDone] : []), ...(edge ? [edgeDone] : []), ...(app ? [appDone] : []), xboxDone];
  els.taskScore.textContent = `${goals.filter(Boolean).length}/${goals.length}`;

  els.taskList.innerHTML = rows.map(r => `
      <li class="task-item ${r.cls || ""} ${r.done ? "done" : ""}" data-task="${r.key}">
        <div class="task-check">${r.done ? "✓" : ""}</div>
        <div class="task-name">${escapeHtml(r.name)}<span class="task-hint">${escapeHtml(r.hint)}</span>${r.help ? `<span class="task-help">${escapeHtml(r.help)}</span>` : ""}</div>
        <div class="task-points">${escapeHtml(r.points)}</div>
      </li>
    `).join("");

  renderBonuses(data);
}

/** Séries de longo prazo e bônus mensais (informativo: o Rewards paga sozinho quando cumpre). */
function renderBonuses(data) {
  const fmtN = n => Number(n || 0).toLocaleString("pt-BR");
  const rows = [];
  const dsk = data.dailyStreak;
  if (dsk) rows.push({ done: false, ico: "🔥", name: `Série diária: ${dsk.days} dia${dsk.days === 1 ? "" : "s"}`,
    hint: dsk.protectionOn ? `proteção de série ligada (${dsk.protectionDays} dias)` : "use o Rewards todo dia", points: "" });
  const st = data.stampBonus;
  if (st) rows.push({ done: st.done >= st.total, ico: "🧩", name: `Selos: ${st.done}/${st.total}`,
    hint: "1 selo a cada série de 7 dias seguidos completa", points: `+${fmtN(st.points)}` });
  const s = data.streaks || {};
  if (s.dailyset) rows.push({ done: s.dailyset.days >= s.dailyset.totalDays, ico: "📅", name: `Série do Daily Set: ${s.dailyset.days}/${s.dailyset.totalDays}`,
    hint: "faça as 3 atividades todo dia", points: s.dailyset.finalBonus ? `+${s.dailyset.finalBonus} no 7º` : "" });
  if (s.edge?.enabled) rows.push({ done: false, ico: "🌐", name: `Série do Edge: ${s.edge.days}/${s.edge.totalDays}`,
    hint: "30 min de Edge por dia", points: s.edge.finalBonus ? `+${s.edge.finalBonus} no 7º` : "" });
  if (s.bingapp?.enabled) rows.push({ done: false, ico: "📱", name: `Série do app Bing: ${s.bingapp.days}/${s.bingapp.totalDays}`,
    hint: "check-in no app Bing todo dia", points: s.bingapp.finalBonus ? `+${s.bingapp.finalBonus} no 7º` : "" });
  for (const b of data.monthlyBonuses || []) {
    // ⚠️ `state` é do pagamento do MÊS PASSADO (igual ao ✓ / "Pendente" do dashboard), não deste mês
    const done = b.state === "complete";
    let hint = b.prevMax ? `mês passado: ${fmtN(b.prevEarned)}/${fmtN(b.prevMax)}${done ? " ✓ pago" : b.state === "pending" ? " (pendente)" : ""}` : "";
    if (b.key === "dse") hint = `Bing como buscador padrão: ${b.daysProgress ?? 0}/${b.daysMax ?? 14} dias${hint ? " · " + hint : ""}`;
    if (b.key === "star") hint = `pontos extras por usar o Bing${hint ? " · " + hint : ""}`;
    rows.push({ done, ico: b.key === "star" ? "⭐" : b.key === "level" ? "🎖️" : "🔎", name: b.name, hint,
      points: `${b.key === "star" ? "até " : ""}${fmtN(b.points)} pts` });
  }
  document.getElementById("bonusSection").hidden = rows.length === 0;
  document.getElementById("bonusList").innerHTML = rows.map(r => `
      <li class="task-item ${r.done ? "done" : ""}">
        <div class="task-check">${r.done ? "✓" : r.ico}</div>
        <div class="task-name">${escapeHtml(r.name)}<span class="task-hint">${escapeHtml(r.hint)}</span></div>
        <div class="task-points">${escapeHtml(r.points)}</div>
      </li>`).join("");
}

function renderTrophies(trophies) {
  if (!trophies.length) {
    els.trophiesList.innerHTML = `<div class="trophy">Nenhum troféu ainda</div>`;
    return;
  }
  els.trophiesList.innerHTML = trophies.slice(-6).map(id => {
    const label = TROPHY_LABELS[id] || id;
    return `<div class="trophy">🏅 ${escapeHtml(label)}</div>`;
  }).join("");
}

// ======================
// Eventos
// ======================
async function syncFromPopup() {
  els.btnSync.disabled = true;
  els.btnRecognize.disabled = true;
  showSync("Sincronizando com o dashboard...");
  try {
    const res = await chrome.runtime.sendMessage({ type: "SYNC_NOW" });
    if (!res?.pending) await loadData();
    if (!res?.success && !lastData?.syncError) showSync(`⚠️ ${res?.error || "Falha ao sincronizar"}`, true);
    // se pending, o DATA_UPDATED chega quando a aba em segundo plano terminar
  } catch (err) {
    showSync("Falha ao falar com a extensão", true);
  } finally {
    setTimeout(() => { els.btnSync.disabled = false; els.btnRecognize.disabled = false; }, 3000);
  }
}

els.btnSync.addEventListener("click", syncFromPopup);
els.btnRecognize.addEventListener("click", syncFromPopup);

els.btnLogin.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "START_LOGIN" });
  window.close();
});

function renderSearchSession(session) {
  searchRunning = session?.status === "running";
  els.btnDoAll.disabled = false;
  els.btnDoAll.classList.toggle("btn-stop", searchRunning);
  if (searchRunning) {
    els.btnDoAll.textContent = `⏹ Parar pesquisas (${session.index}/${session.total})`;
    els.searchStatus.textContent = session.index > 0
      ? `Última: "${session.terms[session.index - 1]}"`
      : "Abrindo o Bing...";
  } else {
    els.btnDoAll.textContent = DO_ALL_LABEL;
    if (session?.status === "done") els.searchStatus.textContent = `✅ ${session.total} pesquisas feitas hoje`;
    else if (session?.status === "stopped") els.searchStatus.textContent = `Pesquisas paradas em ${session.index}/${session.total}`;
  }
}

els.btnDoAll.addEventListener("click", async () => {
  els.btnDoAll.disabled = true;
  try {
    if (searchRunning) {
      await chrome.runtime.sendMessage({ type: "STOP_SEARCHES" });
    } else {
      els.btnDoAll.textContent = "Iniciando...";
      const res = await chrome.runtime.sendMessage({ type: "START_SEARCHES" });
      document.getElementById("searchOptIn").hidden = !res?.needsOptIn;
      if (res?.needsOptIn) els.searchStatus.textContent = "";
      else els.searchStatus.textContent = res?.success ? (res.message || "") : `⚠️ ${res?.error || "Erro – tente novamente"}`;
    }
  } catch (err) {
    console.error(err);
    els.searchStatus.textContent = "⚠️ Erro de comunicação com a extensão";
  }
  await loadData();
  els.btnDoAll.disabled = false;
});

// Busca automática desligada: o usuário escolhe ligar (com o aviso de risco) ou pesquisar sozinho
document.getElementById("btnOptInYes").addEventListener("click", async () => {
  document.getElementById("searchOptIn").hidden = true;
  await chrome.runtime.sendMessage({ type: "ENABLE_AUTOSEARCH" });
  els.btnDoAll.click();
});
document.getElementById("btnOptInBing").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "OPEN_BING" });
  window.close();
});

// ======================
// Velocidade da internet
// ======================
const SPEED_PHASES = { ping: "medindo o ping", download: "medindo o download", upload: "medindo o upload" };
function renderSpeed(st) {
  const txt = document.getElementById("speedText");
  const btn = document.getElementById("btnSpeed");
  const running = st?.status === "running" && Date.now() - Date.parse(st.at) < 60000;
  btn.disabled = running;
  btn.textContent = running ? "Testando…" : st?.status === "done" ? "Testar de novo" : "Testar velocidade";
  txt.classList.toggle("error", st?.status === "error");
  if (running) txt.textContent = `📶 Testando: ${SPEED_PHASES[st.phase] || "…"}`;
  else if (st?.status === "done") {
    txt.textContent = `📶 ⬇ ${st.down} Mbps · ⬆ ${st.up} Mbps · ${st.ping} ms`;
    txt.title = `Medido ${timeAgo(st.at)} pela Cloudflare`;
  } else if (st?.status === "error") txt.textContent = `📶 ${st.error}`;
  else txt.textContent = "📶 Internet: ainda não testada";
}
document.getElementById("btnSpeed").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "SPEED_TEST" }).catch(() => {});
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.speedTest) renderSpeed(changes.speedTest.newValue);
});
chrome.storage.local.get("speedTest").then(r => renderSpeed(r.speedTest));

// Clique em "Daily Set": abre o Rewards com o próximo cartão pendente destacado
els.taskList.addEventListener("click", async (e) => {
  const li = e.target.closest("[data-task]");
  if (!li) return;
  if (li.dataset.task === TASK_KEYS.DAILY_SET) {
    const items = lastData?.dailySet?.items || [];
    const index = items.findIndex(i => !i.complete);
    if (index >= 0) await chrome.runtime.sendMessage({ type: "OPEN_DAILYSET", index, title: items[index].title });
    else await chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
    window.close();
  } else if (li.dataset.task === "edgeStreak") {
    li.classList.toggle("expanded");
    // Abre o Edge (protocolo do Windows); o Chrome pergunta antes de abrir outro programa
    const a = document.createElement("a");
    a.href = "microsoft-edge:https://www.bing.com/";
    a.click();
  } else if (li.dataset.task === "bingApp") {
    li.classList.toggle("expanded");
  } else if (li.dataset.task === "moreActivities") {
    const items = lastData?.moreActivities?.items || [];
    const index = items.findIndex(i => !i.complete);
    if (index >= 0) await chrome.runtime.sendMessage({ type: "OPEN_DAILYSET", section: "more", index, title: items[index].title });
    else await chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
    window.close();
  } else if (li.dataset.task === TASK_KEYS.SEARCHES || li.dataset.task === "bingStreak") {
    if (!li.classList.contains("done")) els.btnDoAll.click();
  } else if (li.dataset.task === TASK_KEYS.XBOX_DAILY) {
    await chrome.runtime.sendMessage({ type: "TOGGLE_TASK", taskKey: TASK_KEYS.XBOX_DAILY });
    await loadData();
  }
});

els.claimAlert.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
});

els.btnOpenDashboard.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
});

els.btnXbox.addEventListener("click", () => {
  chrome.tabs.create({ url: "https://rewards.bing.com/" });
});

els.btnOptions.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// Atualiza em tempo real quando o service worker sincroniza
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "DATA_UPDATED") loadData();
});

// Barra das páginas escondida pelo ✕ (até amanhã) ou desligada nas configurações → oferece mostrar de novo
async function renderBarHidden() {
  const el = document.getElementById("barHiddenAlert");
  const { overlayHiddenDate, settings = {} } = await chrome.storage.local.get(["overlayHiddenDate", "settings"]);
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (settings.showOverlay === false) {
    el.textContent = "👁 A barra nas páginas está desligada – toque para ligar";
    el.dataset.reason = "off";
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}

document.getElementById("barHiddenAlert").addEventListener("click", async (e) => {
  const { settings = {} } = await chrome.storage.local.get("settings");
  if (e.currentTarget.dataset.reason === "off") {
    await chrome.storage.local.set({ settings: { ...settings, showOverlay: true } });
  }
  await chrome.storage.local.remove("overlayHiddenDate");
  await chrome.storage.local.set({ overlayCollapsed: false });
  renderBarHidden();
});

// Aviso de nova versão (vem do updater.js via GET_DATA)
function renderUpdate(update) {
  const el = document.getElementById("updateAlert");
  const ver = document.getElementById("versionText");
  const current = chrome.runtime.getManifest().version;
  if (update?.available) {
    el.textContent = `🚀 Nova versão ${update.latest} disponível – toque para atualizar`;
    el.hidden = false;
    ver.textContent = `v${current} → ${update.latest} 🚀`;
    ver.className = "version new";
  } else {
    el.hidden = true;
    // Só afirma "atualizada" se já conseguiu consultar o GitHub ao menos uma vez
    ver.textContent = update?.latest && !update.error ? `v${current} ✔ atualizada` : `v${current}`;
    ver.className = `version${update?.latest && !update.error ? " ok" : ""}`;
  }
}

// Verifica agora no GitHub se há versão nova
async function checkUpdateNow() {
  const ver = document.getElementById("versionText");
  ver.textContent = "Verificando…";
  const res = await chrome.runtime.sendMessage({ type: "CHECK_UPDATE" }).catch(() => null);
  renderUpdate(res?.update);
  if (res?.update?.error) ver.textContent = "⚠️ sem conexão – tente de novo";
}

// Ao abrir o popup: se a última consulta tem mais de 10 min, consulta de novo sozinho.
// (Antes só consultava a cada 6 h e o popup dizia "✔ atualizada" com dado velho — erro 25 no CLAUDE.md.)
const AUTO_CHECK_AFTER_MS = 10 * 60 * 1000;
let autoChecked = false;
function maybeAutoCheckUpdate(update) {
  if (autoChecked) return;
  autoChecked = true;
  const last = update?.checkedAt ? Date.parse(update.checkedAt) : 0;
  if (!update?.available && Date.now() - last > AUTO_CHECK_AFTER_MS) checkUpdateNow();
}

// Clique no rodapé: verifica agora se há versão nova
document.getElementById("versionText").addEventListener("click", checkUpdateNow);

document.getElementById("updateAlert").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_UPDATE" });
  window.close();
});

// Botões do criador: só aparecem os que têm link configurado
function renderSupport() {
  const btns = [];
  if (CREATOR_LINKS.youtube) btns.push(`<a class="support-btn yt" href="${CREATOR_LINKS.youtube}" target="_blank" rel="noopener">▶ YouTube</a>`);
  if (CREATOR_LINKS.instagram) btns.push(`<a class="support-btn ig" href="${CREATOR_LINKS.instagram}" target="_blank" rel="noopener">📷 Instagram</a>`);
  if (hasDonationOption()) btns.push(`<a class="support-btn donate" href="../donate/donate.html" target="_blank">❤️ Doar</a>`);
  document.getElementById("supportRow").innerHTML = btns.join("");
  document.getElementById("supportSection").hidden = btns.length === 0;
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("versionText").textContent = `v${chrome.runtime.getManifest().version}`;
  renderBarHidden();
  renderSupport();
  loadData();
});
