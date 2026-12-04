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

/**
 * Painel de Rewards do Bing (`www.bing.com/rewards/panelflyout?partnerId=BrowserExtensions`), o mesmo que a
 * extensão oficial mostra. Usado no **Edge**, que bloqueia extensões no rewards.bing.com (erro 30 no CLAUDE.md).
 * ✅ 2026-12-03 (Edge do usuário): `window.flyoutViewModel = {...}` → flyoutResult.userStatus.{availablePoints,
 * counters.PCSearch[]}, dailySetPromotions {"MM/DD/YYYY": [...]}, morePromotions[], streakPromotion.activityProgress.
 * Não traz nível, séries por parceiro nem bônus: esses campos ficam de fora do snapshot (o SW mantém os antigos).
 * @param {string} html  HTML da página panelflyout
 */
export function parsePanelFlyout(html, now = Date.now()) {
  const text = html || "";
  const i = text.indexOf("flyoutViewModel");
  let vm = null;
  if (i >= 0) {
    const raw = objectAt(text, text.indexOf("{", i));
    try { vm = raw ? JSON.parse(raw) : null; } catch { vm = null; }
  }
  const fr = vm?.flyoutResult;
  const us = fr?.userStatus;
  const shape = { source: "panelflyout", keys: fr ? Object.keys(fr).length : 0 };
  if (!us || us.isRewardsUser === false || us.availablePoints == null) {
    return { ok: false, loggedOut: true, warnings: ["panelflyout sem userStatus (deslogado?)"], shape };
  }

  const sum = arr => (Array.isArray(arr) ? arr : []).reduce(
    (a, x) => ({ cur: a.cur + num(x?.pointProgress), max: a.max + num(x?.pointProgressMax) }), { cur: 0, max: 0 });
  const pc = sum(us.counters?.PCSearch), mob = sum(us.counters?.MobileSearch);
  const searchProgress = { current: pc.cur + mob.cur, max: pc.max + mob.max };

  // Fim do dia do Rewards no BR: 04:00 UTC (01:00 de Brasília) — confirmado no dashboard (seção 4)
  const d = new Date(now);
  let dayEndsAt = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 4);
  if (dayEndsAt <= now) dayEndsAt += 24 * 3600 * 1000;
  const key = mmddyyyyUTC(new Date(dayEndsAt - 24 * 3600 * 1000));

  const dsp = fr.dailySetPromotions || {};
  const dsItems = dsp[key] || Object.values(dsp)[0] || [];
  const done = x => x?.complete === true;
  const dailySet = {
    completed: dsItems.filter(done).length,
    total: dsItems.length,
    pointsEarned: dsItems.filter(done).reduce((a, x) => a + num(x.pointProgressMax), 0),
    pointsMax: dsItems.reduce((a, x) => a + num(x.pointProgressMax), 0),
    streakDays: 0,
    items: dsItems.map(x => ({ title: String(x.title || ""), complete: done(x), points: num(x.pointProgressMax), url: x.destinationUrl || null }))
  };

  const moreItems = (fr.morePromotions || [])
    .filter(x => num(x?.pointProgressMax) > 0 && x.isLocked !== true)
    .map(x => ({ title: String(x.title || ""), description: String(x.description || ""), points: num(x.pointProgressMax), complete: done(x) }));
  const moreActivities = moreItems.length ? {
    completed: moreItems.filter(x => x.complete).length,
    total: moreItems.length,
    pointsEarned: moreItems.filter(x => x.complete).reduce((a, x) => a + x.points, 0),
    pointsMax: moreItems.reduce((a, x) => a + x.points, 0),
    items: moreItems
  } : null;

  const sp = fr.streakPromotion;
  const dailyStreak = sp ? { days: num(sp.activityProgress), protectionOn: false, protectionDays: 0 } : null;

  const parts = [];
  if (searchProgress.max > 0) parts.push({ key: "search", label: "Pesquisas", earned: Math.min(searchProgress.current, searchProgress.max), max: searchProgress.max });
  if (dailySet.pointsMax > 0) parts.push({ key: "dailyset", label: "Daily Set", earned: dailySet.pointsEarned, max: dailySet.pointsMax });
  if (moreActivities) parts.push({ key: "more", label: "Mais atividades", earned: moreActivities.pointsEarned, max: moreActivities.pointsMax });
  const today = parts.length ? { earned: parts.reduce((a, x) => a + x.earned, 0), max: parts.reduce((a, x) => a + x.max, 0), parts } : null;

  return {
    ok: true,
    warnings: [],
    shape,
    snapshot: {
      source: "panelflyout",
      availablePoints: num(us.availablePoints),
      pointsToday: today ? today.earned : null,
      today, dayEndsAt, searchProgress, dailySet, moreActivities, dailyStreak
    }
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
  let monthEarned = null;
  if (counters) {
    const pc = counters.pc || {};
    const mobile = counters.mobile || {};
    searchProgress = {
      current: num(pc.progress) + num(mobile.progress),
      max: num(pc.max) + num(mobile.max)
    };
    // ⚠️ 2026-12-02: `totalPoints` é o total do MÊS (igual a pointsHistory.thisMonth.earn), não de hoje (erro 26).
    monthEarned = counters.totalPoints != null ? num(counters.totalPoints) : null;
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

  // Séries (streaks) por parceiro: bing, edge, bingapp (models "streak") + dailyset (dentro do model dailyset).
  // ✅ 2026-12-02: `dailyPoints` = pontos de cada dia da série (ex. edge [5,10,20,30,40,80,120]); o de hoje é
  // dailyPoints[currentDay]. activitiesCompleted/Total = pesquisas, minutos (edge), check-in (bingapp) ou atividades.
  const streaks = {};
  const streakModels = findModels(all, "streak").map(s => s.streak);
  if (ds?.streak) streakModels.push(ds.streak);
  for (const st of streakModels) {
    if (!st?.partner || streaks[st.partner]) continue;
    const pts = Array.isArray(st.dailyPoints) ? st.dailyPoints.map(num) : [];
    const day = num(st.currentDay);
    streaks[st.partner] = {
      days: num(st.completedDays),
      totalDays: num(st.totalDays) || 7,
      todayDone: st.isCurrentDayCompleted === true,
      enabled: st.isEnabled !== false,
      done: num(st.activitiesCompleted),
      total: num(st.activitiesTotal),
      todayPoints: pts[day] ?? null,
      finalBonus: pts.length ? pts[pts.length - 1] : null
    };
  }

  // Texto oficial "Como funciona" de cada série (strings de tradução no flight: "<partner>_SidePanel_HowItWorksBody").
  // ✅ 2026-12-02: bingapp = "Faça logon no Bing em dispositivos móveis, navegue até a seção Recompensas e clique no
  // ícone 'Fazer check-in'..." — usamos o texto da própria Microsoft na ajuda em vez de inventar passo a passo (erro 27).
  for (const partner of Object.keys(streaks)) {
    const re = new RegExp(`"${partner}_SidePanel_HowItWorksBody(?:_[A-Za-z]+)?":("(?:[^"\\\\]|\\\\.)*")`);
    const mm = re.exec(all);
    if (!mm) continue;
    try {
      const txt = JSON.parse(mm[1]).replace(/<[^>]+>/g, " ").replace(/\\"/g, '"').replace(/\s+/g, " ").trim();
      if (txt && txt !== "$undefined") streaks[partner].howItWorks = txt.slice(0, 600);
    } catch { /* ignora */ }
  }

  // Série diária geral (🔥 "1 dia") + selos (2/12 → +1000 pts) — models dailystreak e streakbonus do /dashboard
  const dsk = findModels(all, "dailystreak")[0];
  const dailyStreak = dsk
    ? { days: num(dsk.streakCounter), protectionOn: dsk.streakProtection?.isProtectionOn === true, protectionDays: num(dsk.streakProtection?.remainingDays) }
    : null;
  const sb = findModels(all, "streakbonus")[0]?.bonus;
  const stampBonus = sb && num(sb.activitiesTotal) > 0
    ? { done: num(sb.activityProgress), total: num(sb.activitiesTotal), points: num(sb.streakBonus) }
    : null;

  // Bônus mensais ("Suas vantagens"): Bing Star, subida de nível, pesquisa padrão (Bing como buscador por 14 dias)
  const BONUS = [["starbonus", "star", "Bônus Bing Star"], ["levelbonus", "level", "Bônus mensal de nível"], ["dsebonus", "dse", "Bônus por pesquisa padrão"]];
  const monthlyBonuses = BONUS.map(([type, key, name]) => {
    const b = findModels(all, type)[0]?.bonus;
    if (!b) return null;
    return {
      key, name,
      points: num(b.pointsMax),
      state: String(undef(b.state) || ""),           // "complete" | "pending" | ...
      prevEarned: num(b.prevPointsEarned),
      prevMax: num(b.prevPointsMax),
      daysProgress: b.daysProgress != null ? num(b.daysProgress) : null,
      daysMax: b.daysMax != null ? num(b.daysMax) : null
    };
  }).filter(Boolean);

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

  // Pontos de HOJE = soma do que o Rewards mostra hoje (o próprio Rewards não manda esse número pronto).
  // Fontes: pesquisas + Daily Set + Mais atividades + pontos do dia das séries Edge e app Bing (dailyPoints[currentDay]).
  const todayParts = [];
  if (searchProgress.max > 0) todayParts.push({ key: "search", label: "Pesquisas", earned: Math.min(searchProgress.current, searchProgress.max), max: searchProgress.max });
  if (dailySet.pointsMax > 0) todayParts.push({ key: "dailyset", label: "Daily Set", earned: dailySet.pointsEarned, max: dailySet.pointsMax });
  if (moreActivities?.pointsMax > 0) todayParts.push({ key: "more", label: "Mais atividades", earned: moreActivities.pointsEarned, max: moreActivities.pointsMax });
  for (const [key, label] of [["edge", "Edge"], ["bingapp", "App Bing"]]) {
    const st = streaks[key];
    if (st?.enabled && st.todayPoints > 0) {
      const done = st.todayDone || (st.total > 0 && st.done >= st.total);
      todayParts.push({ key, label, earned: done ? st.todayPoints : 0, max: st.todayPoints });
    }
  }
  const today = todayParts.length
    ? { earned: todayParts.reduce((a, p) => a + p.earned, 0), max: todayParts.reduce((a, p) => a + p.max, 0), parts: todayParts }
    : null;
  const pointsToday = today ? today.earned : null;

  return {
    ok: true,
    warnings,
    shape,
    snapshot: {
      availablePoints, pointsToday, today, monthEarned, level, levelRaw: levelNum != null ? `nível ${levelNum}` : null,
      dayEndsAt, levelProgress, levelTarget, pointsPerSearch, searchProgress, dailySet, streaks, pointsToClaim, levelUp,
      moreActivities, dailyStreak, stampBonus, monthlyBonuses
    }
  };
}
