# Preditor de ação e chefe preditivo — design

Data: 2026-11-08. Estado: **rascunho para o autor ler**; nada implementado. O autor pediu para pular as perguntas, então todas as escolhas abaixo são **decisões minhas**, marcadas como tal, e o que depende do autor está na seção 9. Referências: `docs/pesquisa/referencias-preditivo-boss.md` (números entre colchetes, ex. [2]).

## 1. Intenção e por quê

A tese (D-0, 2026-10-16): o **sistema de perfil e análise do jogador** é o produto; o chefe é o dispositivo de validação. O perfil descreve **como** o jogador joga (6 dimensões, já validadas por simulação na V0.2). Falta a camada que diz **o que ele vai fazer** (sub-projeto 5b, seção 4.5 do documento técnico mestre) e o uso dela pelo chefe. Pergunta de pesquisa operacional: **a próxima ação do jogador é previsível a partir do histórico acumulado, a previsão melhora com mais jogo e um chefe que a usa derrota o hábito do jogador melhor do que um chefe sem ela?**

O autor definiu também que o chefe parte **Incompetente** (decide mal por falta de dado) e sobe até **Sábio**, usando os dados desde a run 1 mesmo sem ter enfrentado o chefe. A régua `W` (`src/enemy/wisdom.ts`) já existe e é a mesma.

## 2. Metas, não metas, anti-metas

**Metas**
- M1. Um preditor que dá, a cada decisão do jogador, uma **distribuição de probabilidade** sobre a próxima ação, com confiança calibrada.
- M2. Avaliação **prequencial** [33], offline, sobre logs de agentes sintéticos e de jogo real, com curva acurácia × quantidade de jogo.
- M3. O chefe consome a distribuição para antecipar, com intensidade controlada por `W` e pela calibração.
- M4. Validação do chefe por **ablação** (sem previsão, com hábitos atuais, com previsão).

**Não metas**
- Rede neural no jogo (LSTM [13] só como comparação offline opcional, fora do escopo mínimo).
- Prever posição contínua ou o instante exato de cada tecla.
- Dimensão 7 e estudos com humanos (continuam fora; os resultados são de simulação).

**Anti-metas** (seria falha mesmo que "funcione")
- Chefe injusto: dano inevitável, telegrafia encurtada, barragem sem janela de esquiva.
- Chefe que "lê o input" do jogador: o modelo usa só o que o log registra de ações **já ocorridas**.
- Resultado que só vale porque o chefe muda o que o jogador faz sem que se controle isso (seção 6).

## 3. O que já existe (verificado nesta sessão pela memória do projeto, conferir no código antes de implementar)

- Log de eventos com `player.action` (tipo, arma), defesas, cancelamentos e `ctx` (distância, estados, estamina, tempo desde a última ação).
- Chefe: `HabitEvidence`/`evaluateHabits` (4 hábitos), `planBoss` com portão `facedBoss` e entrada em 3 runs, respostas limitadas (`advanceMult` ≤ 1,4, recarga do dash ≤ 4000 ms, barragem ≤ 50% / 1,5×). Usa só `distance` e `defensive_repertoire`.
- Régua `W` e degraus; `computeWisdom(view)` lê o relógio traço **depois** dos limites de encontro/sala.
- Agentes sintéticos de 7 estilos (V0/V0.1/V0.2), imutáveis.

## 4. Preditor (sub-projeto 5b)

**Símbolo e unidade (minha escolha).** Uma **decisão** é cada `player.action` e cada defesa registrada (esquiva, bloqueio, recuo). Símbolo = (classe da ação ou defesa) × (faixa de distância: perto / médio / longe) × (estado do inimigo: neutro / telegrafando / recuperando). O alfabeto fica em dezenas de símbolos, não em centenas. `player.cancel` sem `player.action` seguinte é registrado como símbolo próprio de cancelamento (lacuna já documentada no documento técnico).

**Modelos comparados (todos online, atualizados a cada decisão):**
1. Linha de base A: ação mais frequente (por jogador).
2. Linha de base B: repetir a última.
3. **N-grama de ordem ≤ 3 com *back-off* tipo PPM** [1][2][11]. Probabilidade de símbolo novo pelo método de *escape* [9][10] (sem zero). É o modelo principal.
4. Variante com **decaimento** das contagens (γ a calibrar), contra a versão **sem decaimento** que acumula entre sessões (D4 revisada).
5. Opcional: CTW [3][4] ou modelo bayesiano de ordem variável [6] se o PPM ficar abaixo do esperado.

**Memória.** Contagens sem decaimento por jogador, persistidas junto com o perfil, reconstruídas do log. Mudança de `GAME_VERSION` zera o modelo (mesma regra do perfil e da evidência do chefe).

**Atributos de contexto.** Primeira versão: só o símbolo. As dimensões do perfil entram como *prior* (família A dá a taxa base) numa segunda versão, se a primeira não superar as linhas de base.

**Saída.** Distribuição sobre símbolos, `top1`, `top3`, entropia da distribuição e **confiança** = probabilidade de `top1`.

## 5. Avaliação do preditor (pré-registrar antes de rodar, como na V0.2)

Avaliação prequencial [33]: prever o passo *t* só com o passado, sobre logs de 30 runs por jogador replicado (reaproveitando os agentes e a infraestrutura da V0.2 sem editar os arquivos imutáveis; código novo em `src/experiments/preditor/`).

Métricas: acurácia top-1 e top-3, log-loss e Brier [34][35], decomposição de Brier [36], curva de confiabilidade e erro de calibração [37], entropia condicional por estilo.

Hipóteses a pré-registrar (limiares a fixar com o autor antes de ver dados):
- **P1** o N-grama supera as duas linhas de base em top-1 nos estilos com repertório não uniforme (repetitivo, bloqueador, evasivo, paciente).
- **P2** a acurácia sobe com o histórico acumulado (curva crescente até estabilizar), sem decaimento ≥ com decaimento em jogador estacionário.
- **P3 (controle negativo)** no estilo **aleatório** o preditor **não** supera a linha de base A por margem relevante. Se superar, há vazamento ou erro de medida. Sustentada por [30][31] só como motivação.
- **P4** calibração: erro de calibração esperado abaixo de um limiar (a fixar) a partir de *n* decisões.
- **P5** em run 1 (poucas decisões) o modelo **sabe que não sabe**: confiança média baixa, e a acurácia não é pior que a baseline A.
- **P6** perfil de uma run: top-3 na run 1 acima do acaso (descritivo, sem limiar de aceitação, mesma lógica do k = 1 da V0.2).

Limitação a declarar de antemão: agentes sintéticos estacionários e sem aprendizado; validade discriminante entre agentes não é validade em humanos.

## 6. Chefe preditivo

**Quando o chefe consulta.** No início de cada decisão do chefe (escolha do próximo padrão e do momento do ataque), usa a distribuição do jogador **condicionada ao contexto atual** (distância, estado). Não prevê a tecla seguinte: prevê a **classe de resposta** do jogador (esquivar, bloquear, recuar, atacar, ficar parado).

**O que o chefe faz com a previsão (minhas escolhas; todas dentro dos tetos de justiça):**
- Se a previsão é "esquiva" com confiança alta: escolher o padrão cuja janela pune a esquiva no mesmo instante (variar o atraso dentro da faixa de telegrafia **sem encurtá-la**).
- Se é "bloqueio": preferir o padrão que o bloqueio absorve menos (investida longa) ou esperar a recuperação do bloqueio.
- Se é "recuo / manter distância": avançar ou lançar barragem dentro dos limites atuais.
- Se é "atacar": recuar ou abrir a janela de punição que já existe.

**Papel de `W` (régua de sabedoria do chefe, a mesma dos inimigos comuns):**
- O limiar de confiança para agir é `τ(W)`: alto em Incompetente (quase nunca age sobre a previsão), baixo em Sábio, mas **nunca abaixo da confiança calibrada mínima** que a avaliação P4 sustentar.
- Em Incompetente o chefe usa um modelo quase uniforme e, de propósito, às vezes escolhe contra a previsão (decisão errada declarada, como o autor pediu); a fração de erro deliberado cai com `W`.
- Dados usados **desde a run 1**: o portão `facedBoss` e a entrada em 3 runs saem do cálculo de `W` e do preditor. Esse ajuste do chefe atual é um passo separado (seção 8).

**Realimentação (risco de pesquisa).** O chefe muda o que o jogador faz. O preditor treinado nos encontros **com** chefe aprende uma dinâmica que depende do chefe. Mitigações: (a) o modelo principal treina com **todas** as ações do jogo, e o chefe só consulta; (b) a avaliação offline P1–P6 usa logs **com o chefe desligado**; (c) a ablação da seção 7 compara o mesmo agente contra chefes diferentes; (d) o log guarda cada previsão feita pelo chefe (`boss.prediction {top1, p1, entropy, acted, W}`) para auditar depois.

## 7. Validação do chefe (ablação, pré-registrar)

Agentes sintéticos contra três chefes: **C0** sem previsão (parâmetros atuais sem hábitos), **C1** chefe atual por hábitos, **C2** chefe preditivo. Mesma semente por par. Desfechos: dano médio recebido pelo chefe por minuto, tempo até a vitória do jogador, taxa de esquiva bem-sucedida do agente, fração de ataques do chefe que acertam. Esperado (hipótese, não achado): C2 reduz a taxa de esquiva e a vitória dos estilos previsíveis (repetitivo, bloqueador, evasivo), sem efeito no aleatório, e sem aumento de dano inevitável (checagem de justiça nos tetos). Mesmo critério de honestidade da calibração dos inimigos: reportar por estilo, não só a mediana.

## 8. Decomposição em sub-projetos e ordem (recomendação)

1. **5b-1 Preditor + avaliação offline** (seções 4–5): biblioteca pura em `src/predictor/`, harness e pré-registro. Não toca o jogo. Entrega a curva acurácia × jogo (P2) e a calibração (P4). *Começar por aqui.* **Implementado em 2026-11-08 no branch `preditor-5b1` (872500d), só smoke; a execução completa espera as decisões da seção 11.** **Atualização 2026-11-09 (5b-1b, branch `preditor-5b1`):** decisões da seção 11 tomadas e registradas na seção 12; alvo de resposta com contexto, comparador A_ctx e relatório por alvo implementados; smoke executado (P3' do alvo primário passou); execução completa ainda não realizada.
2. **5b-2 Persistência e HUD de previsão**: modelo persistido com o perfil e painel com acurácia acumulada, confiança e curva de calibração (M16 do documento técnico).
3. **6a Chefe consome a previsão** (seção 6) com `W`, sem o portão `facedBoss` e sem a entrada em 3 runs; evento `boss.prediction`; `GAME_VERSION` sobe.
4. **6b Validação por ablação** (seção 7).

Cada passo termina com testes, revisão e playtest antes do próximo; 5b-1 pode rodar sem jogador humano.

## 9. O que depende do autor

- **Limiares** das hipóteses P1–P6 (proponho P1: top-1 ≥ baseline A + 0,05 em pelo menos 3 dos 4 estilos; P3: diferença ≤ 0,03; P4: erro de calibração ≤ 0,10 com 200 decisões), e se o pré-registro vale como na V0.2.
- Se o **erro deliberado em Incompetente** (chefe escolhe contra a previsão às vezes) é aceitável para o jogador ou deve ser só "ignorar a previsão".
- Se a ablação C0/C1/C2 basta como validação do chefe ou se o orientador exige jogadores humanos.
- Quais artigos da lista abrir primeiro e em que formato entram na tese (seção 7 de `referencias-preditivo-boss.md`).

## 10. Riscos conhecidos

- Poucas decisões por jogador na run 1: o N-grama de ordem 3 quase não tem dado; o back-off e o *prior* de família A carregam a previsão. P5 mede isso.
- Alfabeto grande demais dilui contagens; se P1 falhar, reduzir faixas de contexto antes de trocar de modelo.
- Resultado favorável só em agentes estacionários: declarar na tese.
- O chefe que ajusta o próprio comportamento muda a distribuição do jogador (não estacionária); coberto parcialmente pelas mitigações da seção 6.

## 11. Achados do 5b-1 e decisões pendentes antes da execução completa

Revisão final (2026-11-08). Nenhum vazamento encontrado; prequencial confere. O smoke (3 jogadores por estilo, 6 runs; números descritivos, não resultados) trouxe um achado de desenho:

- **O controle negativo P3 falhou no smoke** (aleatório: N-grama acima da linha A por 0,104 após corrigir o cancelamento; antes 0,159; limite 0,03). Diagnóstico: o *agente* aleatório escolhe de forma independente, mas o *fluxo de símbolos* tem estrutura do jogo (faixa de distância e fase do inimigo vêm do estado do jogo; defesas são desfechos cronometrados pelo ataque inimigo). A linha A (mais frequente) é o comparador errado para esse fluxo. Num fluxo só de classe e sem cancelamentos, P3 passou (mediana −0,031) e o repetitivo deixou de passar em P1: P1 e P3 medem o mesmo artefato.
- **Corrigido (872500d):** `player.cancel` com `by:'attack'` não é decisão (spec §4); P5 com tolerância `cd < -EPS`; curva por ordinal de run com evidência; texto de P3 cita a estrutura do jogo.
- **Decisões do autor (nada disso foi alterado no código):**
  1. **[DECIDIDO 2026-11-09, ver §12] Alvo e baseline (C2):** (a) P3' em fluxo só de classe, sem cancelamentos, e/ou (b) linha A condicionada ao contexto (A_ctx = classe mais frequente dada faixa e fase no momento da decisão), com o N-grama condicionado ao mesmo contexto. Conforme §6, o alvo do chefe é a *classe de resposta* com faixa e fase como contexto conhecido, não parte do símbolo previsto. Registrar como emenda ao pré-registro citando este diagnóstico; manter as linhas P1/P3 atuais como secundárias.
  2. **[DECIDIDO 2026-11-09, ver §12] Cancelamentos por `move`/`dash`:** continuam contando como decisão; decidir se fazem parte do alvo.
  3. **[DECIDIDO 2026-11-09, ver §12] `player.defense` é desfecho, não tentativa** (só dispara em esquiva/bloqueio bem-sucedidos): declarar na tese ou contar `player.dodge` como a decisão de esquiva.
  4. **[DECIDIDO 2026-11-09, ver §12] P4:** ECE sobre todos os passos de jogadores com >= 200 decisões (como está) ou só a partir do passo 200.
  5. **[DECIDIDO 2026-11-09, ver §12] P1:** decidir contra a linha A apenas (como está) ou contra A e B (§5 diz as duas; B tem acerto ~0 porque quase não há repetição consecutiva).
  6. **[PENDENTE]** Métricas do §5 ainda não implementadas: decomposição de Brier, entropia condicional por estilo e entropia da distribuição; `decay = 0,9` é valor não calibrado.
  7. **[PENDENTE]** Limiares provisórios da §9.

## 12. Emenda ao pré-registro (2026-11-09)

Escrita antes de qualquer execução completa. Não apaga o §5 nem o §11: acrescenta o alvo primário e corrige o comparador; o alvo de símbolo do 5b-1 continua, como secundário.

**Diagnóstico (do §11).** O controle negativo P3 falhou no smoke do 5b-1 (aleatório: N-grama acima da linha A por 0,104; limite 0,03). O agente aleatório escolhe de forma independente, mas o fluxo de símbolos carrega estrutura do jogo (faixa de distância e fase do inimigo vêm do estado do jogo; defesas são desfechos cronometrados pelo ataque inimigo). A linha A (mais frequente, sem contexto) é o comparador errado para esse fluxo, e P1 e P3 passaram a medir o mesmo artefato.

**Decisões do autor (2026-11-09).**
1. **Alvo primário = classe de resposta do jogador**; faixa de distância e fase do inimigo são **contexto conhecido** no momento da decisão, não parte do que se prevê. O comparador de controle é a **linha A condicionada ao contexto** (`A_ctx` = classe mais frequente dada a faixa e a fase). Os P1/P3 antigos (alvo símbolo) ficam como **secundários**.
2. **Cancelamentos por `move`/`dash` ficam fora do alvo** (`by:'attack'` já estava fora, §4). Não existe classe `cancel` no alvo de resposta.
3. **Esquiva é tentativa; bloqueio, aparo e recuo são desfecho.** Conta-se `player.dodge` como a decisão de esquiva e ignora-se `player.defense{label:'dodge'}` (desfecho da mesma esquiva). `block`, `parry` e `retreat` só existem como `player.defense` (dispara quando a janela expira sem defesa mitigada e sem acerto); esses três só existem como desfecho, mas o contexto vem do `enemy.attack_start` do mesmo ataque e o `retreat` de uma janela que já tem esquiva é descartado (D1 e D2, resolvidas).
4. **P4**: o ECE é calculado só sobre os passos com `step >= 200` (`P4_FROM_STEP_RESPONSE`).
5. **P1**: o N-grama condicionado precisa superar **A_ctx e B juntas**, com margem 0,05 contra as duas (mediana das réplicas), em pelo menos 3 dos 4 estilos de P1.
6. **Execução completa só depois de o P3' passar no smoke.** Se o P3' do alvo primário falhar no smoke, **a execução para e reporta**: não se ajusta modelo, limiar nem alvo para fazê-lo passar. Os limiares seguem provisórios (§9).

**Definição do alvo e dos comparadores.**
- Alvo primário: classe de resposta (9 classes) dado o contexto conhecido (faixa de distância, fase do inimigo). Acaso do top-3: 3/9.
- Preditor principal: N-grama de contexto, com e sem decaimento (0,9, valor não calibrado). Ele tem um **nível sem contexto**: a cadeia de recuo é uniforme, depois global (sem contexto), depois as ordens com contexto. Assim, com pouco dado o modelo cai para a distribuição global em vez de uma contagem vazia.
- Comparadores: `A_ctx` (classe mais frequente dado o contexto), A global (classe mais frequente sem contexto) e B (repete a última classe).
- Avaliação prequencial como no §5 (prever, pontuar, depois observar). O relatório tem duas seções, primário e secundário, cada uma com P1–P6, o aleatório em sub-seção própria e a curva por run.

**Escolhas provisórias do controlador.** (1) **Nível global do N-grama de contexto** (uniforme, depois global, depois as ordens com contexto): escolha do controlador feita durante a revisão do 5b-1b, não vem da spec nem do autor. Motivo: sem esse nível, um contexto nunca visto cairia para o uniforme enquanto `A_ctx` cai para a moda global, o que enviesaria P1'/P3' contra o N-grama. Em aberto para o autor. (2) `P4_MIN_EVAL_STEPS = 50`: no alvo de resposta, P4 só inclui jogadores com pelo menos `P4_MIN_DECISIONS + 50 = 250` decisões, para o ECE ter ao menos 50 passos após o passo 200. Não vem da spec nem do autor; é provisória e deve ser confirmada.

**Resultado do smoke de 2026-11-09 (descritivo, não é resultado).** P3' do alvo primário passou (aleatório: −0,021; limite 0,03), então a regra da decisão 6 permite a execução completa. No mesmo smoke, P1' do alvo primário foi refutada (1 de 4 estilos), o que é só um sinal de 3 jogadores por estilo.

**Empates de top-1.** Em empate, o top-1 desempata para a primeira classe na ordem de `RESPONSE_CLASSES` (light), tanto em `A_ctx` quanto no N-grama; é simétrico para o top-1.

**Declarações da revisão final do 5b-1b (D1 e D2 resolvidas em 2026-11-09; D3–D5 seguem abertas).**
- **D1. RESOLVIDA em 2026-11-09 (aprovada pelo autor).** O contexto de `block`/`parry`/`retreat` vinha do `player.defense` (instante do desfecho): o `parry` saía sempre `near|recovering` porque o próprio aparo deixa o inimigo em `recovering` (127/127 no bloqueador). Agora o contexto vem do `enemy.attack_start` pendente do mesmo ataque (decisão-tempo), com o contexto do desfecho só como reserva quando não há `attack_start` (projétil). O `attack_start` pendente é fechado por qualquer `player.defense` e zerado na troca de run/encontro; combo (dois `attack_start`) dá um contexto por golpe. Efeito no smoke (seed 4242): bloqueador N-grama − A_ctx caiu de 0,047 para −0,034, ou seja, o ganho anterior do bloqueador era em boa parte o rótulo do aparo; P3' continua passando (−0,011; antes −0,021); P1' continua refutada (1 de 4); top-3 na run 1 foi de 0,786 para 0,857 (mediana de 21 jogadores). O smoke é descritivo e tem n = 3 por estilo (D4).
- **D2. RESOLVIDA em 2026-11-09 (aprovada pelo autor).** Um `retreat` cuja janela de ataque (desde o `enemy.attack_start`) já contém um `player.dodge` é descartado: é a mesma reação contada duas vezes; a esquiva permanece. Efeito no smoke: evasivo N-grama − A_ctx 0,078 → 0,065.
- **D3. Expectativa para P1' (registrada antes da execução completa).** Os agentes sintéticos da V0.1 são políticas sem memória condicionadas ao estado do jogo (por exemplo, `repetitivo` sempre joga o golpe leve e sorteia a defesa i.i.d. por ataque); dado o contexto, a moda é ótima. O ganho 0,000 do repetitivo sobre A_ctx no smoke (N-grama e A_ctx acertam o mesmo top-1 em ~95,8% dos passos) é propriedade do agente, não erro de medida. P1' só pode passar onde a mecânica do jogo ou um hábito de punição criam sequências (evasivo, bloqueador). Uma refutação não deve ser lida depois como falha do preditor.
- **D4. Poder do P3'.** Com n = 3 e ~95 decisões por jogador, o erro-padrão por jogador é de cerca de ±0,03 a 0,05: "passou o portão" significa "não falha grosseiramente".
- **D5. Recomendação (não implementada; descritiva, não altera o pré-registro).** Reportar uma medida de dispersão ao lado de cada mediana de 20 réplicas (IQR ou o número de réplicas com diferença ≥ margem).

**Execução completa de 2026-11-10 (seed 20261108, 7 estilos × 20 jogadores × 30 runs; código em `0ef4aee`, depois acrescida a IQR).** Limiares e decaimento 0,9 foram congelados como estavam antes de rodar; a IQR foi decidida pelo autor antes da execução. Rodou-se duas vezes: a run 1 sem IQR (guardada fora do repositório em `experiments/preditor/out/run1-sem-iqr-0ef4aee/`) e a run 2 com IQR e contagem de réplicas acima da margem (`run2-com-iqr/`); jogadores, vereditos e números são idênticos nas duas (a IQR só acrescenta informação), o que também confirma o determinismo. Alvo primário: P1' refutada (2 de 4: evasivo 0,085 e paciente 0,108 passam; repetitivo −0,003 e bloqueador −0,029 não), P2'–P5' confirmadas, P6' descritiva 0,840 contra acaso 0,333. Alvo secundário (símbolo): P3 refutada (0,144, artefato já documentado) e P4 refutada (ECE 0,140).

**Métricas descritivas (2026-11-10, decisão delegada ao controlador pelo autor).** Implementadas sem alterar P1–P6: decomposição de Murphy do Brier binário do top-1 (confiabilidade, resolução, incerteza) em `scoring.ts`, entropias empíricas H(R) e H(R|C) por jogador em `entropy.ts` (alvo de resposta), seção "Métricas descritivas" no relatório, e um teste de paridade do N-grama de contexto contra um oráculo PPM-C independente (igual a 1e-12 em sequência pseudoaleatória com 3 contextos) e contra o N-grama de símbolo (mesmo top-1 numa sequência periódica). Execução completa repetida como `run3-com-metricas/`: jogadores e vereditos idênticos às runs 1 e 2. Leitura: o contexto sozinho já explica H(R) − H(R|C) ≈ 1,0 bit no bloqueador e no evasivo e ≈ 1,3 no paciente, o que é coerente com P1' refutada nos estilos cujo comportamento é função do estado do jogo (D3).

**Emenda 2026-11-11 (chefe na run 1, versão 0.0.10).** O contexto do modelo passou de 9 para 27 entradas (`faixa|fase|estamina`, estamina em `empty` abaixo de 30, `low` abaixo de 75 e `ok` a partir daí, de `p_stam` do evento); treino e consulta usam a mesma função de contexto. A tentativa negada de dash (`player.stamina_denied` com ação `dodge`) passa a ser uma decisão de classe `dodge` com o contexto da hora, de modo que quem insiste no dash sem estamina tem `dodge` como previsão dominante no contexto `empty`. Os vereditos pré-registrados não mudaram (definições intactas); a reexecução completa com as novas classes e os 27 contextos está na seção de resultados da spec `2026-11-11-perfil-1-0-chefe-run1-design.md`.

**Fechamento do preditor para o Perfil 1.0 (decisões do autor, 2026-11-11).**
- **Limiares e decaimento aceitos como estão:** P1–P6, `P4_MIN_EVAL_STEPS = 50` e `decay = 0,9` ficam congelados; nenhuma recalibração para o 1.0.
- **P1 refutada entra como dado, não como falha.** Na última execução completa (`run4`, estamina, 27 contextos), 2 de 4 estilos passam (evasivo +0,066, paciente +0,109; repetitivo −0,005 e bloqueador −0,029 não), coerente com D3 (agentes sem memória, onde a moda do contexto já é ótima). Nenhum ajuste foi feito para forçar o P1.
- **Variado × aleatório (alvo de resposta, run4, 20 jogadores por estilo, medianas):** top-1 do N-grama 0,355 contra 0,306 (P(variado > aleatório) = 0,93); ganho sobre `A_ctx` +0,057 contra +0,009 (0,95); log-loss 1,821 contra 1,945. O aleatório fica no nível da linha de base (P3 confirmada); o pior variado (+0,023) fica abaixo do melhor aleatório (+0,052), então há sobreposição. Descritivo: agentes sintéticos, n = 20. No alvo de símbolo não há separação (0,315 contra 0,316), pela regularidade do jogo já documentada. O preditor de resposta é o atributo sequencial do Perfil 1.0.
- **Painel de previsão (5b-2, acurácia acumulada e curva de calibração) adiado** para a melhoria da HUD de análise. A persistência do modelo não é necessária: ele é reconstruído do log.
