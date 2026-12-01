/**
 * Motor de geração de buscas humanas (pt-BR)
 *
 * Gera consultas que uma pessoa real no Brasil faria: frases completas, com cidades, times,
 * pratos, produtos etc. Evita repetir termos usados nos últimos dias (histórico em storage).
 */

import { randomInt } from "./helpers.js";

const pick = arr => arr[randomInt(0, arr.length - 1)];

const CIDADES = ["são paulo", "rio de janeiro", "belo horizonte", "curitiba", "porto alegre", "salvador",
  "recife", "fortaleza", "brasília", "goiânia", "campinas", "florianópolis", "manaus", "belém", "vitória"];
const TIMES = ["flamengo", "palmeiras", "corinthians", "são paulo", "santos", "grêmio", "internacional",
  "atlético mineiro", "cruzeiro", "botafogo", "fluminense", "vasco", "bahia", "fortaleza"];
const PRATOS = ["bolo de cenoura", "feijoada", "strogonoff de frango", "pão de queijo", "lasanha",
  "escondidinho de carne seca", "brigadeiro de colher", "torta de limão", "moqueca de peixe",
  "frango na airfryer", "arroz carreteiro", "pudim de leite condensado", "panqueca de carne moída"];
const JOGOS = ["gta 6", "forza horizon 5", "halo infinite", "starfield", "minecraft", "ea fc 26",
  "call of duty", "fortnite", "hollow knight silksong", "elden ring", "the elder scrolls", "fable"];
const PRODUTOS = ["air fryer", "smart tv 55 polegadas", "fone bluetooth", "controle xbox", "ssd 1tb",
  "geladeira frost free", "notebook i5", "cadeira gamer", "ventilador de teto", "celular samsung"];
const COMO = ["tirar mancha de roupa branca", "fazer imposto de renda", "limpar tênis branco",
  "economizar energia elétrica", "tirar segunda via do rg", "plantar manjericão em vaso",
  "fazer café coado", "aumentar o sinal do wifi", "consultar cpf", "trocar pneu do carro",
  "fazer currículo", "congelar feijão", "tirar a cnh", "limpar air fryer"];
const SOLTAS = ["cotação do dólar hoje", "resultado da mega sena", "horóscopo do dia", "feriados 2026",
  "salário mínimo 2026", "calendário do bolsa família", "filmes em cartaz", "lançamentos netflix",
  "xbox game pass novidades", "jogos grátis xbox", "tabela do brasileirão", "preço da gasolina",
  "promoções xbox store", "programação da tv hoje", "notícias de hoje", "fases da lua"];

const TEMPLATES = [
  () => `previsão do tempo ${pick(CIDADES)}`,
  () => `clima em ${pick(CIDADES)} amanhã`,
  () => `${pick(TIMES)} x ${pick(TIMES)}`,
  () => `próximo jogo do ${pick(TIMES)}`,
  () => `notícias ${pick(TIMES)}`,
  () => `receita de ${pick(PRATOS)}`,
  () => `${pick(PRATOS)} fácil`,
  () => `como ${pick(COMO)}`,
  () => `${pick(JOGOS)} game pass`,
  () => `${pick(JOGOS)} dicas`,
  () => `data de lançamento ${pick(JOGOS)}`,
  () => `${pick(PRODUTOS)} preço`,
  () => `melhor ${pick(PRODUTOS)} custo benefício`,
  () => `o que fazer em ${pick(CIDADES)}`,
  () => pick(SOLTAS),
  () => pick(SOLTAS)
];

/**
 * Gera um termo de busca realista
 */
export function generateSearchTerm() {
  let term = pick(TEMPLATES)();
  // Evita "flamengo x flamengo"
  const parts = term.split(" x ");
  if (parts.length === 2 && parts[0] === parts[1]) term = `${parts[0]} ao vivo`;
  // Pessoas às vezes escrevem com inicial maiúscula
  if (Math.random() < 0.15) term = term[0].toUpperCase() + term.slice(1);
  return term;
}

/**
 * Gera uma lista de termos únicos para o dia, evitando os já usados recentemente.
 * @param {number} count - Quantidade de buscas
 * @param {string[]} recent - termos usados nos últimos dias
 */
export function generateDailySearches(count, recent = []) {
  const avoid = new Set(recent.map(t => t.toLowerCase()));
  const terms = new Set();
  let attempts = 0;
  while (terms.size < count && attempts < count * 100) {
    const t = generateSearchTerm();
    if (!avoid.has(t.toLowerCase())) terms.add(t);
    attempts++;
  }
  return Array.from(terms);
}

/**
 * Embaralha um array (Fisher-Yates)
 */
export function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
