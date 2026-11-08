# Referências para a camada preditiva e o chefe preditivo (levantamento de 2026-11-08)

**Método e limite.** Busca na web em 2026-11-08 (16 consultas). Para cada item, a coluna **Situação** diz o que foi visto:

- **V** = título, autores, veículo e ano aparecem em página de editor, repositório ou busca nesta sessão. Páginas ou volume só entram quando a busca os mostrou.
- **M** = vem da memória do modelo, **não foi visto nesta busca**. Conferir autores, volume e páginas antes de citar.

**Nenhum artigo completo foi lido.** O que está em "Uso na tese" é a ideia que o item sustenta segundo o resumo ou o título, não um resultado conferido. Citar só depois de abrir a fonte. As seis referências marcadas como "já na tese" estão na lista de 31 do Apêndice A do documento técnico mestre.

## 1. Modelos de sequência para prever a próxima ação (núcleo do preditor)

| # | Referência | Situação | Uso na tese |
|---|---|---|---|
| 1 | Cleary, J. G.; Witten, I. H. (1984). Data compression using adaptive coding and partial string matching. *IEEE Trans. Communications* 32(4):396-402. | V (veículo, volume, páginas) | Origem do PPM: tenta o contexto mais longo e recua para o mais curto. É o desenho do N-grama com *back-off* da seção 4.5. |
| 2 | Begleiter, R.; El-Yaniv, R.; Yona, G. (2004). On prediction using variable order Markov models. *J. Artificial Intelligence Research* 22. | V (título, veículo, ano; páginas não vistas) | Compara seis modelos de ordem variável (PPM, CTW e outros) em proteínas, texto e música; relata PPM e CTW decomposto entre os melhores. Justifica escolher PPM/CTW como linha principal e N-grama fixo como baseline. |
| 3 | Willems, F. M. J.; Shtarkov, Y. M.; Tjalkens, T. J. (1995). The context-tree weighting method: basic properties. *IEEE Trans. Information Theory* 41(3). | V (autores, título, veículo, ano; páginas não vistas) | CTW: mistura todos os modelos de ordem até *D* com garantia para amostra finita. Candidato a modelo "sem escolher a ordem" com pouco dado. |
| 4 | Begleiter, R.; El-Yaniv, R. (2006). Superior guarantees for sequential prediction and lossless compression via alphabet decomposition. *JMLR* 7. | V (veículo, volume) | Estende CTW para alfabetos grandes por decomposição. O alfabeto de ações do jogo tem mais de 2 símbolos. |
| 5 | O'Neill, A.; Hutter, M.; Shao, W.; Sunehag, P. (2012). Adaptive context tree weighting. arXiv:1201.2056. | V (arXiv; autores não conferidos) | CTW para fontes não estacionárias. O jogador muda de hábito. |
| 6 | Dimitrakakis, C. (2010). Bayesian variable order Markov models. *AISTATS (JMLR W&CP 9)*. | V (página EPFL) | Coloca prior sobre a ordem: contextos longos só quando há dado. Trata o problema de poucas runs. |
| 7 | Ron, D.; Singer, Y.; Tishby, N. (1996). The power of amnesia: learning probabilistic automata with variable memory length. *Machine Learning* 25. | M | Árvores de sufixo probabilísticas, base dos modelos de memória variável. |
| 8 | Karampatziakis, N.; Kozen, D. (2009). Learning prediction suffix trees with Winnow. *ICML*. | V (cs.cornell.edu) | Aprendizado online de árvores de sufixo, ligação com aprendizado online. |
| 9 | Witten, I. H.; Bell, T. C. (1991). The zero-frequency problem: estimating the probabilities of novel events in adaptive text compression. *IEEE Trans. Information Theory* 37(4). | V (título, veículo; páginas não vistas) | Probabilidade de ação **nunca vista**. Sem isso o preditor atribui zero e a log-loss explode. |
| 10 | Bell, T. C.; Witten, I. H.; Cleary, J. G. (1989). Modeling for text compression. *ACM Computing Surveys* 21(4). | V (título, veículo) | Visão geral de modelagem adaptativa e das estratégias de *escape*. |
| 11 | Chen, S. F.; Goodman, J. (1999). An empirical study of smoothing techniques for language modeling. *Computer Speech & Language* 13(4):359-394. | V | Compara Jelinek-Mercer, Katz e Kneser-Ney. Base para escolher o suavizador do N-grama e para o desconto modificado. |
| 12 | Kneser, R.; Ney, H. (1995). Improved backing-off for m-gram language modeling. *ICASSP*. | V (ano divergente entre fontes: 1994/1995; conferir) | Origem do Kneser-Ney. |
| 13 | Hochreiter, S.; Schmidhuber, J. (1997). Long short-term memory. *Neural Computation* 9(8):1735-1780. | M (clássico) | Linha de comparação com rede recorrente. Com poucas runs por jogador, espera-se que ela não supere o N-grama. Isso é hipótese, não achado. |

## 2. Predição de ação e modelagem do oponente em jogos

| # | Referência | Situação | Uso na tese |
|---|---|---|---|
| 14 | Laird, J. E. (2001). It knows what you're going to do: adding anticipation to a Quakebot. *Proc. Int. Conf. Autonomous Agents*, DOI 10.1145/375735.376343. | V; **já na tese** | O bot simula o oponente com as próprias regras para antecipar e montar emboscada. Contraste: aqui o modelo aprende com o histórico do jogador. |
| 15 | Chiu, Y.-J. et al. (2014). *J. Internet Technology* 15(7):1209-1215. | **já na tese** | N-grama com árvore de sufixos em jogo, ganho ≈ 40%. |
| 16 | Yamamoto, K.; Mizuno, S.; Chu, C. Y.; Thawonmas, R. (2014). Deduction of fighting-game countermeasures using the k-nearest neighbor algorithm and a game simulator. *IEEE CIG*. | V parcial (PDF do laboratório Ritsumeikan; **título e autores a conferir**) | IA de jogo de luta que prevê o próximo ataque do oponente por k-NN e escolhe a contramedida simulando; usa a partida em andamento (problema de *cold start* é citado na página da competição). Contraste: k-NN sem memória entre partidas. |
| 17 | Graepel, T.; Herbrich, R.; Gold, J. (2004). Learning to fight. *Proc. Int. Conf. Computer Games: AI, Design and Education*, p. 193-200. | V | Aprendizado por reforço (SARSA) em jogo de luta comercial; contraste: aprende política, não prevê o jogador. |
| 18 | van den Herik, H. J.; Donkers, J.; Spronck, P. (2005). Opponent modelling and commercial games. *IEEE CIG*. | V (PDF) | Enquadra o modelo do oponente em jogos comerciais; exige lidar com mudanças do oponente ao longo do tempo. |
| 19 | Bakkes, S.; Spronck, P.; van den Herik, J. (2009). Opponent modelling for case-based adaptive game AI. *Entertainment Computing* 1:27-37. | V | Em RTS, a IA adaptativa fica mais eficaz com modelagem do oponente. |
| 20 | Spronck, P.; Ponsen, M.; Sprinkhuizen-Kuyper, I.; Postma, E. (2006). Adaptive game AI with dynamic scripting. *Machine Learning* 63. | V; **já na tese** | Mecanismo de adaptação do chefe por pesos de regras; fixa requisitos de aprendizado online (velocidade, eficácia, robustez, eficiência). |
| 21 | Nashed, S.; Zilberstein, S. (2022). A survey of opponent modeling in adversarial domains. *JAIR* 73:277-327, DOI 10.1613/jair.1.12889. | V | Levantamento geral: extração de atributos, algoritmos de aprendizado e abstração de estratégia. Ancora o enquadramento do capítulo. |
| 22 | Hunicke, R.; Chapman, V. (2004). AI for dynamic difficulty adjustment in games. *AAAI Workshop*, p. 91-96. | V; **já na tese** | DDA reativo/proativo, contraste: este trabalho adapta o **comportamento** do inimigo ao hábito, não só o parâmetro de dificuldade. |
| 23 | Mahlmann, T.; Drachen, A.; Togelius, J.; Canossa, A.; Yannakakis, G. N. (2010). Predicting player behavior in Tomb Raider: Underworld. *IEEE CIG*, p. 178-185. | V | Predição supervisionada de comportamento (abandono, tempo de conclusão) com telemetria; acurácia moderada atribuída a poucas métricas e ruído. |
| 24 | Drachen, A.; Canossa, A.; Yannakakis, G. N. (2009). Player modeling using self-organization in Tomb Raider: Underworld. *IEEE CIG*. | V | Agrupamento de 1365 jogadores em quatro tipos. Contraste com perfil contínuo por dimensão. |
| 25 | Yannakakis, G. N.; Spronck, P.; Loiacono, D.; André, E. (2013). Player modeling. *Dagstuhl Follow-Ups* 6. | V | Taxonomia de modelo de jogador (entrada, saída, modelo computacional). |
| 26 | Yannakakis, G. N.; Togelius, J. (2015). A panorama of artificial and computational intelligence in games. *IEEE Trans. Computational Intelligence and AI in Games* 7(4). | V (título, ano; volume e páginas não vistos) | Contexto de modelagem de jogador entre as áreas de IA em jogos. |
| 27 | Machado, M. C.; Fantini, E. P. C.; Chaimowicz, L. (2011). Player modeling: towards a common taxonomy. *SBGames*. | **já na tese** (páginas parciais) | Taxonomia nacional. |
| 28 | Machado, M. C. (2013). *Uma metodologia para modelagem de jogadores baseada em aprendizado de máquina*. Dissertação, UFMG. | V (catálogo BDTD) | Produção nacional: classificação binária de preferências no Civilization IV, acurácia acima de 60% na maioria. |
| 29 | Min, W. et al. Bipartite LSTM para simular jogadores em narrativa interativa (Crystal Island). *AIIDE*. | V parcial (PDF OJS da AAAI; **autores, título e ano a conferir**) | LSTM para predição de ação do jogador, multitarefa; exemplo de modelo neural em ambiente com muito dado. |

## 3. Como as pessoas escolhem sequências (por que o preditor pode funcionar)

| # | Referência | Situação | Uso na tese |
|---|---|---|---|
| 30 | Wagenaar, W. A. (1972). *Sequential response bias: a study on choice and chance*. Instituto de Percepção TNO, Soesterberg. | V (tese em PDF) | Pessoas mostram viés sequencial: preferem ou evitam alternativas conforme as escolhas anteriores. Sustenta a hipótese de que sequências de ação de jogador não são aleatórias. |
| 31 | Bar-Hillel, M.; Wagenaar, W. A. (1991). The perception of randomness. *Advances in Applied Mathematics* 12:428-454. | M | Revisão do viés de alternância excessiva e da falácia do apostador. |
| 32 | Stafford, T.; Dewar, M. (2014). Tracing the trajectory of skill learning with a very large sample of online game players. *Psychological Science*. | **já na tese** | Variar no início prevê desempenho posterior. |

## 4. Avaliação do preditor (prequencial, escores próprios, calibração)

| # | Referência | Situação | Uso na tese |
|---|---|---|---|
| 33 | Dawid, A. P. (1984). Present position and potential developments: some personal views. Statistical theory. The prequential approach. *J. Royal Statistical Society A* 147(2):278-292. | V | Avaliação prequencial: prever o passo *t* só com o passado. É a avaliação da seção 4.5. |
| 34 | Gneiting, T.; Raftery, A. E. (2007). Strictly proper scoring rules, prediction, and estimation. *J. American Statistical Association* 102(477):359-378. | V parcial (citada em fontes secundárias; **não aberta**) | Teoria da log-loss e do Brier como regras próprias. |
| 35 | Brier, G. W. (1950). Verification of forecasts expressed in terms of probability. *Monthly Weather Review* 78(1):1-3. | M (clássico) | Escore de Brier. |
| 36 | Murphy, A. H. (1973). A new vector partition of the probability score. *J. Applied Meteorology* 12:595-600. | M | Decomposição confiabilidade, resolução e incerteza. |
| 37 | Silva Filho, T. et al. (2023). Classifier calibration: a survey on how to assess and improve predicted class probabilities. *Machine Learning*; arXiv:2112.10327. | V (arXiv; veículo final não conferido) | Curvas de confiabilidade e erro de calibração para o gráfico do HUD. |

## 5. Adaptação não estacionária e uso da incerteza pelo chefe

| # | Referência | Situação | Uso na tese |
|---|---|---|---|
| 38 | Raj, V.; Kalyani, S. (2017). Taming non-stationary bandits: a Bayesian approach. arXiv:1707.09727. | V | *Thompson sampling* com desconto: pesos antigos pesam menos. Modelo para o chefe explorar o hábito sem ficar preso ao passado. |
| 39 | Pelánek, R. (2017). Bayesian knowledge tracing, logistic models, and beyond: an overview of learner modeling. *UMUAI* 27. | **já na tese** | Modelagem por oportunidade. |

## 6. Lacunas que esta busca não fechou

- **Motta et al. (2015, SBGames)**, já na tese e **não encontrada**, continua sem confirmação.
- Não apareceu artigo que use **N-grama ou PPM para prever a próxima ação do jogador em jogo de ação** e mostre curva de acurácia contra tempo de jogo. A formulação desta tese parece ficar entre a literatura de compressão de sequência e a de oponente em jogo de luta, e é uma afirmação sobre o que esta busca achou, não sobre toda a literatura.
- **Predição de ação em jogos de luta** além de k-NN (itens 16 e 17) e do trabalho do Paraná (2026, cadeias de Markov de ordem *m* com probabilidades não estacionárias; PDF `inf.ufpr.br/vinicius/files/COTB-2026-3.pdf`, **autores e título não conferidos**). Vale ler antes de afirmar ineditismo.
- Faltam artigos nacionais recentes (SBGames 2020-2025) sobre modelagem de jogador por sequência. Os que a busca mostrou são dissertações sobre abandono (UFBA, 2023) e telemetria (PUC-Rio, 2022), sem leitura.
- *Dynamic scripting* em jogo de ação em tempo real (2026, Unity, side-scroller): a busca citou um estudo, sem título confirmado.

## 7. Próximo passo sugerido

Abrir os itens 2, 3, 11, 16, 21 e 33 (os mais centrais), confirmar volume e páginas, e só então copiar para a lista do documento da tese.
