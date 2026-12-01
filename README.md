# Gresk Rewards MAX

Extensão Chrome / Edge para maximizar Microsoft Rewards points no **Brasil** com mínimo esforço.

## Objetivo

Ganhar o máximo de pontos possível de forma segura (comportamento humano) para trocar por gift cards Xbox e comprar jogos (ex: GTA VI).

## Funcionalidades planejadas

### Automação
- Buscas diárias no Bing (PC) com delays aleatórios e tópicos reais
- Detecção e assistência no Daily Set (quiz, poll, tarefa)
- Visual Search e Image Creator
- Punch cards e quests do dashboard
- Streak tracker com alertas

### Dashboard
- Pontos do dia / total atual / objetivo diário
- Nível atual (Membro / Prata / Ouro) + progresso
- Histórico de pontos
- Calculadora de prêmios (quanto falta para gift cards)
- Sistema de Troféus

### Xbox / Game Pass
- Lembretes de Daily Play, Weekly Streak, 4-Pack e 8-Pack
- Checklist de missões

### Outros
- Interface 100% em português
- Notificações diárias
- Modo Mínimo Esforço
- Comportamento humano (delays, palavras reais, cliques ocasionais)

## Estrutura do Projeto

```
rewards-max-br/
├── manifest.json                 # Manifest V3
├── package.json
├── README.md
├── docs/
│   ├── ESPECIFICACAO.md          # Detalhes técnicos e regras do Brasil
│   └── FLUXO-DIARIO.md           # Rotina ideal de uso
├── public/                       # Arquivos estáticos extras
└── src/
    ├── assets/
    │   ├── icons/                # Ícones 16, 32, 48, 128
    │   └── images/
    ├── background/
    │   └── service-worker.js     # Lógica principal, alarms, storage
    ├── content/
    │   ├── content.js            # Scripts injetados no Bing/Rewards
    │   └── content.css
    ├── popup/
    │   ├── popup.html
    │   ├── popup.css
    │   └── popup.js
    ├── options/
    │   ├── options.html
    │   ├── options.css
    │   └── options.js
    └── utils/
        ├── storage.js            # Helpers de chrome.storage
        ├── rewards-api.js        # Funções de leitura do dashboard
        ├── search-engine.js      # Geração de buscas humanas
        ├── constants.js          # Limites Brasil, textos, etc.
        └── helpers.js
```

## Como instalar no Chrome / Edge

1. Baixe a extensão: **[gresk-rewards-max (zip)](https://github.com/greskgja2-pixel/gresk-rewards-max/archive/refs/heads/main.zip)**
2. Extraia o .zip numa pasta fixa (ex.: `Documentos\Gresk Rewards MAX`) — não apague essa pasta depois
3. Abra `chrome://extensions` (ou `edge://extensions`) e ative o **Modo do desenvolvedor**
4. Clique em **Carregar sem compactação** e selecione a pasta extraída

## Como atualizar

Quando sair versão nova, a extensão avisa: selo **NEW** no ícone, notificação e aviso 🚀 no popup e na barra.

1. Na pasta da extensão, dê **dois cliques em `ATUALIZAR.bat`** (baixa e substitui os arquivos sozinho)
2. Na página de atualização da extensão, clique em **Já atualizei – recarregar extensão**

Seus pontos e configurações ficam salvos no navegador e não se perdem.

## Como lançar uma versão nova (para o desenvolvedor)

1. Faça as mudanças
2. Suba o número de `"version"` no `manifest.json` **e** no `update.json` (mesmo número) e escreva as novidades em `"notes"`
3. `git commit` + `git push` na branch `main`
4. Em até 6 h todo mundo com a extensão instalada recebe o aviso

## Níveis e limites atuais no Brasil (2026)

| Nível   | Pontos mensais | Pesquisas/dia | Pontos pesquisa/dia |
|---------|----------------|---------------|---------------------|
| Membro  | -              | 5             | 15 pts (3 pts cada) |
| Prata   | 500+           | 10            | 30 pts              |
| Ouro    | 750+ + 2 atividades | 20       | 60 pts              |

PC e mobile compartilham o mesmo limite diário de pesquisas.

## Aviso importante

Automação agressiva pode resultar em ban ou perda de pontos.  
A extensão prioriza comportamento humano e modo seguro por padrão.

## Próximos passos para o Claude Code

1. Implementar `utils/constants.js` e `utils/storage.js`
2. Criar o service worker básico com alarms diários
3. Implementar o popup com dashboard
4. Criar o motor de buscas humanas
5. Content script para detectar e ajudar no Daily Set
6. Sistema de notificações e troféus
