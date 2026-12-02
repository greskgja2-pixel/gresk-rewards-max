/**
 * Parser do dashboard NOVO do Microsoft Rewards (Next.js, 2026).
 *
 * ✅ Verificado na conta BR em 2026-11-30:
 * - `/api/getuserinfo` NÃO funciona mais (redireciona → fetch falha).
 * - Os dados vêm embutidos no HTML das páginas como "flight data" do React Server Components:
 *   `<script>self.__next_f.push([1,"<string JSON>"])</script>`. Concatenando as strings,
 *   aparecem objetos `"type":"<nome>","model":{...}` com os dados de cada card.
 *
 * Fontes:
 * - /dashboard → `{"balance":8010,"level":1}`, models membership, dailyset, streak, pointsclaim...
 * - /earn      → model `pointbreakdown` com `pointsCounters.pc.{progress,max}` (pesquisas de hoje)
 *               e models `levelup` (atividades para subir de nível).
 *
 * Função pura (sem chrome.*) para ser testável com node.
 */

import { LEVELS } from "./constants.js";

const LEVEL_BY_NUMBER = { 1: LEVELS.MEMBRO, 2: LEVELS.PRATA, 3: LEVELS.OURO };

const num = v => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const undef = v => (v === "$undefined" ? undefined : v);

/** "$D2026-12-01T04:00:00.000Z" → timestamp (ms) ou null */
export function parseRewardsDate(v) {
  if (typeof v !== "string") return null;
  const t = Date.parse(v.replace(/^\$D/, ""));
  return Number.isFinite(t) ? t : null;
}

function mmddyyyyUTC(d) {
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

/**
 * Extrai e concatena as strings de `self.__next_f.push([1,"..."])` de um HTML.
 */
export function extractFlight(html) {
  const parts = [];
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  let m;
  while ((m = re.exec(html))) {
    try { parts.push(JSON.parse(m[1])); } catch { /* chunk inválido: ignora */ }
  }
  return parts.join("");
}

/** Lê o objeto/array JSON que começa em `start` (contando chaves/colchetes, respeitando strings). */
function objectAt(text, start) {
  let depth = 0, inStr = false, esc = false;
  for (let j = start; j < text.length; j++) {
    const c = text[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return text.slice(start, j + 1);
    }
  }
  return null;
}

/**
 * Todos os models de um tipo: `"type":"<type>","model":{...}`
 */
export function findModels(flight, type) {
  const out = [];
  const marker = `"type":"${type}","model":`;
  let i = flight.indexOf(marker);
  while (i >= 0) {
    const raw = objectAt(flight, i + marker.length);
    if (raw) {
      try { out.push(JSON.parse(raw)); } catch { /* ignora */ }
    }
    i = flight.indexOf(marker, i + marker.length);
  }
  return out;
}

/**
 * "Continuar ganhando" (Mais atividades) do /earn: `"activityCards":[{title, points, isCompleted, ...}]`.
 * ✅ 2026-12-01: é a mesma lista que a extensão oficial mostra (morePromotions do panelflyout).
 * Só entram cartões que dão pontos e não são propaganda (`isPromotional: true` = banners, ex. Image Creator).
 */
export function parseMoreActivities(flight) {
  const marker = '"activityCards":';
  const i = (flight || "").indexOf(marker);
  if (i < 0) return null;
  let cards;
  try { cards = JSON.parse(objectAt(flight, i + marker.length)); } catch { return null; }
  if (!Array.isArray(cards)) return null;
  const items = cards
    .filter(c => c && num(c.points) > 0 && undef(c.isPromotional) !== true && undef(c.isLocked) !== true)
    .map(c => ({
      title: String(c.title || ""),
      description: String(undef(c.description) || ""),
      points: num(c.points),
      complete: c.isCompleted === true
    }));
  return {
    completed: items.filter(i => i.complete).length,
    total: items.length,
    pointsEarned: items.filter(i => i.complete).reduce((a, i) => a + i.points, 0),
    pointsMax: items.reduce((a, i) => a + i.points, 0),
    items
  };
}

/** Lista os tipos de model presentes (para debug / aprender mudanças da Microsoft). */
export function listModelTypes(flight) {
  const types = {};
  const re = /"type":"([a-zA-Z]+)","model":/g;
  let m;
  while ((m = re.exec(flight))) types[m[1]] = (types[m[1]] || 0) + 1;
  return types;
}

/**
 * @param {{ dashboard?: string, earn?: string }} flights  flight data já extraído de cada página
 * @param {string} dateKey  data local MM/DD/YYYY (formato de dailySetItems[].date)
 * @returns {{ ok: boolean, snapshot?: object, warnings: string[], shape: object, loggedOut?: boolean }}
 */
export function parseRewards(flights, dateKey) {
  const warnings = [];
  const dash = flights.dashboard || "";
  const earn = flights.earn || "";
  const all = dash + "\n" + earn;
  const shape = { dashboard: listModelTypes(dash), earn: listModelTypes(earn) };

  // Saldo + nível do cabeçalho: {"balance":8010,"level":1}
  const bal = /"balance":(\d+),"level":(\d)/.exec(all);
  const membership = findModels(all, "membership")[0]?.membership;

  if (!bal && !membership) {
    // Sem saldo e sem nível = página de boas-vindas/login
    return { ok: false, loggedOut: true, warnings: ["saldo e nível não encontrados (deslogado?)"], shape };
  }

  const availablePoints = bal ? num(bal[1]) : null;
  if (availablePoints == null) warnings.push("saldo (balance) não encontrado");

  const levelNum = membership?.level ?? (bal ? num(bal[2]) : null);
  const level = LEVEL_BY_NUMBER[levelNum] || null;
  if (!level) warnings.push(`nível não reconhecido: ${levelNum}`);

  const levelProgress = membership && membership.pointsRequirement
    ? { current: num(membership.pointsProgress), max: num(membership.pointsRequirement) }
    : null;
  const pointsPerSearch = num(membership?.pointsPerSearch) || 3;
  // Nível que o progresso mensal está mirando (pode não ser o "próximo": ex. 116/750 rumo ao Ouro)
  const levelTarget = LEVEL_BY_NUMBER[num(membership?.targetLevel)] || null;

  // Pesquisas de hoje (página /earn)
  const counters = findModels(earn || all, "pointbreakdown")[0]?.pointsCounters;
  let searchProgress = { current: 0, max: 0 };
  let pointsToday = null;
  if (counters) {
    const pc = counters.pc || {};
    const mobile = counters.mobile || {};
    searchProgress = {
      current: num(pc.progress) + num(mobile.progress),
      max: num(pc.max) + num(mobile.max)
    };
    pointsToday = counters.totalPoints != null ? num(counters.totalPoints) : null;
  } else {
    warnings.push("pointbreakdown (pesquisas de hoje) não encontrado");
  }

  // Fim do "dia do Rewards": models trazem `expiresAt: "$D2026-12-01T04:00:00.000Z"`
  // (✅ BR: 04:00 UTC = 01:00 de Brasília — NÃO é meia-noite local).
  const ds = findModels(all, "dailyset")[0];
  const rawExpires = ds?.expiresAt || findModels(all, "streak")[0]?.expiresAt;
  const dayEndsAt = parseRewardsDate(rawExpires);

  // Chave do dia do Rewards (MM/DD/YYYY): data UTC do início do período (fim − 24 h)
  const rewardsKey = dayEndsAt ? mmddyyyyUTC(new Date(dayEndsAt - 24 * 3600 * 1000)) : null;

  // Daily Set
  const allItems = Array.isArray(ds?.dailySetItems) ? ds.dailySetItems : [];
  let items = allItems.filter(it => it?.date === rewardsKey);
  if (!items.length) items = allItems.filter(it => it?.date === dateKey);
  if (!items.length && allItems.length) {
    warnings.push(`Daily Set sem itens de ${dateKey} (datas: ${[...new Set(allItems.map(i => i.date))].join(", ")})`);
    items = allItems;
  }
  if (!ds) warnings.push("dailyset não encontrado");
  const dailySet = {
    completed: items.filter(i => i.isCompleted === true).length,
    total: items.length,
    pointsEarned: items.filter(i => i.isCompleted === true).reduce((a, i) => a + num(i.points), 0),
    pointsMax: items.reduce((a, i) => a + num(i.points), 0),
    streakDays: num(ds?.streak?.completedDays),
    items: items.map(i => ({
      title: String(i.title || ""),
      complete: i.isCompleted === true,
      points: num(i.points),
      url: typeof i.destination === "string" ? i.destination : null
    }))
  };

  // Séries (streaks) por parceiro: bing, edge, bingapp, visualsearch...
  const streaks = {};
  for (const s of findModels(all, "streak")) {
    const st = s.streak;
    if (!st?.partner || streaks[st.partner]) continue;
    streaks[st.partner] = {
      days: num(st.completedDays),
      todayDone: st.isCurrentDayCompleted === true,
      enabled: st.isEnabled !== false,
      done: num(st.activitiesCompleted),
      total: num(st.activitiesTotal)
    };
  }

  // Pontos para reivindicar (expiram!)
  const claim = findModels(all, "pointsclaim")[0]?.pointClaim;
  const pointsToClaim = claim && num(claim.points) > 0
    ? {
        points: num(claim.points),
        expiresAt: (claim.entries || [])
          .map(e => undef(e.expiryDate))
          .filter(Boolean)
          .sort()[0] || null
      }
    : null;

  // Atividades de subida de nível (página /earn)
  const levelUp = findModels(earn, "levelup")
    .map(m => m.levelUpActivity)
    .filter(a => a && a.display !== false)
    .map(a => ({
      activity: a.activity,
      title: String(a.title || ""),
      days: num(undef(a.days)),
      daysMax: num(undef(a.daysMax)),
      completed: a.isCompleted === true,
      inProgress: a.isInProgress === true
    }));

  // Mais atividades ("Continuar ganhando", página /earn)
  const moreActivities = earn ? parseMoreActivities(earn) : null;
  if (earn && !moreActivities) warnings.push("activityCards (Continuar ganhando) não encontrado");

  return {
    ok: true,
    warnings,
    shape,
    snapshot: {
      availablePoints, pointsToday, level, levelRaw: levelNum != null ? `nível ${levelNum}` : null,
      dayEndsAt, levelProgress, levelTarget, pointsPerSearch, searchProgress, dailySet, streaks, pointsToClaim, levelUp,
      moreActivities
    }
  };
}
