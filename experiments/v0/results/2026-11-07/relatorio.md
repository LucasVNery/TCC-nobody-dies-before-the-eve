# V0.2 — fechamento do perfil (perfil-v1)

> **Esta é uma validação por simulação, não em humanos:** agentes sintéticos congelados da V0.1, jogadores replicados com sementes distintas.

## Execução

- Gerado em: 2026-11-07T20:02:41.684Z
- Versão do jogo: 0.0.7
- Semente: 20261110
- Estilos: agressivo, evasivo, bloqueador, paciente, variado, repetitivo, aleatorio
- Jogadores por estilo: 20 com ruído normal e 20 com ruído 2×
- Runs por jogador: 30; runs por sessão: 10; teto por run: 600 s
- Registros: 280 (140 normais, 140 com ruído 2×)
- Tempo de execução: 102056 ms
- Revisão das hipóteses antes da execução: sim (V1–V9 revisadas pelo autor antes da execução)

## Fechamento

**V9 confirmada: condição do autor (V9) satisfeita.** Ela não bloqueia o fechamento; a declaração depende da leitura das demais hipóteses (V1–V8) pelo autor.

## Hipóteses

| Id | Pergunta | Critério | Valor | IC 95% | Veredito | Detalhe |
| --- | --- | --- | --- | --- | --- | --- |
| V1 | O estilo é recuperável a partir do perfil (após todas as runs)? | acurácia macro ≥ 0,70 (centróide mais próximo, validação cruzada por paridade da réplica) | 0,850 | — | confirmada | acurácia macro 0,850 (acaso 0,143), 140 jogadores, perfil após 30 runs; confusões: variado→aleatorio (10), aleatorio→variado (11) |
| V2 | O status (absent/insufficient) carrega informação de estilo? | diferença com status − sem status: IC 95% com limite superior ≥ 0 (status não piora) | 0,000 | [0,000; 0,000] | confirmada | com status 0,850 − sem status 0,850 = 0,000; IC [0,000; 0,000] |
| V3 | As dimensões medem coisas diferentes? | nenhum par de dimensões com \|ρ\| ≥ 0,85 (Spearman, janelas por run); pares ≥ 0,60 listados | 0,775 | — | confirmada | máximo \|ρ\| 0,775 em 15 pares avaliados; \|ρ\| ≥ 0,850: nenhum; redundância parcial (≥ 0,600): weapon_repertoire×action_repertoire ρ 0,775 |
| V4 | Com quantas runs o perfil se estabiliza? | mediana da run de convergência ≤ 20 em cada dimensão avaliada (nunca convergiu = runs + 1) | 31,000 | — | refutada | não convergem (mediana > 20 ou maioria sem convergência): defensive_repertoire mediana 31 (61 de 120 nunca convergiram); dentro do critério: weapon_repertoire mediana 11 (19 de 93 nunca convergiram), action_repertoire mediana 5 (17 de 120 nunca convergiram), punish mediana 6 (22 de 140 nunca convergiram), distance mediana 1 (0 de 140 nunca convergiram), patience mediana 2 (0 de 140 nunca convergiram) |
| V5 | O estilo é recuperável cedo? | acurácia macro com o perfil após 10 runs ≥ 0,60 (curva em 1, 3, 5, 10) | 0,914 | — | confirmada | acurácia em k = 10: 0,914; curva: k 1: 0,786, k 3: 0,807, k 5: 0,829, k 10: 0,914 |
| V6 | O perfil é robusto a ruído 2×? | queda de acurácia (V1 − jogadores com ruído dobrado) ≤ 0,15 | -0,061 | [-0,116; -0,004] | confirmada | V1 0,850 − ruído 2× 0,911 (modelo par 0,907, ímpar 0,914) = queda -0,061; 140 jogadores com ruído dobrado; IC [-0,116; -0,004] pareado por (estilo, réplica) em 140 jogadores |
| V7 | A exposição separa bloqueador e evasivo em punish? | delta de Cliff da exposição por run (bloqueador vs evasivo) ≥ 0,33 com IC acima de 0 | 0,978 | [0,967; 0,987] | confirmada | delta de Cliff da exposição (bloqueador vs evasivo) 0,978; IC [0,967; 0,987]; 600 e 600 janelas por run; taxa (descritiva): delta -0,296 |
| V8 | A regra ao vivo se comporta como a offline (dims 1, 2, 4)? | fração das janelas definidas offline que também são definidas ao vivo ≥ 0,90 | 0,997 | — | confirmada | 6491 de 6511 janelas definidas offline também definidas ao vivo (amostra ≥ 8); 20 discordância(s); weapon_repertoire 1770/1770, action_repertoire 3121/3121, defensive_repertoire 1600/1620 |
| V9 | A análise distingue paciente, bloqueador e evasivo (condição do autor)? | acurácia ≥ 0,80 em cada um dos três pares; falha impede declarar o fechamento | 0,975 | — | confirmada | os três pares ≥ 0,800; acurácia por par: paciente×bloqueador 1,000, paciente×evasivo 0,975, bloqueador×evasivo 1,000; descritivo: k = 10 paciente×bloqueador 1,000, paciente×evasivo 1,000, bloqueador×evasivo 1,000; com exposição paciente×bloqueador 1,000, paciente×evasivo 1,000, bloqueador×evasivo 1,000 |

Sem correção para comparações múltiplas (exploratório, como a V0). Hipótese refutada ou indefinida é resultado e entra com o mecanismo.

## Matriz de confusão (V1)

Linhas: estilo verdadeiro; colunas: estilo previsto (perfil após 30 runs, domínio + status, critério 0,70).

| verdadeiro \ previsto | agressivo | evasivo | bloqueador | paciente | variado | repetitivo | aleatorio |
| --- | --- | --- | --- | --- | --- | --- | --- |
| agressivo | 20 | 0 | 0 | 0 | 0 | 0 | 0 |
| evasivo | 0 | 20 | 0 | 0 | 0 | 0 | 0 |
| bloqueador | 0 | 0 | 20 | 0 | 0 | 0 | 0 |
| paciente | 0 | 0 | 0 | 20 | 0 | 0 | 0 |
| variado | 0 | 0 | 0 | 0 | 10 | 0 | 10 |
| repetitivo | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| aleatorio | 0 | 0 | 0 | 0 | 11 | 0 | 9 |

## V9 por par

| Par | Jogadores | Acurácia (critério) | Acurácia com 10 runs | Acurácia com exposição |
| --- | --- | --- | --- | --- |
| paciente × bloqueador | 40 | 1,000 | 1,000 | 1,000 |
| paciente × evasivo | 40 | 0,975 | 1,000 | 1,000 |
| bloqueador × evasivo | 40 | 1,000 | 1,000 | 1,000 |

## Correlações entre dimensões (V3)

Spearman sobre as janelas por run de todos os jogadores normais, pares definidos nas duas dimensões (mínimo 10); |ρ| ≥ 0,85 refuta, ≥ 0,60 é redundância parcial. A média dentro dos estilos é descritiva.

| Par | n | ρ | Média dentro dos estilos | Estilos |
| --- | --- | --- | --- | --- |
| weapon_repertoire × action_repertoire | 1770 | 0,775 | 0,553 | 5 |
| weapon_repertoire × punish | 1766 | -0,460 | -0,039 | 5 |
| weapon_repertoire × defensive_repertoire | 725 | 0,103 | -0,095 | 4 |
| weapon_repertoire × distance | 1770 | 0,462 | 0,180 | 5 |
| weapon_repertoire × patience | 1770 | -0,464 | -0,113 | 5 |
| action_repertoire × punish | 3113 | -0,569 | -0,184 | 6 |
| action_repertoire × defensive_repertoire | 1412 | -0,032 | -0,131 | 5 |
| action_repertoire × distance | 3121 | -0,170 | 0,050 | 6 |
| action_repertoire × patience | 3121 | -0,417 | -0,041 | 6 |
| punish × defensive_repertoire | 1613 | 0,070 | 0,090 | 6 |
| punish × distance | 4192 | -0,106 | -0,134 | 7 |
| punish × patience | 4192 | 0,579 | 0,189 | 7 |
| defensive_repertoire × distance | 1620 | 0,120 | -0,353 | 6 |
| defensive_repertoire × patience | 1620 | -0,411 | 0,061 | 6 |
| distance × patience | 4200 | -0,134 | -0,035 | 7 |

## Convergência (V4)

Run de convergência: primeira run a partir da qual o domínio fica a ≤ 0,10 do final por 5 runs seguidas com confiança ≥ 0,60; quem nunca converge conta como 31. Só jogadores normais com a série completa e domínio final definido.

| Dimensão | Estilo | Jogadores | Mediana | Nunca convergiram |
| --- | --- | --- | --- | --- |
| weapon_repertoire | todos | 93 | 11 | 19 |
| weapon_repertoire | agressivo | 13 | 31 | 7 |
| weapon_repertoire | evasivo | 20 | 19,5 | 8 |
| weapon_repertoire | bloqueador | 0 | — | 0 |
| weapon_repertoire | paciente | 20 | 12 | 4 |
| weapon_repertoire | variado | 20 | 14 | 0 |
| weapon_repertoire | repetitivo | 0 | — | 0 |
| weapon_repertoire | aleatorio | 20 | 4 | 0 |
| action_repertoire | todos | 120 | 5 | 17 |
| action_repertoire | agressivo | 20 | 4,5 | 0 |
| action_repertoire | evasivo | 20 | 31 | 13 |
| action_repertoire | bloqueador | 20 | 3 | 0 |
| action_repertoire | paciente | 20 | 16,5 | 4 |
| action_repertoire | variado | 20 | 3,5 | 0 |
| action_repertoire | repetitivo | 0 | — | 0 |
| action_repertoire | aleatorio | 20 | 4 | 0 |
| punish | todos | 140 | 6 | 22 |
| punish | agressivo | 20 | 9,5 | 2 |
| punish | evasivo | 20 | 31 | 20 |
| punish | bloqueador | 20 | 1 | 0 |
| punish | paciente | 20 | 3,5 | 0 |
| punish | variado | 20 | 4 | 0 |
| punish | repetitivo | 20 | 4 | 0 |
| punish | aleatorio | 20 | 6,5 | 0 |
| defensive_repertoire | todos | 120 | 31 | 61 |
| defensive_repertoire | agressivo | 0 | — | 0 |
| defensive_repertoire | evasivo | 20 | 5,5 | 1 |
| defensive_repertoire | bloqueador | 20 | 3,5 | 0 |
| defensive_repertoire | paciente | 20 | 6 | 0 |
| defensive_repertoire | variado | 20 | 31 | 20 |
| defensive_repertoire | repetitivo | 20 | 31 | 20 |
| defensive_repertoire | aleatorio | 20 | 31 | 20 |
| distance | todos | 140 | 1 | 0 |
| distance | agressivo | 20 | 2 | 0 |
| distance | evasivo | 20 | 1 | 0 |
| distance | bloqueador | 20 | 1 | 0 |
| distance | paciente | 20 | 1 | 0 |
| distance | variado | 20 | 1 | 0 |
| distance | repetitivo | 20 | 2 | 0 |
| distance | aleatorio | 20 | 2 | 0 |
| patience | todos | 140 | 2 | 0 |
| patience | agressivo | 20 | 2 | 0 |
| patience | evasivo | 20 | 1 | 0 |
| patience | bloqueador | 20 | 1 | 0 |
| patience | paciente | 20 | 2 | 0 |
| patience | variado | 20 | 2 | 0 |
| patience | repetitivo | 20 | 2 | 0 |
| patience | aleatorio | 20 | 2 | 0 |

## Curva precoce (V5)

| Runs (k) | Jogadores | Acurácia macro |
| --- | --- | --- |
| 1 | 140 | 0,786 |
| 3 | 140 | 0,807 |
| 5 | 140 | 0,829 |
| 10 | 140 | 0,914 |

## Regra ao vivo vs offline (V8)

Janelas por run com domínio definido offline (8 eventos brutos) e, delas, as definidas ao vivo (amostra efetiva ≥ 8).

| Dimensão | Definidas offline | Também ao vivo |
| --- | --- | --- |
| weapon_repertoire | 1770 | 1770 |
| action_repertoire | 3121 | 3121 |
| defensive_repertoire | 1620 | 1600 |

## Jogadores e verificações

Jogadores com menos de 30 runs com evidência (run vazia ou concluída sem evidência) ficam fora das hipóteses que usam o perfil após 30 runs (V1, V2, V4, V6, V9) e são contados aqui; nunca são completados. Um estilo com menos de 10 jogadores, ou só com réplicas de uma paridade, torna a hipótese indefinida.

| Ruído | Estilo | Jogadores | Com menos runs |
| --- | --- | --- | --- |
| normal | agressivo | 20 | 0 |
| normal | evasivo | 20 | 0 |
| normal | bloqueador | 20 | 0 |
| normal | paciente | 20 | 0 |
| normal | variado | 20 | 0 |
| normal | repetitivo | 20 | 0 |
| normal | aleatorio | 20 | 0 |
| double | agressivo | 20 | 0 |
| double | evasivo | 20 | 0 |
| double | bloqueador | 20 | 0 |
| double | paciente | 20 | 0 |
| double | variado | 20 | 0 |
| double | repetitivo | 20 | 0 |
| double | aleatorio | 20 | 0 |

As verificações de pipeline da V0.1 (`checkAgentLog`) precisam do log completo, que não é retido (um jogador por vez vira registro compacto): as verificações de pipeline da V0.1 não se aplicam aqui. No lugar delas: leituras = mín(runs com evidência, runs por jogador), runs com evidência ≤ runs por jogador e nenhum valor não finito.

- Falhas de integridade: nenhuma
- Jogadores com menos runs com evidência: nenhum

## Limitações (spec, seção 9)

- Agentes sintéticos de política estacionária, sem aprendizado nem fadiga; validade discriminante entre agentes não é validade em humanos.
- O classificador de V1 é deliberadamente simples: mede se a informação está no perfil, não busca o melhor classificador.
- Paciente, bloqueador e evasivo são parecidos na paciência (dimensão 6); a V9 exige que a análise os distinga por par com o vetor completo, e falhar nela impede declarar o fechamento.
- A dimensão 7 segue fora.
