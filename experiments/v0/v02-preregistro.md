# V0.2: pré-registro (fechamento do perfil por simulação)

Este arquivo é commitado **antes** da execução oficial. Desenho: `docs/superpowers/specs/2026-11-05-perfil-v1-design.md`; plano e rulings: `docs/superpowers/plans/2026-11-05-perfil-v1.md`. Código: `src/experiments/v02/` (puro) e `tools/run-v02.ts` (a linha de comando). Os limiares da seção 4 são conferidos contra as constantes de `src/experiments/v02/hypotheses.ts` por um teste (`hypotheses.test.ts`): se este arquivo e o código divergirem, o teste falha.

## 1. Pergunta

Dado o perfil, **dá para saber que estilo de jogo é, com que rapidez, e as dimensões medem coisas diferentes?** É validação por simulação, com os sete agentes sintéticos da V0.1 congelados; não é validade em humanos (seção 8).

## 2. Rulings em relação ao spec

Onde o plano diverge do spec, o ruling vale.

- **R1 (muda D1/D3):** a regra das 8 ações vai na **camada de leitura** (`src/profile/profileReading.ts`), não no `ProfileAccumulator`. Mudar o acumulador alteraria os resultados da V0/V0.1; por isso **não há bump de `GAME_VERSION`** e o chefe não muda.
- **R2 (muda D4/V1):** a unidade de V1, V2, V5 e V9 é o **jogador**, não a sessão: 20 jogadores por estilo (réplicas com sementes distintas), 30 runs cada, 10 runs por sessão, teto de 600 s por run. Avaliação por validação cruzada em 2 partes pela paridade da réplica (nenhum jogador no treino e no teste do mesmo modelo). Um segundo conjunto de 20 jogadores por estilo com ruído dobrado serve a V6.
- **R3 (define V6):** "ruído 2×" = `reactionSdMs` ×2, `lapseProb` ×2 e `aimNoiseRad` ×2; `reactionMeanMs` não muda.
- **R4 (define V3, V7, V8):** usam as **janelas por run** da V0.1 (`runWindowValues`, `dropEmptyRuns`) dos jogadores replicados. V8 = fração das janelas por run das dimensões 1, 2 e 4 com domínio definido offline (regra de 8 eventos brutos) que também são definidas ao vivo (`sampleSize` ≥ 8).
- **R5 (define V1):** V1 e V9 usam o perfil após todas as runs (30); V5 usa 1, 3, 5 e 10 runs; V9 também é reportada com 10 runs (descritiva).
- **R6 (classificador fixo):** vetor por dimensão `[d, a, u]` (`d` = domínio, 0 se não definido; `a` = 1 se `absent`; `u` = 1 se `insufficient`); padronização pela média e pelo desvio do treino (desvio 0 vira 1); centróide mais próximo (euclidiano), empate pelo primeiro estilo em `STYLE_IDS`. A variante "sem status" (V2) usa só os `d`. A variante descritiva "com exposição" acrescenta `ln(1 + exposição)` por dimensão.

Rulings adicionais, decididos nas revisões das Tasks 1 a 3:

- **R7 (jogadores com poucas runs):** um jogador cujo perfil tem **menos runs de evidência que `runsPerPlayer`** é um **aviso, não uma falha**: fica fora de V1, V2, V4, V6 e V9, é contado e reportado, e **nunca é preenchido** nem tem a leitura da 30ª run lida às cegas.
- **R8 (tamanho da execução):** `--players` abaixo de 2 é recusado; com menos de 10 jogadores por estilo, V1, V2, V5, V6 e V9 saem `indefinida` (nunca exceção). A execução completa **congela os parâmetros**: `--players`, `--styles`, `--runs`, `--runs-per-session` e `--cap-ms` são recusados com `--full`.
- **R9 (jogadores de ruído dobrado):** o `agentIndex` dos jogadores de ruído dobrado depende de `playersPerStyle`. Uma fumaça com outra contagem de jogadores **não reproduz** os jogadores oficiais de ruído dobrado. A semente de fumaça 4242 serve só para calibração e **nunca é reportada como resultado**.
- **R10 (V3 e correlação agrupada):** V3 é definida sobre os valores das janelas **agrupados entre todos os jogadores normais** (como no spec); o relatório também traz o ρ médio dentro de cada estilo, como descritivo. **Risco conhecido, declarado antes de ver os dados oficiais:** o ρ agrupado pode ser inflado por diferenças entre estilos ou por pares definidos em um único estilo (os dados de fumaça mostraram armas × ações e armas × distância acima de 0,85, definidos só no evasivo). Uma refutação de V3 deve ser lida junto das colunas descritivas; o **critério não muda depois dos resultados**.
- **R11 (fechamento):** se V9 falhar, o fechamento do perfil **não é declarado**; a consequência é um atributo novo e uma V0.3 pré-registrada, nunca o afrouxamento do critério.

## 3. Procedimento

1. **Agentes, humanizador e pipeline:** os da V0.1, congelados (`src/experiments/v0/**` não é editado). Sete estilos: os de `STYLE_IDS`.
2. **Jogadores replicados:** para cada estilo, 20 jogadores com ruído normal (conjunto normal) e 20 com ruído dobrado (conjunto dobrado), cada um um agente da V0.1 sob seu próprio `agentIndex`, 30 runs, 10 runs por sessão, teto de 600 s por run. Cada jogador vira de imediato um registro compacto (leituras acumuladas após k runs de evidência e janelas por run); nenhum log completo é retido.
3. **Runs de evidência:** runs vazias (`emptyRuns`) não contam; runs truncadas contam.
4. **Semente oficial:** 20261110. Só a execução completa a usa. A calibração e a fumaça usam a semente 4242 (nunca a oficial; as sementes 20261019 e 20261105, da V0 e da V0.1, nunca são reutilizadas).
5. **Análise:** o bootstrap usa um gerador próprio, derivado da semente do experimento, com os sorteios numa ordem fixa (V2, V6, V7).
6. **Saída:** relatório e CSVs em `experiments/v0/results/<data>/`, com `EXECUCAO.md` (comando, commit, versão do jogo) no padrão da V0.1.

## 4. Hipóteses e limiares

Os valores da tabela são os das constantes do código (decimal com vírgula neste documento). Sem correção para comparações múltiplas (exploratório, como a V0).

| Constante | Valor | Uso |
| --- | --- | --- |
| ACC_MACRO | 0,70 | V1: acurácia macro mínima (7 classes; acaso = 1/7) |
| ACC_EARLY | 0,60 | V5: acurácia macro mínima com o perfil após 10 runs |
| ACC_PAIR | 0,80 | V9: acurácia mínima em cada um dos três pares |
| MAX_ABS_RHO | 0,85 | V3: nenhum par de dimensões com \|ρ\| igual ou acima disto |
| PARTIAL_RHO | 0,60 | V3: pares com \|ρ\| igual ou acima disto são listados como redundância parcial |
| MEDIAN_RUNS | 20 | V4: mediana da run de convergência, no máximo |
| MAX_NOISE_DROP | 0,15 | V6: queda máxima de acurácia (V1 menos ruído dobrado) |
| LIVE_OFFLINE | 0,90 | V8: fração mínima das janelas offline também definidas ao vivo |
| MIN_DELTA | 0,33 | V7: delta de Cliff mínimo da exposição (com IC acima de 0) |

Mínimos de amostra: 10 jogadores por estilo (V1, V2, V5, V6, V9) e 10 valores ou pares (V3, V4, V7, V8); abaixo disso a hipótese é `indefinida`.

| Id | Pergunta | Critério para "confirmada" |
| --- | --- | --- |
| V1 | O estilo é recuperável a partir do perfil (após todas as runs)? | Acurácia macro ≥ ACC_MACRO (centróide mais próximo, validação cruzada por paridade da réplica); matriz de confusão reportada |
| V2 | O status (`absent`/`insufficient`) carrega informação de estilo? | Diferença com status menos sem status: IC 95% com limite superior ≥ 0 (o status não piora) |
| V3 | As dimensões medem coisas diferentes? | Nenhum par com \|ρ\| ≥ MAX_ABS_RHO (Spearman, janelas por run, jogadores normais agrupados); pares ≥ PARTIAL_RHO listados |
| V4 | Com quantas runs o perfil se estabiliza? | Mediana da run de convergência ≤ MEDIAN_RUNS em cada dimensão avaliada (nunca convergiu = runs + 1) |
| V5 | O estilo é recuperável cedo? | Acurácia macro com o perfil após 10 runs ≥ ACC_EARLY (curva em 1, 3, 5, 10) |
| V6 | O perfil é robusto a ruído 2×? | Queda (V1 menos jogadores de ruído dobrado) ≤ MAX_NOISE_DROP |
| V7 | A exposição separa bloqueador e evasivo em `punish`? | Delta de Cliff da exposição por run (bloqueador contra evasivo) ≥ MIN_DELTA, com IC acima de 0 |
| V8 | A regra ao vivo se comporta como a offline (dimensões 1, 2, 4)? | Fração das janelas definidas offline também definidas ao vivo ≥ LIVE_OFFLINE |
| V9 | A análise distingue paciente, bloqueador e evasivo? (condição do autor) | Acurácia ≥ ACC_PAIR em **cada** um dos pares paciente×bloqueador, paciente×evasivo, bloqueador×evasivo, com o vetor completo do perfil |

Uma hipótese refutada ou indefinida é resultado, entra no relatório com o mecanismo, e não é "corrigida".

## 5. Condição do autor (V9)

Em 2026-11-05 o autor estabeleceu que a análise tem de distinguir paciente, bloqueador e evasivo. A V9 é o critério mais exigente: acurácia ≥ ACC_PAIR (0,80) em **cada** um dos três pares. Se algum par falhar, o resultado é reportado com o mecanismo e **o fechamento do perfil não é declarado**; a próxima versão do perfil precisa de um atributo que separe o par, sob nova pré-registração (V0.3). O critério não é afrouxado.

## 6. Execução oficial

Exatamente **uma**, com a semente 20261110 e os parâmetros congelados (20 jogadores por estilo em cada conjunto, 30 runs, 10 por sessão, teto de 600 s):

| Item | Valor |
| --- | --- |
| SEMENTE_OFICIAL | 20261110 |
| SEMENTE_FUMACA | 4242 |

```
npm run v02 -- --full --reviewed-before yes
```

O autor aprovou o design, o que autoriza esta execução. A execução oficial só ocorre depois deste arquivo estar commitado. A fumaça (`npm run v02 -- --smoke`) é de calibração e não é resultado.

## 7. Nada muda depois dos resultados

**Nenhum agente, hipótese, limiar ou critério muda depois de ver os resultados** da execução oficial. Qualquer mudança futura é uma nova pré-registração (V0.3), com este arquivo e os resultados da V0.2 preservados. A leitura dos resultados (`LEITURA.md`) é pós-hoc e marcada como tal.

## 8. Limitações declaradas desde já

- Agentes sintéticos de política estacionária, sem aprendizado nem fadiga; validade discriminante entre agentes **não** é validade em humanos.
- O classificador de V1 é deliberadamente simples (centróide mais próximo): mede se a informação está no perfil, não busca o melhor classificador.
- Paciente, bloqueador e evasivo são parecidos na paciência (dimensão 6), mas a V0.1 já os separa em outras dimensões (distância: evasivo 0,08 contra 0,65 e 0,82; repertório defensivo: 0,80 contra 0,55 e 0,50). A condição do autor é que a análise os distinga (V9, por par, vetor completo); falhar nela impede declarar o fechamento, e o relatório mostra a confusão em vez de esconder.
- A dimensão 7 segue fora.
- Sem correção para comparações múltiplas (com Bonferroni o alfa seria 0,05/9).
- Risco de V3 pelo agrupamento entre estilos (R10).
