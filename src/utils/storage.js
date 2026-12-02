/**
 * Helpers de chrome.storage
 *
 * Fonte da verdade dos pontos = dashboard oficial (via snapshot do content script).
 * O storage local é só cache + dados próprios da extensão (streak, troféus, histórico).
 */

import { DEFAULT_SETTINGS, LEVELS, TASK_KEYS } from "./constants.js";
import { todayString, yesterdayString } from "./helpers.js";

const STORAGE_KEYS = {
  DATA: "rewardsData",
  SETTINGS: "settings"
};

function emptyTasks() {
  return Object.fromEntries(Object.values(TASK_KEYS).map(k => [k, false]));
}

/**
 * Dados padrão na primeira instalação
 */
function getDefaultData() {
  return {
    pointsToday: 0,
    totalPoints: 0,
    level: LEVELS.MEMBRO,
    levelRaw: null,              // nome do nível como veio da Microsoft (debug)
    levelProgress: null,         // { current, max } pontos do mês rumo ao próximo nível, se o dashboard informar
    streaks: {},                 // { bing: { days, todayDone }, dailyset: ..., ... } do dashboard
    pointsToClaim: null,         // { points, expiresAt } pontos esperando "reivindicar" (expiram!)
    levelUp: [],                 // atividades para subir de nível (página /earn)
    dailyGoal: 50,
    searchProgress: { current: 0, max: 0 },
    dailySet: { completed: 0, total: 0, pointsEarned: 0, pointsMax: 0 },
    moreActivities: null,        // { completed, total, pointsEarned, pointsMax, items[] } "Continuar ganhando" do /earn
    tasks: emptyTasks(),
    streak: 0,
    currentDay: todayString(),   // dia a que pointsToday/tasks se referem
    rewardsDayEndsAt: null,      // ms: quando o dia do Rewards acaba (do dashboard; 01:00 BRT)
    lastActivityDate: null,      // último dia com atividade real (para o streak)
    lastSync: null,              // ISO da última sincronização com o dashboard
    syncError: null,             // mensagem do último erro de sincronização
    needsLogin: false,           // true quando o dashboard indicou que o usuário está deslogado
    trophies: [],
    history: [],                 // { date: "YYYY-MM-DD", points: number }
    createdAt: new Date().toISOString()
  };
}

/**
 * Retorna os dados principais do usuário (com campos novos preenchidos por padrão)
 */
export async function getData() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.DATA);
  const stored = result[STORAGE_KEYS.DATA] || {};
  const defaults = getDefaultData();
  return {
    ...defaults,
    ...stored,
    tasks: { ...defaults.tasks, ...(stored.tasks || {}) }
  };
}

export async function setData(data) {
  await chrome.storage.local.set({ [STORAGE_KEYS.DATA]: data });
}

export async function updateData(partial) {
  const current = await getData();
  const updated = { ...current, ...partial };
  await setData(updated);
  return updated;
}

export async function getSettings() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(result[STORAGE_KEYS.SETTINGS] || {}) };
}

export async function setSettings(settings) {
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
}

/**
 * Virada de dia: zera os dados "do dia" e guarda o dia anterior no histórico.
 * NÃO conta streak aqui (antes contava só por abrir o navegador — erro registrado no CLAUDE.md).
 * Se o último dia com atividade ficou para trás de ontem, o streak quebra (vai a 0).
 */
export async function resetDailyTasksIfNeeded() {
  const data = await getData();
  const today = todayString();

  // O dia do Rewards vira em `rewardsDayEndsAt` (01:00 em Brasília), não à meia-noite local.
  // Enquanto não passar desse horário, é o mesmo dia — mesmo que a data local já tenha mudado.
  if (data.rewardsDayEndsAt) {
    if (Date.now() < data.rewardsDayEndsAt) return data;
  } else if (data.currentDay === today) {
    return data;
  }

  const history = [...(data.history || [])];
  if (data.currentDay && data.pointsToday > 0) {
    history.push({ date: data.currentDay, points: data.pointsToday });
  }

  const streakAlive = data.lastActivityDate === today || data.lastActivityDate === yesterdayString();

  const updated = {
    ...data,
    pointsToday: 0,
    searchProgress: { current: 0, max: data.searchProgress?.max || 0 },
    dailySet: { completed: 0, total: 0, pointsEarned: 0, pointsMax: 0 },
    moreActivities: null,
    today: null,
    tasks: emptyTasks(),
    streak: streakAlive ? data.streak : 0,
    currentDay: today,
    rewardsDayEndsAt: null,      // volta a ser conhecido no próximo sync
    history: history.slice(-90)
  };

  await setData(updated);
  return updated;
}

/**
 * Registra atividade real hoje e atualiza o streak (no máximo +1 por dia).
 */
export function withActivityToday(data) {
  const today = todayString();
  if (data.lastActivityDate === today) return data;
  const streak = data.lastActivityDate === yesterdayString() ? (data.streak || 0) + 1 : 1;
  return { ...data, streak, lastActivityDate: today };
}

/**
 * Aplica um snapshot já normalizado (ver dashboard-parser.js) aos dados locais.
 */
export async function applyDashboardSnapshot(snapshot) {
  let data = await resetDailyTasksIfNeeded();

  const tasks = { ...data.tasks };
  if (snapshot.searchProgress.max > 0) {
    tasks[TASK_KEYS.SEARCHES] = snapshot.searchProgress.current >= snapshot.searchProgress.max;
  }
  if (snapshot.dailySet.total > 0) {
    tasks[TASK_KEYS.DAILY_SET] = snapshot.dailySet.completed >= snapshot.dailySet.total;
  }

  data = {
    ...data,
    totalPoints: snapshot.availablePoints ?? data.totalPoints,
    pointsToday: snapshot.pointsToday ?? data.pointsToday,
    level: snapshot.level ?? data.level,
    levelRaw: snapshot.levelRaw ?? data.levelRaw,
    levelProgress: snapshot.levelProgress ?? null,
    levelTarget: snapshot.levelTarget ?? null,
    rewardsDayEndsAt: snapshot.dayEndsAt ?? data.rewardsDayEndsAt ?? null,
    streaks: snapshot.streaks || {},
    pointsToClaim: snapshot.pointsToClaim || null,
    levelUp: snapshot.levelUp || [],
    searchProgress: snapshot.searchProgress,
    dailySet: snapshot.dailySet,
    // /earn pode falhar sozinho: aí mantém o último valor (se for do mesmo dia; a virada zera)
    moreActivities: snapshot.moreActivities ?? data.moreActivities ?? null,
    today: snapshot.today ?? null,             // { earned, max, parts[] } pontos de hoje (soma das fontes do Rewards)
    monthEarned: snapshot.monthEarned ?? data.monthEarned ?? null,
    dailyStreak: snapshot.dailyStreak ?? null,
    stampBonus: snapshot.stampBonus ?? null,
    monthlyBonuses: snapshot.monthlyBonuses || [],
    tasks,
    lastSync: new Date().toISOString(),
    syncError: null,
    needsLogin: false
  };

  if ((snapshot.pointsToday || 0) > 0) {
    data = withActivityToday(data);
  }

  await setData(data);
  return data;
}

export async function setSyncError(message, needsLogin = false) {
  return updateData({ syncError: message, needsLogin });
}
