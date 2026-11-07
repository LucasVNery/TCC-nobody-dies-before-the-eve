# Leitura dos resultados da V0.2 (seed 20261110)

Texto derivado dos resultados arquivados nesta pasta. **Não altera nenhum veredito, hipótese ou parâmetro pré-registrado**: os vereditos formais são os do `relatorio.md`. Toda explicação de mecanismo abaixo é **pós-hoc e não verificada numericamente**, salvo quando diz o contrário. Isto é validação **por simulação** (agentes sintéticos estacionários), não em humanos.

## 1. Resumo

Oito hipóteses confirmadas (V1, V2, V3, V5, V6, V7, V8, V9) e uma refutada (V4). A condição do autor (V9) foi satisfeita: paciente × bloqueador 1,000; paciente × evasivo 0,975; bloqueador × evasivo 1,000 (critério 0,80). Pelo pré-registro isso **não bloqueia** o fechamento; a declaração de fechamento fica com o autor, depois de ler esta página.

| Id | Veredito | Valor | Leitura em uma linha |
| --- | --- | --- | --- |
| V1 | confirmada | 0,850 (acaso 0,143) | o estilo é recuperável; o erro vem todo de variado × aleatorio |
| V2 | confirmada | 0,000 [0,000; 0,000] | o status não piora, mas também não melhora esta classificação |
| V3 | confirmada | máx. \|ρ\| 0,775 | sem redundância forte; weapon × action é parcial |
| V4 | **refutada** | mediana 31 em `defensive_repertoire` | dimensões com pouca evidência por estilo não estabilizam em 30 runs |
| V5 | confirmada | 0,914 em k = 10 (k = 1: 0,786) | estilo recuperável cedo |
| V6 | confirmada | queda −0,061 | ruído 2× não degradou; ver 3.4 |
| V7 | confirmada | Cliff 0,978 | a exposição separa bloqueador de evasivo em `punish` |
| V8 | confirmada | 0,997 | a regra ao vivo concorda com a offline (20 discordâncias em `defensive_repertoire`) |
| V9 | confirmada | 0,975 (mín. dos pares) | condição do autor satisfeita |

## 2. V4 refutada (o resultado a explicar)

A mediana de `defensive_repertoire` é 31 (ou seja, "nunca convergiu" na maioria): 61 de 120 jogadores. A quebra por estilo mostra onde: **variado, repetitivo e aleatorio** não convergem em 20 de 20 jogadores; evasivo, bloqueador e paciente convergem em 3,5 a 6 runs. Outras células de 31 seguem o mesmo padrão: `punish` do evasivo (20 de 20), `action_repertoire` do evasivo (13 de 20) e `weapon_repertoire` do agressivo (7 de 13).

Mecanismo candidato (pós-hoc, não verificado): são os estilos que **geram pouca evidência naquela dimensão** (a V0.1 já mostrou que o aleatorio produz poucas defesas rotuladas por run, H6; o evasivo tem 84% de janelas de punição inválidas, H4). Com pouca evidência, a confiança não chega a 0,60 ou o domínio continua oscilando, e o critério de convergência (≤ 0,10 do final por 5 runs seguidas com confiança ≥ 0,60) não é satisfeito. É o mesmo modo de falha "dado insuficiente / viés de seleção" do catálogo da V0.1 (`LEITURA.md` de 2026-11-01, seção 4). Nas dimensões 5 e 6 de família A (`distance`, `patience`) a convergência é de 1 a 2 runs.

O que isso diz sobre o sistema: o perfil **sabe que não sabe**: onde não converge, a confiança fica baixa e o status marca a leitura. A consequência de uso é que o consumidor do perfil (o chefe, o preditor) deve ponderar pela confiança, como o chefe já faz. Não é um defeito escondido, mas o critério "estabiliza em 20 runs" não vale para todas as dimensões de todos os estilos.

## 3. Pontos que o autor deve ler antes de declarar o fechamento

1. **variado × aleatorio não se distinguem (V1).** 10 de 20 variado previstos como aleatorio e 11 de 20 aleatorio como variado. As dimensões medem **variedade de repertório**, não **previsibilidade da sequência**; um jogador que alterna de forma sistemática e um que escolhe ao acaso têm o mesmo repertório. É uma limitação do conjunto de atributos, não do classificador. Se a distinção importa para a tese, é o argumento para o atributo novo (sequencial) numa V0.3.
2. **A acurácia cai de k = 10 (0,914) para k = 30 (0,850)** apesar de mais dados. Explicação candidata, não verificada: com mais runs as entropias de variado e aleatorio ficam ainda mais parecidas, e o que as separava cedo (confiança e exposição diferentes) se dilui. Merece olhar numa V0.3.
3. **V2 é 0,000 exatamente, com IC [0,000; 0,000].** Formalmente confirmada (o status não piora). Mas o limite inferior não é positivo: **não** há evidência de que o status adicione informação de estilo para este classificador. O papel do status é de uso (não adaptar sobre dado insuficiente, mostrar "dado insuficiente" ao jogador), não de ganho de acurácia. Não citar a V2 como prova de que o status "ajuda a classificar".
4. **V6 negativa (−0,061, IC [−0,116; −0,004]).** Os jogadores com ruído 2× foram classificados **melhor** que os normais. Isso satisfaz o critério (queda ≤ 0,15) mas não deve ser lido como "ruído melhora o perfil". Não há explicação verificada; uma hipótese é que o ruído desfaz parte da confusão variado × aleatorio. Registrar como achado inexplicado.
5. **V3:** o risco declarado na R10 (correlação agrupada inflada por diferenças entre estilos ou por pares definidos em um só estilo) **não se materializou**: o maior \|ρ\| agrupado é 0,775 (weapon × action), com média dentro dos estilos de 0,553. Redundância parcial listada: weapon × action. Os dados de fumaça (seed 4242) tinham mostrado valores acima de 0,85; a execução oficial não.
6. **Perfil de uma run (relevante para a expectativa do autor):** a curva mostra acurácia 0,786 já em k = 1 (acaso 0,143). É **descritivo**, sem limiar pré-registrado, em agentes sintéticos estacionários: não prova que humanos sejam perfilados com uma run.

## 4. Limites

- Agentes sintéticos estacionários, sem aprendizado nem fadiga; validade discriminante entre agentes não é validade em humanos.
- Uma execução, uma semente; sem correção para comparações múltiplas (exploratório).
- Classificador deliberadamente simples (centróide mais próximo): mede se a informação está no perfil.
- Explicações de mecanismo desta página não foram verificadas.
- A dimensão 7 segue fora.

## 5. Texto sugerido para as limitações da tese

"A validação do sistema de perfil foi feita por simulação, com sete estilos de agentes sintéticos e 280 jogadores replicados. O perfil recuperou o estilo com acurácia de 85% após 30 runs (acaso 14%) e distinguiu os três estilos de interesse (paciente, bloqueador, evasivo) com acurácia mínima de 97,5% por par. Duas limitações permaneceram: as dimensões de repertório não estabilizam em 30 runs nos estilos que produzem pouca evidência naquela dimensão, e o conjunto de atributos não separa variedade de aleatoriedade. Os resultados não foram validados em jogadores humanos."
