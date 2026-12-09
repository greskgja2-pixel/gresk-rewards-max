/**
 * Página de opções – Gresk Rewards MAX
 */

import { DEFAULT_SETTINGS } from "../utils/constants.js";

const els = {
  autoSearch: document.getElementById("autoSearch"),
  autoStart: document.getElementById("autoStart"),
  humanMode: document.getElementById("humanMode"),
  delayMin: document.getElementById("delayMin"),
  delayMax: document.getElementById("delayMax"),
  notifications: document.getElementById("notifications"),
  xboxReminders: document.getElementById("xboxReminders"),
  mode: document.getElementById("mode"),
  showOverlay: document.getElementById("showOverlay"),
  overlayPosition: document.getElementById("overlayPosition"),
  overlayPushPage: document.getElementById("overlayPushPage"),
  btnSave: document.getElementById("btnSave"),
  btnReset: document.getElementById("btnReset")
};

async function loadSettings() {
  const result = await chrome.storage.local.get("settings");
  const settings = { ...DEFAULT_SETTINGS, ...(result.settings || {}) };

  els.autoSearch.checked = settings.autoSearch;
  els.autoStart.checked = settings.autoStart !== false;
  els.humanMode.checked = true; // sempre true
  els.delayMin.value = settings.delayMin;
  els.delayMax.value = settings.delayMax;
  els.notifications.checked = settings.notifications;
  els.xboxReminders.checked = settings.xboxReminders;
  els.mode.value = settings.mode || "minimo-esforco";
  els.showOverlay.checked = settings.showOverlay !== false;
  els.overlayPosition.value = settings.overlayPosition || "bottom";
  els.overlayPushPage.checked = settings.overlayPushPage !== false;
}

async function saveSettings() {
  const settings = {
    autoSearch: els.autoSearch.checked,
    autoStart: els.autoStart.checked,
    humanMode: true,
    delayMin: Number(els.delayMin.value) || 8,
    delayMax: Number(els.delayMax.value) || 25,
    notifications: els.notifications.checked,
    xboxReminders: els.xboxReminders.checked,
    mode: els.mode.value,
    showOverlay: els.showOverlay.checked,
    overlayPosition: els.overlayPosition.value,
    overlayPushPage: els.overlayPushPage.checked,
    dailyReminderHour: DEFAULT_SETTINGS.dailyReminderHour
  };

  // Validação simples
  if (settings.delayMin >= settings.delayMax) {
    alert("O delay mínimo deve ser menor que o máximo.");
    return;
  }

  await chrome.storage.local.set({ settings });
  alert("Configurações salvas com sucesso!");
}

async function resetSettings() {
  if (confirm("Restaurar todas as configurações para o padrão?")) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
    await loadSettings();
    alert("Configurações restauradas.");
  }
}

els.btnSave.addEventListener("click", saveSettings);
els.btnReset.addEventListener("click", resetSettings);

document.addEventListener("DOMContentLoaded", loadSettings);
