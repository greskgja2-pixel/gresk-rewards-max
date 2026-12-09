/**
 * Popup principal – Gresk Rewards MAX
 * Mostra os dados sincronizados do dashboard oficial (cache em chrome.storage.local).
 */

import { LEVELS, LEVEL_LIMITS, TASK_KEYS, CREATOR_LINKS, hasDonationOption } from "../utils/constants.js";
import { formatPoints } from "../utils/helpers.js";

const $ = id => document.getElementById(id);
const els = {
  levelBadge: $("levelBadge"),
  pointsToday: $("pointsToday"),
  totalPoints: $("totalPoints"),
  dailyGoal: $("dailyGoal"),
  todayFill: $("todayFill"),
  syncBox: $("syncBox"),
  claimAlert: $("claimAlert"),
  syncText: $("syncText"),
  btnSync: $("btnSync"),
  loginCard: $("loginCard"),
  btnLogin: $("btnLogin"),
  btnRecognize: $("btnRecognize"),
  taskScore: $("taskScore"),
  btnDoAll: $("btnDoAll"),
  searchStatus: $("searchStatus"),
  btnOpenDashboard: $("btnOpenDashboard"),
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

  els.todayFill.style.width = `${data.today ? pct(data.today.earned, data.today.max) : 0}%`;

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
  const searchMax = sp.max || LEVEL_LIMITS[data.level || LEVELS.MEMBRO].maxSearchPoints;

  const sDone = synced && sp.current >= searchMax;
  const dsDone = ds.total > 0 && ds.completed >= ds.total;
  const xboxDone = tasks[TASK_KEYS.XBOX_DAILY] === true;
  // Mais atividades ("Continuar ganhando" do /earn) — só aparece se o Rewards listou alguma
  const ma = data.moreActivities?.total > 0 ? data.moreActivities : null;
  const maDone = !!ma && ma.completed >= ma.total;
  // Série do Edge (minutos navegando no Edge) — só se o Rewards oferecer para esta conta
  const edge = data.streaks?.edge?.enabled && data.streaks.edge.total > 0 ? data.streaks.edge : null;
  const edgeDone = !!edge && (edge.todayDone || edge.done >= edge.total);
  // Check-in no app Bing (celular) — série "bingapp"
  const app = data.streaks?.bingapp?.enabled && data.streaks.bingapp.total > 0 ? data.streaks.bingapp : null;
  const appDone = !!app && (app.todayDone || app.done >= app.total);

  // Placar = mesmo da barra: pesquisas + Daily Set (+ Mais atividades) + Xbox
  const goals = [sDone, dsDone, ...(ma ? [maDone] : []), ...(edge ? [edgeDone] : []), ...(app ? [appDone] : []), xboxDone];
  els.taskScore.textContent = `${goals.filter(Boolean).length}/${goals.length}`;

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


els.claimAlert.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
});

els.btnOpenDashboard.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
});

els.btnOptions.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// Atualiza em tempo real quando o service worker sincroniza
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "DATA_UPDATED") loadData();
});

// Interruptor "Barra nas páginas" (pedido do usuário 2026-12-09: "deixa uma opção pra exibir ou esconder a barra")
async function renderBarHidden() {
  const { settings = {} } = await chrome.storage.local.get("settings");
  const on = settings.showOverlay !== false;
  document.getElementById("barToggle").checked = on;
  document.getElementById("barToggleHint").textContent = on ? "mostrando · o – da barra só minimiza" : "escondida em todas as páginas";
}

document.getElementById("barToggle").addEventListener("change", async (e) => {
  const { settings = {} } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({ settings: { ...settings, showOverlay: e.target.checked } });
  if (e.target.checked) {
    await chrome.storage.local.remove("overlayHiddenDate");
    await chrome.storage.local.set({ overlayCollapsed: false });
  }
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
