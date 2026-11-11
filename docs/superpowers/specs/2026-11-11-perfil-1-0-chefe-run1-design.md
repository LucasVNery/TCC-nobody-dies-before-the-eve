# Perfil 1.0, parte 1: o chefe já adapta na primeira run — design

Data: 2026-11-11. Brainstorm com o autor; as decisões do autor estão marcadas, as minhas estão em "Chamadas minhas".
Contexto: `project_perfil_1_0_definicao` (1.0 = nada mais a implementar; refinos de dados reais = 1.1) e o roteiro do autor
(passo 3: finalizar o preditivo). Esta parte cobre só o **chefe na run 1**. O atributo sequencial/preditor no perfil e a
leitura dos dados 0.0.7 são partes seguintes.

## 1. Intenção

O jogo precisa mostrar, já na primeira run, que lê o jeito da pessoa jogar. O momento é o chefe: ele deve adivinhar algo
que a pessoa vai fazer e puni-lo, e o impacto vem de acertar, mesmo que erre outras vezes. Com uma run só há pouco dado,
então a ideia é tirar o máximo dos eventos **da própria pessoa** (movimento, ritmo, defesas, estamina) e agir mesmo com
confiança baixa, de forma forte (7 a 8 de 10), para que a pessoa possa perceber e aprender.

## 2. Metas, não metas, anti-metas

Metas
- Na run 1, o chefe usa os dados dessa run (colhidos nos encontros comuns) assim que entra na sala.
- A estamina passa a fazer parte do que o preditor observa.
- Hábito de dash: com a pessoa sem estamina, o chefe pune com dois avanços rápidos em sequência.
- Hábito de defesa: o chefe responde com uma barragem de ataques bem rápida (2 a 3 por segundo) para assustar.
- Nada disso é um gatilho cego: o sistema identifica a situação nos dados da pessoa e a usa por isso.

Não metas
- Inimigos comuns **não** se desenvolvem na run 1 (só registram); a partir da run 2 sim (já existe, via sabedoria W).
- Nenhum dado de outros jogadores: cada perfil é único desde o início (decisão do autor).
- Retrabalho da defesa de espada e escudo (item à parte: `project_defesa_espada_escudo`), tela do jogador, validação
  em humanos, texto do TCC, outros hábitos além de dash e defesa.

Anti-metas (falha mesmo funcionando)
- Regra fixa escrita à mão do tipo "estamina zero, então avanço duplo" ou "defendeu N vezes, então barragem" (ler a
  estamina para contextualizar é permitido; decidir a ação só por ela não).
- Chefe injusto: telegrafia encurtada, ou adaptação acima dos tetos de justiça já existentes sem decisão do autor.

## 3. Decisões do autor

1. Só o chefe usa dados na run 1; os comuns passam a se desenvolver na run 2.
2. Sem população: nada de dado de outros jogadores nem de ponto de partida médio.
3. Estamina entra no contexto do preditor.
4. A adaptação na run 1 pode ser forte mesmo errando: cerca de 7 a 8 numa escala de 0 a 10.
5. Dois sinais pedidos: dash com estamina esgotada (dois avanços rápidos) e defesa frequente (barragem rápida,
   2 a 3 ataques por segundo). Outros padrões "se o sistema identificar" podem compor, mas o autor não tem outros agora.
6. Não pode ser um gatilho cego: o sistema parte da identificação do problema nos dados. Ler a estamina diretamente
   (um `if` de estado) é permitido; o que não vale é "estamina zero, então avanço duplo" como regra fixa.
7. **Piso de W do chefe = 0,65**, valendo em todas as lutas até o W real (pela quantidade de dados) passar de 0,65.
   Isso substitui o "burrinho no início" para o chefe.
8. **Barragem rápida (opção c):** acelerar até o que a telegrafia atual permite, sem sobrepor golpes e sem encurtar
   telegrafia. O autor espera uma barragem de **1 a 3 segundos** de tempo de ataque (leitura minha: duração da rajada).
9. A tentativa negada de dash conta como decisão `dodge` (4.3): aprovada.

## 4. O que muda

### 4.1 Contexto do preditor com estamina
O contexto do modelo passa de `faixa|fase` (9) para `faixa|fase|estamina` (27), com a estamina em três faixas lidas de
`ctx.p_stam` (já gravado nos eventos, inclusive nos da 0.0.7). O recuo para contextos mais simples (o escape do PPM-C)
continua sendo o que decide quando o dado ainda não basta. A consulta do chefe (`faixa|telegraph`) inclui a faixa de
estamina atual do jogador. Treino e consulta usam a mesma função de contexto.

### 4.2 O chefe na run 1
- O chefe lê a evidência da run em andamento no `boss.entry` (o `HabitEvidence.runs()` já a inclui). O portão
  `facedBoss` e a exigência de `enterRuns` runs deixam de impedir a adaptação na primeira luta.
- Enquanto o hábito não está confirmado pelo critério atual (runs qualificadas e confiança), a força é **provisória**:
  fixa em cerca de 0,75 do máximo (o autor pediu 7 a 8 de 10) quando o hábito qualifica pela evidência da própria run.
  Hábito confirmado segue a curva atual e pode chegar a 1,0.
- Evidência mínima como sanidade (hoje `minLabels` = 8 e `minNearSeconds` = 20): sem ela, nenhuma adaptação.
- Os tetos de justiça atuais valem para a força provisória e para a confirmada: avanço ≤ 1,4×, barragem ≤ 50% das
  janelas, recarga do dash ≤ 4 s, no máximo 2 respostas ativas, telegrafia nunca encurtada.
- `boss.adapt` passa a indicar se a resposta é provisória.

### 4.2b Piso de W
O W do chefe (hoje `computeWisdom`, lido uma vez na entrada da sala) passa a ser `max(W_dados, 0,65)`. Vale para a camada
preditiva (limiar τ, erro ε, sombra λ, peso, espera) e é registrado como W efetivo. As curvas e os tetos de justiça
não mudam.

### 4.3 Dash e estamina esgotada, partindo da identificação
O preditor aprende o que a pessoa faz **por contexto**. Para que "tentar dar dash sem estamina" apareça nos dados, a
tentativa negada de dash (`player.stamina_denied` com ação de dash) passa a contar como decisão de classe `dodge`
(intenção), com o contexto da hora. Assim, uma pessoa que insiste no dash mesmo esgotada tem, no contexto de estamina
esgotada, `dodge` como previsão dominante; a contramedida B (investida encadeada, dois avanços rápidos) já está
ligada à classe `dodge` e é escolhida pelo mesmo mecanismo de hoje (previsão acima do limiar de W). A estamina entra como parte do
contexto; a ação do chefe segue a previsão, não um gatilho.

### 4.4 Defesa frequente e a barragem rápida
O hábito `passive_defense` já aciona a barragem (BossBrain). Pedido novo: ritmo de 2 a 3 ataques por segundo no topo da
curva. **Tensão a resolver:** a justiça atual diz que a telegrafia nunca é encurtada; se a telegrafia de um golpe é
maior que ~400 ms, 2 a 3 golpes por segundo só são possíveis com golpes sobrepostos ou com a recuperação encurtada.
Decisão do autor: opção (c), acelerar até o que a telegrafia atual permite, sem sobrepor nem encurtar, com rajada de
1 a 3 segundos. O construtor mede o ritmo máximo possível e o configura (`barragePauseMs` e número de golpes).

### 4.5 Versão e log
`GAME_VERSION` e `CONFIG_VERSION` sobem (o contexto do modelo e as classes de decisão mudam). `boss.adapt` ganha o
campo de provisório. Os dados antigos continuam legíveis (a estamina está em `ctx`).

## 5. Como se valida (simulação)

- Run 1: com os agentes V0 congelados, o chefe da primeira luta adapta quando o agente tem o hábito (evasivo: dash;
  bloqueador: defesa) e não adapta com evidência mínima ausente.
- Justiça: os tetos continuam valendo (testes de invariante já existentes, estendidos à força provisória).
- A contramedida B escolhida em estamina esgotada vem da previsão `dodge` (não de um gatilho fixo): teste com um
  modelo que prevê `dodge` nesse contexto e outro que não prevê.
- Comuns: na run 1 os inimigos comuns seguem no comportamento base.

## 6. Perguntas em aberto

Decisões do autor levantadas na revisão final:

- **D1.** Travar a sabedoria dos inimigos comuns para run >= 2 no código, ou aceitar que o terceiro encontro comum da run 1 já vem calibrado (comportamento anterior a esta branch).
- **D2.** O aparo deve contar como defesa frequente para `passive_defense` (por exemplo, parcela = (block+parry)/ativo)? Hoje só block/ativo conta, e o bloqueador (guarda ~50/50) nunca qualifica.
- **D3.** Níveis provisório e confirmado combinam por máximo: um 0,75 provisório sobrepõe um 0,2 ou 0,6 confirmado quando a run atual qualifica (o texto de §4.2 sugere outra leitura).
- **D4.** A pressão combinada da run 1 (avanço 1,3x + recarga de dash 3625 ms + encadeamento em W 0,65, τ ~0,54, erro 17,5%; barragem no teto de 50%) precisa de playtest humano; agentes sintéticos não a mostram.
- **D5.** Dash negado sem debounce: cada aperto é uma decisão `dodge` própria (`response.ts:98-104`).
- **D6.** P4' com ECE 0,098 contra o limite 0,10: margem fina.

**Decisões do autor (2026-11-11):** D1 resolvida: inimigos comuns só se desenvolvem a partir da segunda run (`stack.ts` devolve W 0 enquanto `runIdx < 1`; o chefe segue com o piso 0,65). D2 resolvida: o aparo conta como guarda, `passive_defense` usa (block+parry)/ativos (`habits.ts`); com isso o bloqueador passa a adaptar na luta 1 (o texto do §8.1 sobre o bloqueador descreve a medição anterior a D2). D3: mantido o máximo (a run 1 deve adaptar forte mesmo errando; um confirmado maior nunca é rebaixado). D4: o autor viu jogadores reais e há mais dados, a avaliação sai dos dados reais. D5 e D6 aceitos.

O ritmo exato da barragem (golpes por segundo reais) sai da medição na implementação.

## 7. Chamadas minhas

- Faixas de estamina: `empty` (abaixo do custo de um dash), `low` (abaixo de 50% do máximo de 150), `ok`.
- Força provisória fixa em 0,75 (7 a 8 de 10, no meio) quando o hábito qualifica pela evidência da própria run.
- Evidência mínima da run 1 igual à atual (8 rótulos, 20 s perto).
- Mantidos: no máximo 2 respostas ativas e todos os tetos de justiça.
- 4.3 conforme descrito (ver pergunta em aberto 2).
- **Dois mecanismos, os dois mudam.** Hábitos (`habits.ts`, `BossBrain`: dash, avanço, barragem) e a camada preditiva
  (`PredictiveBrain`: previsão por contexto, W, contramedidas A a D). A "força de 7 a 8" é a do chefe como um todo (ver
  pergunta em aberto 3); em cada mecanismo ela se traduz na sua própria curva.
- **Run em andamento nos hábitos:** uma avaliação separada e simples para a run aberta (hábito qualifica pelos mesmos
  limiares de parcela da run, sem `enterRuns`, sem confiança do perfil e sem histerese), que produz a força provisória;
  `evaluateHabits` para runs fechadas fica como está. `reflex_dash` entra, porque já é por run.
- **Estamina na decisão `dodge` negada:** a decisão é criada no `ResponseTracker` a partir de `player.stamina_denied`
  com `action: 'dodge'` (o evento já leva `ctx`, com `p_stam` do momento). A consulta do chefe lê a estamina do estado
  do jogador no instante da consulta; o treino usa a do evento (momento da decisão).
- **Dados da 0.0.7:** reinterpretados pelo mesmo caminho (o modelo é reconstruído dos eventos), e rodar de novo o
  avaliador offline do 5b com as novas classes e o contexto de 27 faz parte desta entrega.
- **Testes de run 1:** montados com os agentes V0 congelados; se a evidência mínima não for atingida na primeira luta,
  o teste fixa justamente que o chefe não adapta (e usa uma configuração de demonstração para exercitar o caminho).

## 8. Resultados da validação (2026-11-11, versão 0.0.10)

### 8.1 Teste de sistema da run 1 (`src/boss/predictive/run1System.test.ts`)

Agentes V0 congelados, seed 4242, uma sessão de duas runs, `predictiveBoss: {}` (modo perfil). O `playWithPredictiveBoss` ganhou a opção `boss` (padrão: demo após 1 encontro).

- **Evasivo, demo após 5 encontros (run cap 300 s):** a primeira luta tem `boss.adapt` com `provisional: true` (nível 0,75, `far`). É a única variante que atinge a evidência mínima (8 rótulos e 20 s perto) na luta 1, como já medido em `bossSystem.test.ts`.
- **Evasivo após 1 encontro:** realmente falta evidência (13 s perto, 1 rótulo); nenhuma `boss.adapt`, nenhum `NaN`.
- **Bloqueador (demo após 1 encontro):** a evidência mínima é atingida (run 0: dodge 1, block 5, parry 6, 23,6 s perto, 12 rótulos; com o `BOSS_CONFIG` real após 3 encontros: block 19, parry 18, dodge 2, 78 s perto). O `passive_defense` falha porque `habits.ts` (linhas 47-48) conta só block/ativo contra `blockShareMin` 0,6, e o bloqueador reparte a guarda cerca de 50/50 entre bloqueio e aparo (parcela 0,42 a 0,53). Baixar a evidência mínima não mudaria nada para o bloqueador. Se o aparo deve contar para `passive_defense` é decisão do autor em aberto (§6, D2). Decisão do controlador: não forçar o bloqueador a adaptar; o teste fixa o que é verdade.
- **W efetivo:** todo `boss.prediction` tem `w` entre 0,65 (piso) e cerca de 0,77.
- **Justiça nos logs:** avanço ≤ 1,4×, telegrafia nunca menor que a base (janelas de esquiva e golpes que acertam), no máximo 2 `boss.adapt` por entrada. Nenhuma `boss.barrage` disparou nestes logs (o hábito de defesa não qualifica na luta 1), então o limite de 3000 ms da rajada não é exercitado por estes logs; ele é medido em milissegundos em `src/combat/assaltanteController.boss.test.ts`, que aciona o controlador real com golpes de `barrageParams` e pausa de `barragePauseMs` nos níveis 0, 0,75 e 1 e verifica telegrafia intacta, golpes sem sobreposição e rajada entre 1000 e 3000 ms.
- **Inimigos comuns na run 1:** o log antes do primeiro `boss.entry` é idêntico, evento a evento, com e sem a camada preditiva. Sem divergência (o stack do teste não liga `enemies.wisdom`, então isto mostra apenas que a camada preditiva não altera os inimigos comuns). No jogo real a sabedoria dos comuns **não** espera a run 2: o `sessionController` liga `enemies: { wisdom: { source: 'profile' } }` e o `computeWisdom` é lido no início de todo encontro comum (`runDirector.ts`); a confiança dos traços fica diferente de zero após a primeira fronteira de sala, e com o chefe após 3 encontros o terceiro encontro comum da run 1 já tem W > 0 (medido: W = 0, 0, depois 0,434 no evasivo e 0,617 no bloqueador, faixas Espertinho e Astuto). Isto já existia antes desta branch (ver D1 em §6).
- **Dash negado fora de telegrafia:** dashes negados com o inimigo parado ou perseguindo são treinados em `*|neutral|empty`, contexto que o chefe nunca consulta (ele sempre consulta `telegraph`); só os apertos durante uma telegrafia alimentam a contramedida B (coerente com a D1 do design 5b).

### 8.2 Duração da rajada por nível do hábito

| Nível do hábito | Golpes | Rajada |
|---|---|---|
| 0 | 3 | 2112 ms |
| 0,75 (provisório) | 3 | 1888 ms |
| 1 | 4 | 2432 ms |

(Valores medidos na implementação da tarefa 6; o limite de 1000 a 3000 ms é asserido em `assaltanteController.boss.test.ts`.) O ritmo de 2 a 3 golpes por segundo que o autor mencionou não é alcançável sem encurtar a telegrafia: o teto é de 1,67 golpes/s (golpe de 600 ms), dentro da opção (c) da decisão 8 do autor; a rajada fica entre 1 e 3 s.

### 8.3 Avaliador offline (5b) com estamina e dash negado

`npm run preditor -- --players 20 --runs 30 --runs-per-session 10 --cap-ms 600000 --seed 20261108 --out experiments/preditor/out/run4-estamina-1f04f1f` (mesma configuração da `run3-com-metricas`; 149 s). Saída git-ignorada em `experiments/preditor/out/run4-estamina-1f04f1f/`. O número de decisões é idêntico (269315 no alvo de resposta, 450830 no de símbolo): os agentes sintéticos não geram dash negado que o rastreador conte como decisão nova, então a diferença vem só do contexto de 27.

Alvo de resposta (primário), run 3 (0.0.8, 9 contextos) contra run 4 (0.0.10, 27 contextos):

| Estilo | top-1 N-grama run 3 | run 4 | N-grama − A_ctx run 3 | run 4 |
|---|---|---|---|---|
| agressivo | 0,516 | 0,495 | −0,052 | −0,056 |
| evasivo | 0,884 | 0,881 | 0,084 | 0,067 |
| bloqueador | 0,636 | 0,627 | −0,028 | −0,032 |
| paciente | 0,654 | 0,651 | 0,108 | 0,106 |
| variado | 0,371 | 0,352 | 0,072 | 0,058 |
| repetitivo | 0,791 | 0,780 | −0,002 | −0,003 |

Hipóteses (alvo de resposta): P1' refutada nas duas (2 de 4 estilos; mediana evasivo 0,085 contra 0,066, paciente 0,108 contra 0,109, repetitivo −0,003 contra −0,005, bloqueador −0,029 contra −0,029); P2' confirmada nas duas; P3' confirmada nas duas (aleatório 0,022 contra 0,009); P4' confirmada nas duas, mas a margem encolheu (ECE 0,088 contra 0,098, limite 0,10); P5' confirmada (confiança run 1 menos depois −0,030 contra −0,084); P6' descritiva (top-3 na run 1: 0,840 contra 0,837, acaso 0,333). **Nenhum veredito mudou.** Alvo secundário (símbolo): números e vereditos idênticos aos da run 3 (P1 e P2 confirmadas, P3 e P4 refutadas).

Leitura: triplicar os contextos custa um pouco de acurácia (menos dado por contexto; ~0,01 a 0,02 de top-1, mais no evasivo) e de calibração, sem mudar nenhuma conclusão; o ganho esperado (separar o dash sem estamina) só aparece com jogadores que insistem no dash negado, que os agentes sintéticos não fazem. Os agentes são estacionários e sem aprendizado (limitação conhecida).
