---
name: ler-dados-rewards
description: Ler e validar os dados reais do Microsoft Rewards (dashboard Next.js) pelo Claude in Chrome antes de criar ou consertar uma missão no Gresk Rewards MAX. Use quando o usuário mostrar uma missão/tarefa nova do Rewards, quando um número da barra não bater com o dashboard, ou quando a Microsoft mudar o site.
---

# Ler dados do Microsoft Rewards (Gresk Rewards MAX)

Regra do projeto (erro 12 do CLAUDE.md): **nunca construir em cima de uma fonte de dados sem ver o dado real na conta do usuário.**

## Passo a passo

1. Carregar as ferramentas do Claude in Chrome (uma ToolSearch só): `tabs_context_mcp, navigate, javascript_tool, tabs_close_mcp`.
   Se houver 2 Chrome conectados, perguntar ao usuário qual (é o que está logado no Rewards).
2. `navigate` para `https://rewards.bing.com/dashboard` (abre uma aba nova do grupo).
3. Rodar o snippet abaixo trocando `TIPOS` / a página. Ele baixa a página (mesma origem, cookies do usuário),
   junta o flight data do Next.js e devolve os models **sem URLs, hashes e ids** (o filtro da ferramenta bloqueia
   saídas com URL com query string, Base64 ou JWT).
4. Fechar a aba (`tabs_close_mcp`).
5. Anotar no CLAUDE.md (seção 5) o model, os campos e a data, marcando ✅.

```js
async function flight(p){const html=await fetch(p).then(r=>r.text());const parts=[];const re=/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;let m;while((m=re.exec(html))){try{parts.push(JSON.parse(m[1]))}catch{}}return parts.join('')}
function objectAt(t,s){let d=0,q=false,e=false;for(let j=s;j<t.length;j++){const c=t[j];if(q){if(e)e=false;else if(c==='\\')e=true;else if(c==='"')q=false;continue}if(c==='"')q=true;else if(c==='{'||c==='[')d++;else if(c==='}'||c===']'){d--;if(!d)return t.slice(s,j+1)}}}
const clean=o=>JSON.parse(JSON.stringify(o,(k,v)=>(/url|hash|offerid|image|icon|destination|debug/i.test(k)?undefined:v)));
const TIPOS=['dailystreak','streakbonus'];             // troque aqui
const f=await flight('/dashboard');                       // ou '/earn'
const out={tipos:[...new Set((f.match(/"type":"([a-zA-Z]+)","model"/g)||[]))]};
for(const t of TIPOS){const mk=`"type":"${t}","model":`;const i=f.indexOf(mk);if(i>=0)out[t]=clean(JSON.parse(objectAt(f,i+mk.length)));}
JSON.stringify(out).slice(0,9000)
```

Dados que **não são model** (ex.: `"activityCards":[...]` do /earn) → procurar a chave com `f.indexOf('"activityCards":')`
e ler com o mesmo `objectAt` (ele aceita `{` e `[`).

## Onde cada coisa está (2026-12-02)

| Missão | Página | Fonte |
|---|---|---|
| Saldo / nível | /dashboard | `{"balance":N,"level":N}`, model `membership` |
| Pesquisas de hoje | /earn | model `pointbreakdown` → `pointsCounters.pc` (⚠️ `totalPoints` é do MÊS) |
| Pontos de hoje | — | não vem pronto: somar as fontes do dia (ver `today` no parser) |
| Daily Set + série 2/7 | ambas | model `dailyset` → `dailySetItems[]`, `streak` |
| Mais atividades | /earn | `activityCards[]` (points > 0, isPromotional ≠ true) |
| Séries bing / edge (minutos) / bingapp (check-in) | ambas | models `streak` → `activitiesCompleted/Total`, `dailyPoints[currentDay]` |
| Série diária + proteção | /dashboard | model `dailystreak` |
| Selos (2/12 → +1000) | /dashboard | model `streakbonus` |
| Bônus do mês | /dashboard | models `starbonus`, `levelbonus`, `dsebonus` (`state` = pagamento do mês passado) |
| A reivindicar | /dashboard | model `pointsclaim` |

## Textos oficiais de ajuda

O flight traz as strings de tradução da página. Para saber **como a Microsoft manda fazer** uma missão, procure
`"<partner>_SidePanel_HowItWorksBody"` (ex.: `bingapp_…`, `dailystreaks_mobile_…`) com
`f.matchAll(/"((?:bingapp|dailystreaks_mobile)_[A-Za-z_]+)":"((?:[^"\\]|\\.)*)"/g)`. Use esse texto na ajuda em vez de fóruns.

## Depois de ler

- Parser puro em `src/utils/dashboard-parser.js` (testável com node). O content script só repassa o flight cru.
- Testar o parser com node (models no mesmo formato) e, se possível, rodar a mesma função no /earn real pelo javascript_tool.
- Teste visual da barra/popup: HTML no scratchpad com `window.chrome` mockado + Edge headless (`--allow-file-access-from-files --screenshot`).
  Gere o HTML de teste do popup a partir do `popup.html` **atual** (um teste velho deu "Falha ao falar com a extensão" por falta de elemento novo).
- Só mostrar como tarefa o que conseguimos ler do Rewards (erro 19).
- Usuário diz que fez e a extensão não marcou? Primeiro ler o model no Rewards real: se lá também está pendente, o problema
  não é nosso → explicar no painel de ajuda. Mas **não invente o passo a passo** de telas que você não viu (erro 27:
  o "check-in" do app Bing não existe; o que conta é usar o app). Pergunte ao usuário. O app pode demorar a refletir no PC.
- Desconfie do nome do campo: `totalPoints` parecia "de hoje" e era do mês (erro 26). Compare com o que o usuário vê.
