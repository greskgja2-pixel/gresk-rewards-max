/**
 * Funções auxiliares gerais
 */

/**
 * Delay aleatório entre min e max (em segundos)
 */
export function randomDelay(minSeconds, maxSeconds) {
  const ms = (Math.random() * (maxSeconds - minSeconds) + minSeconds) * 1000;
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Gera um número aleatório inteiro entre min e max (inclusive)
 */
export function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Formata número de pontos
 */
export function formatPoints(points) {
  return Number(points || 0).toLocaleString("pt-BR");
}

/**
 * Data LOCAL no formato YYYY-MM-DD.
 * Não usar toISOString(): é UTC e no Brasil (UTC-3) o dia "vira" às 21h.
 */
export function localDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Retorna a data de hoje (local) no formato YYYY-MM-DD
 */
export function todayString() {
  return localDateString();
}

/**
 * Retorna a data de ontem (local) no formato YYYY-MM-DD
 */
export function yesterdayString() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return localDateString(d);
}

/**
 * Data local no formato MM/DD/YYYY (formato das chaves de dailySetPromotions no JSON do Rewards)
 */
export function rewardsDateKey(date = new Date()) {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${m}/${d}/${date.getFullYear()}`;
}

/**
 * Verifica se uma data é hoje
 */
export function isToday(dateStr) {
  return dateStr === todayString();
}

/**
 * Abre uma URL em nova aba
 */
export async function openTab(url, active = true) {
  return chrome.tabs.create({ url, active });
}

/**
 * Envia notificação
 */
export function sendNotification(title, message, id = null) {
  const options = {
    type: "basic",
    iconUrl: "src/assets/icons/icon128.png",
    title,
    message,
    priority: 1
  };

  if (id) {
    chrome.notifications.create(id, options);
  } else {
    chrome.notifications.create(options);
  }
}

/**
 * Log interno (só aparece no console do service worker / content)
 */
export function log(...args) {
  console.log("[Gresk Rewards MAX]", ...args);
}
