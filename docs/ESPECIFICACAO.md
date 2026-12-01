# Especificação Técnica – Gresk Rewards MAX

## 1. Contexto do Brasil (2026)

### Sistema de níveis
- **Membro** (padrão)
- **Prata** → 500+ pontos no mês calendário
- **Ouro** → 750+ pontos + 2 atividades de level-up (ex: 7 dias seguidos de pesquisa ou Daily Set)

### Limites de pesquisa (oficial)
- 3 pontos por pesquisa qualificada
- Membro: 5 pesquisas = 15 pts/dia
- Prata: 10 pesquisas = 30 pts/dia
- Ouro: 20 pesquisas = 60 pts/dia
- **PC + Mobile compartilham o mesmo contador**

### Outras fontes importantes
- Daily Set (quiz + poll + tarefa de busca)
- Visual Search
- Image Creator streak
- Punch cards / Explore
- Bônus mensais (Level, Default Search, Bing Star)
- Xbox Game Pass quests (Daily Play, Weekly Streak, 4-Pack, 8-Pack)

## 2. Requisitos funcionais

### 2.1 Buscas automáticas (prioridade máxima)
- Gerar termos realistas em português (notícias, clima, jogos, Xbox, GTA, futebol, etc.)
- Delays aleatórios entre 8–25 segundos
- Opção de clicar em resultado ocasionalmente
- Respeitar o limite diário do nível atual
- Espalhar buscas ao longo do dia (opcional)
- Modo Seguro (mais lento) vs Modo Rápido

### 2.2 Daily Set
- Detectar se o set do dia está completo
- Abrir e facilitar quizzes/polls
- Marcar automaticamente quando possível
- Contar pontos ganhos

### 2.3 Dashboard (Popup)
- Pontos de hoje / total / objetivo
- Nível atual + barra de progresso
- Lista de tarefas do dia com status
- Botão “Fazer tudo possível agora”
- Atalhos para Xbox quests
- Troféus recentes

### 2.4 Notificações
- Lembrete diário de manhã
- Aviso de streak em risco
- Lembretes de Xbox (Daily Play etc.)
- Notificação ao completar o dia

### 2.5 Sistema de Troféus
Exemplos:
- “Primeiro dia perfeito”
- “7 dias de streak”
- “Chegou na Prata”
- “Chegou no Ouro”
- “1000 pontos em um dia”
- “Xbox Warrior” (completou todas as quests da semana)

### 2.6 Storage
Usar `chrome.storage.local` + `chrome.storage.sync` (preferências).

Dados principais:
```js
{
  pointsToday: number,
  totalPoints: number,
  level: "membro" | "prata" | "ouro",
  dailyGoal: number,
  tasks: { searches: boolean, dailySet: boolean, visual: boolean, ... },
  streak: number,
  lastActivityDate: string,
  trophies: string[],
  settings: {
    autoSearch: boolean,
    humanMode: true,
    delayMin: 8,
    delayMax: 25,
    notifications: true,
    xboxReminders: true
  }
}
```

## 3. Segurança e anti-detecção

- Nunca fazer todas as buscas em sequência rápida
- Usar User-Agent normal
- Não injetar scripts óbvios de bot
- Preferir interação real do usuário quando possível
- Opção de pausar automação facilmente
- Logs internos apenas para debug (não enviar dados externos)

## 4. Permissões justificadas

- `storage` → salvar progresso e configurações
- `alarms` → lembretes diários e Xbox
- `notifications` → alertas
- `tabs` + `scripting` → abrir Bing e injetar content scripts
- Host permissions apenas nos domínios oficiais da Microsoft/Bing

## 5. Ordem de implementação recomendada (Claude Code)

1. `utils/constants.js` + `utils/storage.js` + `utils/helpers.js`
2. `background/service-worker.js` (alarms + storage inicial)
3. `popup/` completo (UI + leitura de dados)
4. `utils/search-engine.js` (gerador de termos)
5. Content script básico (detecção de Daily Set e contagem de pontos)
6. Automação de buscas
7. Sistema de troféus e notificações
8. Options page
9. Polimento e tratamento de erros

## 6. Observações importantes

- A Microsoft muda seletores e valores com frequência → tornar seletores configuráveis
- Testar sempre em conta real (não em contas descartáveis)
- Manter modo seguro como padrão
- Interface 100% em português brasileiro
