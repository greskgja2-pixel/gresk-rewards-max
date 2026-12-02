/**
 * Atualizações pela nuvem – Gresk Rewards MAX
 *
 * Extensões "carregadas sem compactação" não se atualizam sozinhas. Então:
 * 1. Publicamos no GitHub um `update.json` com a versão mais nova.
 * 2. A extensão consulta esse arquivo (ao instalar/recarregar, ao abrir o navegador, a cada 1 h e ao abrir o
 *    popup se a última consulta tiver mais de 10 min). Só faz um GET público:
 *    nenhum dado do usuário é enviado.
 * 3. Se houver versão maior que a do manifest → selo "NEW" no ícone, notificação (1x por versão),
 *    aviso no popup e na barra. A página src/update/update.html explica como atualizar.
 *
 * Usado só pelo service worker (usa chrome.* e fetch).
 */

import { UPDATE } from "./constants.js";

const STORAGE_KEY = "updateInfo";
const NOTIFICATION_ID = "gresk-update-available";

/** "1.10.0" > "1.9.3" → 1 ; iguais → 0 ; menor → -1 */
export function compareVersions(a, b) {
  const pa = String(a).split(".").map(n => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

export async function getUpdateInfo() {
  const { [STORAGE_KEY]: info } = await chrome.storage.local.get(STORAGE_KEY);
  return info || null;
}

async function setBadge(available) {
  try {
    await chrome.action.setBadgeText({ text: available ? "NEW" : "" });
    if (available) await chrome.action.setBadgeBackgroundColor({ color: "#ff3cac" });
  } catch { /* sem action (ex.: testes) */ }
}

/**
 * Consulta o update.json. Retorna o objeto salvo em storage.
 * @param {{ notify?: boolean }} opts  notify=false para checagens manuais (sem notificação)
 */
export async function checkForUpdate({ notify = true } = {}) {
  const current = chrome.runtime.getManifest().version;
  const previous = await getUpdateInfo();

  let remote;
  try {
    // cache-buster: o raw do GitHub tem cache de alguns minutos
    const res = await fetch(`${UPDATE.infoUrl}?t=${Date.now()}`, { cache: "no-store", credentials: "omit" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    remote = await res.json();
  } catch (err) {
    const info = { ...(previous || {}), current, checkedAt: new Date().toISOString(), error: err.message };
    await chrome.storage.local.set({ [STORAGE_KEY]: info });
    return info;
  }

  const latest = String(remote.version || "0.0.0");
  const available = compareVersions(latest, current) > 0;
  const info = {
    available,
    current,
    latest,
    notes: Array.isArray(remote.notes) ? remote.notes.map(String).slice(0, 10) : [],
    download: typeof remote.download === "string" ? remote.download : UPDATE.downloadUrl,
    releasedAt: remote.releasedAt || null,
    checkedAt: new Date().toISOString(),
    error: null,
    notifiedVersion: previous?.notifiedVersion || null
  };

  if (available && notify && info.notifiedVersion !== latest) {
    chrome.notifications.create(NOTIFICATION_ID, {
      type: "basic",
      iconUrl: "src/assets/icons/icon128.png",
      title: `🚀 Gresk Rewards MAX ${latest} disponível!`,
      message: info.notes[0] || "Clique para ver como atualizar.",
      priority: 2
    });
    info.notifiedVersion = latest;
  }

  await chrome.storage.local.set({ [STORAGE_KEY]: info });
  await setBadge(available);
  return info;
}

export function openUpdatePage() {
  const url = chrome.runtime.getURL("src/update/update.html");
  return chrome.tabs.query({ url }).then(([tab]) =>
    tab ? chrome.tabs.update(tab.id, { active: true }) : chrome.tabs.create({ url, active: true })
  );
}

export function registerUpdateNotificationClick() {
  chrome.notifications.onClicked.addListener((id) => {
    if (id === NOTIFICATION_ID) {
      openUpdatePage();
      chrome.notifications.clear(id);
    }
  });
}
