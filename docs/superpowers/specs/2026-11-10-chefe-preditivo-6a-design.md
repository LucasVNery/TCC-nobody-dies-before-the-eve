# Chefe preditivo (6a): design

Data: 2026-11-10. Estado: rascunho para o autor aprovar. Continua o §6 de `2026-11-08-preditivo-boss-design.md` (o preditor offline 5b já está na `master`; aqui o chefe passa a consumir a previsão dentro do jogo).

## 1. Intenção

O chefe lê o jogador **durante a luta** e responde ao que o preditor acha que ele fará a seguir. Quanto mais o sistema aprendeu sobre aquele jogador (a régua de sabedoria **W**, a mesma dos inimigos comuns), mais o chefe usa as contramedidas e mais punitivas elas são. No começo o chefe é "burrinho": usa as mecânicas pouco, erra de propósito e com folga. Perto do topo age quase sempre que a previsão é confiável e acerta o ponto fraco.

A tese: o sistema que aprende o jogador repassa isso ao chefe, e a pressão de prática resultante é o que faz o jogador evoluir. **Não se projeta para o jogador contra-atacar a leitura**; a resposta dele deve ser natural.

## 2. Metas, não metas, anti-metas

- Meta: quatro contramedidas (A sombra, B avanço em cadeia, C inclinação de golpes, D espera do guarda), reguladas por W, dentro dos tetos de justiça atuais.
- Meta: o mesmo preditor da avaliação offline roda no jogo, com a mesma regra de extração de decisões (uma só fonte de verdade).
- Meta: cada consulta do chefe fica no log (`boss.prediction`), para auditar depois.
- Não meta: ablação C0/C1/C2 (cortada pelo autor), persistência própria do modelo, HUD de previsão (5b-2), recuo de passo para fazer o ataque do jogador errar (exige animação e telegrafia novas), dados humanos.
- Anti-meta: encurtar telegrafia, passar dos tetos atuais (avanço ≤ 1,4×, recarga do dash ≤ 4000 ms, barragem ≤ 50% / 1,5×), ou um chefe que parece trapacear (reagir a uma tecla antes de ela existir).

## 3. Decisões do autor (2026-11-10)

1. As quatro contramedidas A, B, C, D; recuo de passo adiado.
2. W regula tudo: no início o chefe é burro, e quanto mais evolui mais usa as mecânicas, "de maneira burra ou bem punitiva".
3. Validação só com agentes simulados e sem ablação.
4. O chefe preditivo é usado direto (sem comparar com o chefe por hábitos).

## 4. Preditor dentro do jogo (minhas escolhas)

- **Extração incremental.** `responseDecisionsOf` (em `src/predictor/response.ts`) passa a ser um laço sobre uma classe incremental `ResponseTracker` (recebe eventos um a um, devolve decisões). O jogo usa o mesmo `ResponseTracker` sobre os eventos do barramento (`player.action`, `player.dodge`, `player.defense`, `enemy.attack_start`, com `ctx`). Assim as regras D1 (contexto da decisão) e D2 (recuo duplicado) valem igual no offline e no jogo, e um teste compara os dois.
- **Memória.** O modelo é `createContextNgram()` sem decaimento por jogador, reconstruído no início da sessão a partir do log persistido do jogador (como o perfil e `HabitEvidence`) e atualizado a cada decisão. Mudança de `GAME_VERSION` zera. Sem armazenamento próprio.
- **Consulta.** O chefe consulta quando está livre (parado ou perseguindo) e prestes a escolher o próximo padrão ou movimento. Contexto = faixa de distância × fase do próprio chefe (as 9 combinações). Saída: distribuição sobre as 9 classes de resposta, `top1`, confiança `p1`, entropia.
- **Treino.** O modelo aprende com **todas** as decisões do jogador (inclusive nas lutas com o chefe); o chefe só consulta. A realimentação (o chefe muda o que o jogador faz) é risco declarado; o log da previsão permite auditá-lo.

## 5. W e o modo "burro"

W vem de `computeWisdom(view)` do perfil do jogador (régua já existente, 5 degraus; hoje o chefe não a usa). Funções provisórias, todas contínuas em W ∈ [0,1]:

| Parâmetro | Fórmula (provisória) | W=0 | W=1 |
|---|---|---|---|
| Limiar de confiança para agir | `τ(W) = 0,90 − 0,55·W` (piso `τ_min` = 0,35, acima da confiança que P4 sustenta) | 0,90 | 0,35 |
| Erro deliberado | `ε(W) = 0,5·(1 − W)`: com essa probabilidade o chefe aplica a contramedida de **outra** classe sorteada | 0,50 | 0 |
| Antecipação (A) | `λ(W) = W` (fração do deslocamento do jogador que entra na mira, como a flecha do Arqueiro) | 0 | 1 |
| Peso extra (C) | multiplicador `1 + 2·W` no peso do golpe que pune a classe prevista | 1× | 3× |
| Espera máxima (D) | `400 + 400·W` ms | 400 | 800 |

Regra de decisão a cada consulta: se `p1 < τ(W)`, o chefe se comporta como o chefe base (sem contramedida). Se `p1 ≥ τ(W)`, sorteia o erro deliberado com `ε(W)`; sem erro, aplica a contramedida da classe prevista; com erro, a de outra classe. Assim, em W baixo ele raramente age e, quando age, muitas vezes erra; em W alto age sempre que há sinal e acerta.

## 6. Contramedidas e mapeamento classe → contramedida

| Classe prevista | Contramedida |
|---|---|
| `dodge` | **B** avanço em cadeia; **C** peso extra no combo (cobre a saída da esquiva) |
| `retreat` | **A** sombra; **C** peso extra na investida (curta ou longa) |
| `block`, `parry` | **D** espera do guarda; **C** peso extra na pancada pesada |
| `light`, `heavy`, `charged`, `throw`, `utility` | **C** peso extra na pancada pesada e na investida (punem quem se aproxima para atacar) |

- **A, sombra.** Em vez de perseguir a posição atual, o chefe persegue o ponto de interceptação: posição do jogador + velocidade medida × tempo de alcance × `λ(W)`. A velocidade de perseguição não muda (vale o teto de 1,4×). Vale enquanto a previsão em vigor for `retreat` e acaba quando o chefe entra em padrão de ataque.
- **B, avanço em cadeia.** Com `dodge` previsto e o chefe prestes a investir, ou logo ao fim de uma investida, enfileira uma segunda investida sem a pausa de padrão. Cada investida tem sua telegrafia completa. No máximo uma cadeia por 6000 ms (o mesmo recarga da barragem). Se o jogador é derrubado ou o chefe sofre stagger ou aparo, a fila é limpa (como a barragem).
- **C, inclinação de golpes.** Só altera os pesos do sorteio existente em `choosePatternRule`, sem padrão novo. Sem consumir o PRNG a mais quando não há contramedida ativa.
- **D, espera do guarda.** Com bloqueio previsto e o jogador em guarda, o chefe segura o início do golpe até o guarda cair ou até `espera máxima(W)`. Passado o limite, golpeia mesmo assim (nunca trava a luta).

## 7. Justiça (invariantes que os testes cobram)

Telegrafia de qualquer golpe nunca é menor que a base. Velocidade de perseguição ≤ 1,4× a base. Uma cadeia por 6000 ms. Espera ≤ 800 ms. Barragem e recarga do dash seguem os tetos atuais. Com contramedida desligada (`p1 < τ`) o comportamento é idêntico ao chefe base, incluindo o fluxo do PRNG.

## 8. Relação com o sistema de hábitos

Continua como está. Os hábitos (`planBoss`, `retreat_only` etc.) definem os parâmetros base do chefe por run; a camada preditiva age por cima, dentro da luta. O portão `facedBoss` e a entrada em 3 runs saem **só do que a camada preditiva usa** (ela age desde a primeira luta, com os dados já acumulados), e ficam como estão para os hábitos. O chefe da primeira luta passa a poder usar contramedidas se W e a confiança permitirem; a "primeira luta só coleta dados" deixa de valer para a camada preditiva. (Escolha minha; é a leitura do §6 do documento do preditivo.)

## 9. Log e versão

Evento `boss.prediction { top1, p1, entropy, w, tau, acted, move, deliberate_error, used_class, ctx }` (`move` lista as contramedidas **oferecidas**, não as aplicadas; ver `boss.counter` abaixo) a cada consulta (inclusive quando não age). `GAME_VERSION` sobe (zera o modelo). A camada é **opt-in** no `createTelemetryStack` (como `boss` e `enemies`): agentes V0, V0.1 e V0.2 congelados não mudam.

## 10. Validação (simulada)

- Unidade: cada contramedida, as curvas de W, as invariantes de justiça, o `ResponseTracker` contra `responseDecisionsOf`.
- Sistema com agentes sintéticos (seed fixa): a taxa de ação do chefe cresce com W; com W=1 as contramedidas coincidem com a classe de fato escolhida pelo agente mais vezes que com W=0; nenhuma invariante quebra num log completo.
- Sem ablação e sem dados humanos.

## 11. Fica para o builder

Layout dos arquivos (sugestão: `src/boss/predictive/`), a geometria exata de A, como a investida em cadeia reaproveita o estado `lunging`, calibração fina das curvas (os números acima são provisórios e entram na lista de decisões do autor), e a fonte do log persistido usada para reconstruir o modelo (a mesma de `HabitEvidence`).

## 12. Chamadas minhas depois da leitura de construtor

Um leitor externo apontou oito pontos onde teria de adivinhar. Resolvi todos; o autor pode corrigir qualquer um.

1. **W do chefe.** O mesmo escalar global `computeWisdom(accumulator)`, lido **uma vez na entrada da sala do chefe** e congelado para a luta (como os níveis de hábito). Opção própria no `createTelemetryStack` (`predictiveBoss: { wisdom: 'profile' | number }`), independente de `enemies.wisdom`; o número fixo serve a testes e a agentes (W=0 e W=1 testáveis). Sem W por tipo de inimigo.
2. **Cadência e vida da previsão.** O chefe consulta ao ficar livre (parado ou perseguindo), no máximo a cada 400 ms. Uma previsão que passou do limiar fica em vigor até o chefe entrar em padrão de ataque ou até 1200 ms, o que vier primeiro; `boss.prediction` loga cada consulta. O modelo treina com os 9 contextos, mas o chefe consulta em `faixa|telegraph` (emenda de 2026-11-10, abaixo; a versão inicial consultava `faixa|neutral`).
3. **PRNG.** Fluxo separado, com sal `runSeed ^ 0x6a6a`, sorteado só quando `p1 ≥ τ(W)`. "Idêntico ao chefe base" significa: com o limiar não atingido (ou a camada desligada) o log é idêntico ao do chefe base, tirando os eventos `boss.prediction`; há um teste de log dourado para isso.
4. **Composição com hábitos.** O multiplicador de peso de C se aplica **depois** do multiplicador de hábito e o produto final fica limitado a 3× o peso base. A (muda o vetor de perseguição) e `retreat_only` (muda a velocidade, ≤ 1,4×) se acumulam: o teto vale para a velocidade, não para o vetor.
5. **B.** Só enfileira a segunda investida depois de uma investida que o sorteio base **já escolheu** (nunca força uma fora do sorteio). A segunda passa pelo início normal de investida (telegrafia completa). Recarga própria de 6000 ms, separada da barragem.
6. **D.** Atua no estado livre, antes do padrão começar, com o jogador no alcance e em guarda (o mesmo `playerBlocking` do `BossBrain`). Enquanto espera, o chefe fica parado (não persegue). A espera máxima vale por ataque e reinicia quando o guarda cai ou o golpe sai; não conta para `sincePatternMs`.
7. **Reconstrução do modelo.** Só com eventos da versão atual (mesmo filtro de `HabitEvidence`). A camada preditiva é independente dos portões de hábito, mas só tem efeito na sala do chefe.
8. **Escopo da ativação.** O jogo real (`sessionController`) liga a camada, porque o autor quer o chefe preditivo usado direto; os agentes V0, V0.1 e V0.2 ficam sem ela. O V0.3 (se existir) a liga por configuração.

### Emendas de 2026-11-10 (revisão final da branch)

- **I1, contexto da consulta.** A versão inicial consultava `faixa|neutral`, mas `block`/`parry`/`retreat` são gravados no contexto `telegraph` (regra D1), então o modelo quase nunca os previa em `neutral`: A e D só apareciam por erro deliberado (mais em W baixo) e B só para quem usa o dash com o chefe livre. Decisão do autor: o chefe consulta `faixa|telegraph`, isto é, "como o jogador vai responder ao meu próximo ataque", que é onde B, C e D atuam.
- **I3, `boss.counter`.** Novo evento `boss.counter { kind, held_ms? }` com o que a contramedida **fez**: `chain_armed`, `chain_fired`, `chain_dropped` (fora de alcance, barragem, stagger, parry, jogador caído ou morte), `hold_start` e `hold_end` (com `held_ms`). Sombra (A) e inclinação (C) não geram evento próprio: valem enquanto a previsão está em vigor (`boss.prediction.move` + W).
- **M1.** A consulta usa a distância bruta entre posições (a mesma de `ctx.dist` no treino), sem descontar o bônus de corpo do chefe.
- **Pendentes (decisão do autor, não bloqueiam):** a cadeia e a espera de 400 ms em W=0 (erro deliberado) agem com força total, sem escalar com W; o limiar τ(0) = 0,90 cai após 2 a 3 repetições iguais; `GAME_VERSION` 0.0.9 zera perfil, hábitos e W de todo jogador.

### Resultado da validação sintética (seed 4242)

Medido em `src/boss/predictive/predictiveSystem.test.ts` (stack real, `BOSS_CONFIG_DEMO` após 1 encontro, 8 runs por agente em 4 sessões de 2, W fixo). Lutas com o chefe: `evasivo` 8, `bloqueador` 7, `paciente` 0 (não vence nenhum encontro em 8 runs, como em `bossSystem.test.ts`), então o `paciente` só entra nas invariantes de justiça.

- **(a) Taxa de consultas que agem** (consulta em `faixa|telegraph`). `evasivo`: 34/593 = 0,06 em W=0 e 541/549 = 0,99 em W=1. `bloqueador`: 17/205 = 0,08 em W=0 e 192/216 = 0,89 em W=1. Cresce com W nos dois; com a consulta em `telegraph` o modo "burro" em W=0 vem do limiar (antes, no `evasivo` com `neutral`, ele agia em 92% por causa dos arremessos).
- **(b) Erro deliberado.** W=0: 14 das 34 consultas que agiram no `evasivo` e 8 das 17 no `bloqueador` (perto de ε(0) = 0,5). W=1: nenhum.
- **(d) Classe usada = próxima decisão do agente em contexto `telegraph`** (`ResponseTracker` sobre o log; acaso 3/9). `evasivo` W=1: 264/499 = 0,53; W=0: 16/34 = 0,47 (n pequeno em W=0).
- **Classes usadas em W=1.** `evasivo`: dodge 367, retreat 100, throw 44, light 16, block 7, parry 7. `bloqueador`: block 111, parry 58, light 22, retreat 1. Agora o modelo prevê as classes defensivas, que alimentam A, B e D.
- **`boss.counter` nestes logs: zero eventos.** Os agentes têm pouca oportunidade: o `evasivo` (arco) gerou só 3 investidas em 8 runs, e o `bloqueador` guarda quando o chefe telegrafa, não com o chefe livre. O revisor provou B de ponta a ponta com um teste de cenário (investida encadeada 1,6 s após a sorteada, intervalo ≥ 6 s). A cobertura de A, B e D vem dos testes de unidade e desse cenário; confirmar em jogo real com dados humanos.

Os números são descritivos: agentes sintéticos sem memória, que não aprendem nem reagem à leitura do chefe; os acertos medem sobretudo a regularidade do agente, não que o chefe "lê" um jogador.
