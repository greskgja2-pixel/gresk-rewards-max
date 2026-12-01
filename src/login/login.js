/**
 * Tela "Fazer login" – Gresk Rewards MAX
 * Leva o usuário ao dashboard oficial na MESMA aba; a Microsoft mostra o botão Entrar.
 * Depois do login, o content script sincroniza sozinho e o SW notifica.
 */

import { URLS } from "../utils/constants.js";

document.getElementById("btnLogin").addEventListener("click", async () => {
  const tab = await chrome.tabs.getCurrent();
  // Marca esta aba como "aguardando login" para o SW avisar quando sincronizar
  await chrome.runtime.sendMessage({ type: "LOGIN_STARTED", tabId: tab?.id });
  window.location.href = URLS.REWARDS_DASHBOARD;
});
