/**
 * Constantes do Gresk Rewards MAX
 * Valores baseados no sistema oficial Membro / Prata / Ouro no Brasil (2026)
 */

export const LEVELS = {
  MEMBRO: "membro",
  PRATA: "prata",
  OURO: "ouro"
};

export const LEVEL_LIMITS = {
  [LEVELS.MEMBRO]: {
    searchesPerDay: 5,
    pointsPerSearch: 3,
    maxSearchPoints: 15,
    monthlyRequirement: 0
  },
  [LEVELS.PRATA]: {
    searchesPerDay: 10,
    pointsPerSearch: 3,
    maxSearchPoints: 30,
    monthlyRequirement: 500
  },
  [LEVELS.OURO]: {
    searchesPerDay: 20,
    pointsPerSearch: 3,
    maxSearchPoints: 60,
    monthlyRequirement: 750
  }
};

export const DEFAULT_SETTINGS = {
  autoSearch: false,        // desligado por padrão: automação de buscas é opt-in (risco de ban)
  autoStart: true,          // com o modo automático ligado, começa sozinho ao abrir o navegador (2026-12-09)
  humanMode: true,          // sempre true por padrão
  delayMin: 8,              // segundos
  delayMax: 25,
  notifications: true,
  xboxReminders: true,
  dailyReminderHour: 9,     // 09:00
  showOverlay: true,        // barra horizontal nas páginas
  overlayPushPage: true,     // abre espaço na página para a barra não cobrir o site (2026-12-09)
  overlayPosition: "bottom", // "bottom" | "top"
  mode: "minimo-esforco"    // "minimo-esforco" | "maximo"
};

export const TASK_KEYS = {
  SEARCHES: "searches",
  DAILY_SET: "dailySet",
  VISUAL_SEARCH: "visualSearch",
  IMAGE_CREATOR: "imageCreator",
  PUNCH_CARDS: "punchCards",
  XBOX_DAILY: "xboxDaily",
  XBOX_WEEKLY: "xboxWeekly"
};

export const TROPHIES = {
  FIRST_PERFECT_DAY: "first_perfect_day",
  STREAK_7: "streak_7",
  STREAK_30: "streak_30",
  LEVEL_PRATA: "level_prata",
  LEVEL_OURO: "level_ouro",
  POINTS_1000_DAY: "points_1000_day",
  XBOX_WARRIOR: "xbox_warrior",
  FIRST_SEARCH: "first_search"
};

export const TROPHY_LABELS = {
  [TROPHIES.FIRST_PERFECT_DAY]: "Primeiro Dia Perfeito",
  [TROPHIES.STREAK_7]: "7 Dias de Streak",
  [TROPHIES.STREAK_30]: "30 Dias de Streak",
  [TROPHIES.LEVEL_PRATA]: "Chegou na Prata",
  [TROPHIES.LEVEL_OURO]: "Chegou no Ouro",
  [TROPHIES.POINTS_1000_DAY]: "1000 pontos em um dia",
  [TROPHIES.XBOX_WARRIOR]: "Xbox Warrior",
  [TROPHIES.FIRST_SEARCH]: "Primeira Busca"
};

// Termos base para buscas humanas (português BR)
export const SEARCH_TOPICS = {
  noticias: ["notícias de hoje", "últimas notícias brasil", "notícias tecnologia", "notícias esportes"],
  clima: ["previsão do tempo", "clima hoje", "temperatura agora"],
  jogos: ["gta vi", "xbox game pass", "jogos xbox series x", "lançamentos jogos 2026"],
  entretenimento: ["filmes em cartaz", "séries netflix", "música top brasil"],
  utilidade: ["cotação dólar", "horóscopo de hoje", "receitas fáceis", "como fazer"],
  xbox: ["xbox rewards", "game pass ultimate", "microsoft store", "xbox series x"]
};

export const URLS = {
  REWARDS_DASHBOARD: "https://rewards.bing.com/",
  // Botão "Entrar" do próprio Rewards: se a conta Microsoft já está no navegador, entra direto
  REWARDS_LOGIN: "https://rewards.bing.com/auth/login?ru=%2Fdashboard",
  REWARDS_DASHBOARD_ALT: "https://rewards.microsoft.com/",
  BING: "https://www.bing.com/",
  BING_SEARCH: "https://www.bing.com/search?q="
};

/**
 * Links do criador (Gresk). Botão só aparece se o link estiver preenchido.
 * - youtube / instagram: URL completa do canal/perfil
 * - paypal: link do PayPal.me (ex.: https://www.paypal.com/paypalme/SEU_USUARIO)
 * - mercadoPago: link de pagamento do Mercado Pago (ex.: https://link.mercadopago.com.br/SEU_LINK)
 * - pix: chave Pix (e-mail, celular ou aleatória) — mostrada na página de doação com botão "copiar"
 */
/**
 * Modo navegação (pedido do usuário 2026-12-08): sites de games/notícias abertos para a série
 * "Navegar no Edge" (30 min/dia). Todos responderam 200 em 2026-12-08. Nada de domínio Microsoft
 * (a barra não roda lá e é onde a Microsoft monitora).
 */
export const BROWSE_SITES = [
  "https://www.adrenaline.com.br/",
  "https://br.ign.com/",
  "https://jovemnerd.com.br/",
  "https://www.gamevicio.com/",
  "https://www.estadao.com.br/tecmundo/voxel/",
  "https://ge.globo.com/esports/",
  "https://www.eurogamer.pt/"
];
export const BROWSE_MINUTES = 30;

export const CREATOR_LINKS = {
  youtube: "https://www.youtube.com/@otacilioNetogja",
  instagram: "https://www.instagram.com/greskgja/",
  paypal: "",
  mercadoPago: "",
  pix: "9692080e-3323-4512-958a-7c5fee3a1686"   // chave aleatória
};

export function hasDonationOption() {
  return Boolean(CREATOR_LINKS.paypal || CREATOR_LINKS.mercadoPago || CREATOR_LINKS.pix);
}

/**
 * Atualizações pela nuvem (GitHub). O update.json fica na raiz do repositório.
 * Para lançar versão nova: subir "version" no manifest.json E no update.json, e publicar (git push).
 */
const REPO = "greskgja2-pixel/gresk-rewards-max";
export const UPDATE = {
  repoUrl: `https://github.com/${REPO}`,
  infoUrl: `https://raw.githubusercontent.com/${REPO}/main/update.json`,
  downloadUrl: `https://github.com/${REPO}/archive/refs/heads/main.zip`,
  checkEveryMinutes: 60     // 6 h era muito: o usuário só via a versão nova clicando no rodapé
};
