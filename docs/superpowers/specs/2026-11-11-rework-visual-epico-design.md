# Rework visual "épico": design

Data: 2026-11-11. Base: master `d397af0` (jogo 0.0.11, 2025 testes). Autor: Lucas.
Estado: proposta para aprovação do autor. Nada foi construído.

## 1. Intenção

As mecânicas estão prontas e o Perfil 1.0 não tem mais nada a implementar. O jogo, porém, ainda tem cara de protótipo: HUD em texto de debug, sprites só com idle e walk, corte seco entre telas, nenhum som, nenhum efeito de partícula. O autor quer que a experiência seja fluida e bonita, para que quem joga tenha uma boa experiência.

O único norte estético dado pelo autor é **"épico"**, detalhado depois como **"Elden Ring sem a pegada dark"**. O chefe deve ser o ponto mais impactante. A arena deve variar a estética dos tijolos e a silhueta a cada sala.

Há um segundo motivo, do lado da pesquisa. O autor observou que quase ninguém usava o bloqueio "por falta de feedback visual", e nos dados reais 14 de 18 jogadores morrem na run 1 com no máximo um encontro vencido. Feedback claro é condição para o perfil medir o jeito de jogar, e não a falta de informação do jogador.

## 2. Objetivos, não-objetivos e anti-objetivos

**Objetivos**
- Identidade visual única e coerente em todo o jogo (menu, arena, HUD, telas de fim).
- Todo evento de combate tem resposta visual e sonora proporcional à sua importância.
- Personagens animados em todas as ações, com a arma visível.
- O chefe tem entrada, presença e morte marcantes.
- A arena muda de aparência e de silhueta a cada sala, de forma procedural e determinística.
- HUD de jogador desenhada (não texto), separada da HUD de desenvolvimento.
- Fluxo sem cortes secos: carregamento, transições, tela de morte e de vitória, recomeço rápido.
- Opções de conforto: tremor de tela, flashes e volume.

**Não-objetivos**
- Qualquer mudança de mecânica, balanceamento, hitbox, tempo, IA, perfil, preditor ou chefe adaptativo.
- A tela de análise e o painel de previsão (item 4 do roteiro; trabalho separado).
- A tela de perfil voltada ao jogador.
- Inimigos novos, armas novas, itens novos.
- Controle por toque ou gamepad.
- Mudar a área jogável (`ARENA_BOUNDS` 1600×1200 fica como está).

**Anti-objetivos** (o trabalho falha se acontecerem, mesmo "funcionando")
- Um efeito esconder ou atrasar a leitura de um telegraph, de um projétil ou da posição do jogador.
- Tempo de apresentação entrar no tempo da simulação (ver §4).
- Excesso de efeito. Kao (2020, N = 3018) mostra que juiciness "extrema" piora tempo de jogo, experiência e desempenho tanto quanto nenhuma; Juul e Begy (2016) viram desempenho pior na versão mais "juicy". O alvo é a faixa média/alta, com o efeito ligado ao acerto do jogador (Kao et al., CHI 2024).
- Ficar escuro ou sombrio. O épico aqui é luminoso.
- Qualquer um dos 2025 testes existentes precisar mudar por causa de regra de jogo.

## 3. Direção de arte

**Referência:** a grandeza de Elden Ring (escala, ruína antiga, luz dourada, faixas solenes de texto), sem a escuridão.

- **Paleta base:** pedra clara (calcário, mármore, arenito), dourado como cor de destaque e de luz, céu aberto de fim de tarde ao fundo. Fundo atual `#1a1a1a` deixa de existir.
- **Cores de função (não mudam de significado em nenhuma sala):** jogador bloqueando = azul (decisão do autor de 2026-11-11, mantida); telegraph de golpe = laranja, de slam = vermelho, de investida = ciano (cores atuais mantidas); dano no jogador = vermelho; cura = verde; dourado = recompensa, vitória e chefe.
- **Regra de não depender só de cor:** todo estado que hoje é só cor ganha também forma. Bloqueio: escudo/arma erguidos na animação e um arco de guarda no chão. Telegraphs: a forma do setor já existe; ganha contorno animado que fecha conforme o golpe se aproxima.
- **Tipografia:** uma fonte serifada de capitular para faixas e títulos (proposta: **Cinzel**, licença OFL, hospedada no próprio jogo) e uma sem serifa legível para números e HUD. *Escolha do construtor; baixar a fonte depende de autorização do autor. Sem ela, usa-se a pilha `Georgia, 'Times New Roman', serif`.*
- **Faixas de momento (estilo Elden Ring):** texto grande, espaçado, com uma linha horizontal de luz atrás, entra em fade e sai em fade. Textos: nome do chefe na entrada; `INIMIGO ABATIDO`; `CHEFE ABATIDO`; `VOCÊ MORREU`; `SALA n`.
- **Personagens:** continuam os modelos KayKit (CC0), estilo poligonal. Não se troca o estilo; ganha-se animação, arma visível e luz.

## 4. Restrições (valem para todas as etapas)

1. **Só a camada de apresentação muda.** Pode-se criar e editar em `src/scenes/`, `src/visual/`, um novo `src/audio/`, `public/assets/` e `tools/blender/`. Não se edita `src/combat/`, `src/boss/`, `src/enemy/`, `src/game/`, `src/ai/`, `src/opportunity/`, `src/predictor/`, `src/profile/`, `src/experiments/`. Exceção única: o campo novo de §9 em `src/telemetry/schema.ts`.
2. **A lógica decide, o visual obedece.** Toda animação e todo efeito leem o estado da simulação (estado do jogador e do inimigo, `TelegraphView`, eventos do barramento) e nunca o contrário. A camada visual não emite evento, não escreve em estado de jogo e não usa o PRNG da simulação.
3. **Animação sincronizada por progresso, não por fps.** O quadro mostrado de um ataque, telegraph, esquiva ou recuperação é função de `tempo decorrido / duração lógica` daquele estado. Assim a animação sempre cabe exatamente nas janelas da lógica (`ELITE_TELEGRAPH_MS`, `LUNGE.telegraphMs`, `SWING_MS`, `DODGE.durationMs` etc.), e o hitstop congela a animação junto, sem código extra.
4. **Pausas de apresentação não consomem simulação.** Entrada do chefe, entrada de sala, morte e vitória são "retenções": a cena deixa de chamar `stack.step` e ignora entrada de jogo enquanto a sequência toca. O tempo de simulação (`t_ms`) não avança, então nenhuma medida de tempo muda. Limites: entrada de encontro comum até 600 ms; entrada de sala até 1200 ms; entrada do chefe até 3000 ms, pulável com qualquer tecla de ação; morte e vitória ficam até o jogador confirmar.
5. **Determinismo visual separado.** A variação da arena usa a semente de piso que já existe (`floorSeed`), com gerador próprio. Mesma semente, mesma arena.
6. **Legibilidade primeiro.** Ordem de profundidade fixa: piso, decoração de chão, telegraphs, sombras, personagens e projéteis, partículas de impacto, HUD. Partículas nunca cobrem um telegraph ativo com alfa acima de 0,5.
7. **Desempenho:** 60 fps em 1280×720 num notebook comum. Partículas em pool; `postFX` só em WebGL, com queda silenciosa para nada em Canvas.
8. **Agentes sintéticos e testes não veem nada disto.** `npm test` e `npm run preditor` não podem depender de Phaser, áudio ou assets novos.
9. **Phaser 3.90** (instalado). Sem dependência nova de runtime, salvo decisão explícita do autor.
10. **Convenções do repositório:** código e comentários em inglês; textos de interface em português; commits sem coautoria e com mensagem aprovada pelo autor; nada de push ou merge sem ordem.

## 5. O que se constrói

### 5.1 Feedback de combate e efeitos

Parte do que existe em `feedbackView.ts` e `feedbackDefs.ts` (tremor 4/9 px, flash 100 ms, números de dano, arcos, anéis) e completa:

| Evento da lógica | Resposta visual | Resposta sonora |
|---|---|---|
| `player.action` leve / pesado / carregado | rastro de arco na direção do golpe, mais largo e dourado conforme o peso; carga do pesado com brilho crescente | silvo curto / silvo grave / carga + estouro |
| `enemy.hurt` | flash branco, faíscas no ponto de contato, número de dano, tremor proporcional (já existe) | impacto seco, mais grave no pesado |
| `enemy.death` | o corpo cai (animação), dissolve em partículas de luz dourada, faixa `INIMIGO ABATIDO` curta | acorde curto de resolução |
| `player.hurt` / `player.hit_unmitigated` | flash vermelho no jogador, vinheta vermelha rápida na borda da tela, tremor | impacto abafado |
| `player.defense` bloqueio | faíscas azuis no escudo/arma, recuo curto da pose | metal contra metal |
| `player.defense` aparo | clarão azul-branco, anel que se expande, pequeno zoom-punch da câmera | sino metálico agudo, o som mais distinto do jogo |
| `player.dodge` | 3 a 4 pós-imagens do sprite que somem em 200 ms; poeira no ponto de partida | sopro |
| esquiva perfeita (`player.defense` com `perfect`) | pós-imagens douradas e um brilho curto | sopro + tom agudo |
| `player.stamina_denied` | barra de estamina treme e pisca (já pisca), ícone de estamina vazio sobre o jogador por 300 ms | "clique" seco de negação |
| `player.guard_break` | estilhaço azul, jogador desequilibra | vidro/metal quebrando |
| `enemy.attack_start` | telegraph atual + contorno que fecha; brilho na arma do inimigo | aviso curto, um por tipo de golpe |
| flecha e projétil | sprite de flecha orientado, com rastro fino, no lugar do círculo | corda / assobio |
| `item.spawn` / `item.pickup` / `item.use` | item com brilho pulsante e feixe de luz; coleta com partículas subindo; uso com o anel atual | brilho / coleta / uso por tipo |
| pouca vida (abaixo de 25%) | vinheta vermelha pulsando devagar | batimento grave discreto |

- **Hitstop:** já é da simulação (`HITSTOP_STEPS`). O visual só garante que nada se mexe durante ele, exceto o tremor e as faíscas do impacto, que continuam (é isso que dá peso).
- **Intensidade:** cada efeito tem um nível (0 a 3) num só arquivo de definições, para ajuste fino sem caçar números.

### 5.2 Som

- Um módulo `src/audio/` assina os eventos do barramento e toca. Nenhuma lógica sabe que o som existe.
- **Efeitos:** sintetizados em código com Web Audio (osciladores, ruído, envelopes), sem arquivos. *Escolha do construtor, para não adicionar dependência nem downloads.*
- **Música:** camada ambiente lenta na arena (drone + notas longas em modo maior/lídio, para soar "aberto" e não sombrio) e uma variação mais intensa na sala do chefe (percussão grave, ostinato). Transição por crossfade.
- **Risco assumido:** som sintetizado pode soar simples demais para "épico", principalmente a música. Se o resultado não convencer o autor na etapa 1, a alternativa é usar pacotes gravados CC0 (exige autorizar downloads). O módulo é desenhado para trocar a fonte do som sem mexer em quem o chama.
- O áudio só começa depois do primeiro gesto do usuário (regra dos navegadores).
- Lin et al. (2022) apontam hitstop, coerência do som e câmera como os três fatores de maior peso na sensação de impacto; o som é o único dos três que o jogo não tem hoje.

### 5.3 HUD do jogador

Substitui o texto de `gameplayHud.ts` no modo de jogo. O modo dev (painel `Tab`, hitboxes `F3`, atalhos `F2/F4/F6/F8/F9`) continua como está, atrás dos mesmos portões.

- **Vida:** barra desenhada no canto superior esquerdo, com moldura dourada fina. **Barra fantasma:** a vida cai na hora; uma faixa mais clara segura 400 ms e desce em tween.
- **Estamina:** barra abaixo da vida. Marcas fixas nos custos que importam (15 e 35, os custos de bloqueio). Treme e pisca quando uma ação é negada.
- **Arma e item:** ícones no canto inferior esquerdo; troca de arma com um giro curto; item com tecla indicada; "Poder" ativo com contorno pulsante.
- **Progresso:** `ENCONTRO a · INIMIGO b/n` vira marcadores discretos no topo (pontos preenchidos), com o texto pequeno.
- **Sabedoria do inimigo** ("Inimigo: degrau"): continua visível, como texto pequeno sob os marcadores.
- **Vida do inimigo comum:** barra pequena sobre a cabeça, visível só depois do primeiro golpe e por 3 s após o último.
- **Chefe:** barra larga embaixo, centralizada, com o nome em capitular acima e barra fantasma. A barra atual do topo (`BOSS_BAR_*`) sai.
- **Ajuda (`H`):** refeita no mesmo estilo, sem sobrepor a barra do chefe (pendência antiga).
- Iacovides et al. (2015) mostram que o efeito da HUD depende da experiência do jogador; por isso nada essencial é escondido, só reduzido.

**Escolhas do construtor (HUD):**

- **Nome do chefe:** "GUARDIÃO DA ARENA" (o jogo não tinha nome para o chefe).
- **Cores:** vida vermelha `0xd23b3b` com faixa fantasma clara; estamina âmbar `0xe8b04a` com marcas nos custos de bloqueio 15 e 35; chefe vermelho escuro `0xb3261e`.
- **Ícones de arma e item:** desenhados em código, sem arquivos de imagem.
- **Vida do inimigo comum:** barra de 48×5 px sobre a cabeça; aparece no primeiro golpe e some 3 s depois do último.
- **Flashes desligados:** nada pisca na HUD (o piscar do personagem ao ser atingido não segue esta opção); a negação usa só tremor ou contorno fixo.
- **Versão visual:** `v2-epico-e4-hud` (`VISUAL_VERSION` em `src/telemetry/schema.ts`).

### 5.4 Fluxo, carregamento e telas

- **Carregamento:** cena inicial com o título, uma barra dourada de progresso ligada ao `progress` do carregador e fade para o menu. Necessária porque as folhas de sprite novas pesam (§5.5). A mesma cortina (céu, auréola, espada e anéis de runas) cobre a ida do menu à arena, o carregamento da arena e a volta ao menu; esperas dentro do menu (conta, histórico, saída) mostram um pequeno anel de runas girando.
- **Menu:** mesmo conteúdo e mesmas opções; nova apresentação (fundo com a arena ao longe, título em capitular, itens com destaque dourado). Entra o item **Opções**.
- **Transições:** fade de câmera entre menu e arena; clarão dourado curto e faixa `SALA n` ao trocar de sala; entre encontros da mesma sala, o inimigo entra com uma animação de chegada curta (retenção de até 600 ms).
- *Feito (transições):* a animação de chegada cobre todo início de encontro e a faixa de sala toda entrada em sala, inclusive a do chefe, que mostra `SALA DO CHEFE` até a E5 trocá-la.
- **Morte:** hoje a lógica já começa a run seguinte no mesmo passo em que o jogador morre; a tela de morte é uma retenção (§4.4) entre as duas, e "jogar de novo" apenas solta a retenção. Câmera aproxima devagar, a tela dessatura, faixa `VOCÊ MORREU`, depois um resumo curto da run (encontros vencidos, sala alcançada, tempo) e duas ações: **jogar de novo** (uma tecla, imediato) e **menu**. O resumo só mostra o que o HUD já mostrava; nada do perfil.
- *Feito (morte):* a retenção da morte guarda o último quadro, porque a lógica já recomeçou a run no mesmo passo da morte; a sala da run seguinte só é aplicada quando o jogador confirma, com Enter ou o mouse. Os primeiros 0,9 s não aceitam nada.
- **Vitória:** ver §5.7.
- **Como jogar:** mesma informação, com os ícones e as cores da nova HUD.

### 5.5 Personagens e animações

Pipeline já existente: `tools/blender/render_character.py`, Blender 5.2 instalado, pacote **KayKit Character Animations 1.1** já baixado (161 clipes no `Rig_Medium`, mais `Rig_Large`), adereços de arma já baixados (`sword_1handed`, `shield_*`, `bow_withString`, `axe_2handed`, `arrow_bow` etc.).

- **Jogador (Knight):** três conjuntos, um por arma, com a arma presa à mão: espada e escudo; arco; arma pesada (`axe_2handed` ou `sword_2handed`, *escolha do construtor*).
- **Assaltante (Barbarian):** com `axe_1handed` e `shield_round_barbarian`.
- **Arqueiro:** passa a usar o modelo **Ranger** com arco, em vez do Barbarian tingido. *Escolha do construtor; só aparência.*
- **Chefe:** ver §5.7.
- **Ações por personagem:**

| Personagem | Ações |
|---|---|
| Jogador (×3 armas) | parado (respiração), andar, golpe leve, golpe pesado/carregado (com pose de carga), arremesso/tiro quando a arma tem, guarda, esquiva, dano, morte |
| Assaltante | parado, andar, antecipação + golpe (swing), segundo golpe do combo, antecipação + slam, antecipação + investida, recuperação, dano, morte, chegada |
| Arqueiro | parado, andar, mirar (telegraph) + soltar, passo lateral, dano, morte, chegada |

- **Clipes:** os nomes exatos saem de `tools/blender/inspect_fbx.py` sobre `Rig_Medium_CombatMelee.fbx`, `_CombatRanged.fbx`, `_General.fbx` e `_MovementAdvanced.fbx`. *A escolha do clipe para cada ação é do construtor*, com um critério: a pose de antecipação tem de ser distinguível pela silhueta em 128 px.
- **Formato:** igual ao atual (8 direções, uma folha por par personagem/ação, grade uniforme). Células de 128 px; chefe em célula maior (§5.7). Quadros por ação: o mínimo que leia bem (referência: parado 4, andar 6, golpe 6, pesado 8, guarda 2, esquiva 4, dano 2, morte 6).
- **Mapa estado → ação:** módulo puro e testado em `src/visual/`, que recebe o estado lógico e devolve ação e progresso. Estado sem animação própria cai em "parado". É o único lugar que conhece os nomes dos estados.
- **Tints:** os tints atuais (`playerTint`, `enemyTint`) continuam por cima da animação. O azul do bloqueio e o brilho de invulnerabilidade ficam.
- **Sombra:** elipse suave sob cada personagem, que ancora o sprite no chão.
- **Orçamento:** todas as folhas juntas até cerca de 12 MB. Se passar, reduz-se quadros antes de reduzir direções.

### 5.6 Arena

- **Temas por sala:** quatro temas de pedra, sorteados pela semente da sala: calcário dourado, mármore claro, arenito quente, pedra com musgo. Cada tema define tint base, cor do rejunte, cor da saia e cor de luz.
- **Tijolos:** além dos cinco tiles atuais, novos tiles renderizados por `render_floor_tiles.py`: rachado, lajota grande, ladrilho com entalhe/ornamento, musgo, e um **medalhão central** (figura circular no meio da arena, diferente por tema). O compositor (`composeFloor`) ganha esses tiles e regras de distribuição (manchas de desgaste, faixas, anel ornamental), sempre determinístico.
- **Silhueta:** a área jogável não muda. Fora dela, o piso se estende de forma irregular (a "saia" que já existe ganha contorno recortado), com cantos quebrados, degraus e trechos caídos. Em volta: pilares inteiros e quebrados, arcos, muros baixos, braseiros acesos, estandartes. Três a quatro "plantas" de silhueta (circular, octogonal, pátio com colunata, ponte larga), sorteadas pela semente.
- **Regra de oclusão:** nenhum adereço fica dentro de `ARENA_BOUNDS`. No lado de baixo da tela (o que fica "na frente" dos personagens) só entram adereços baixos, para não cobrir quem está na borda.
- **Fundo:** céu em degradê de fim de tarde, nuvens lentas, e ao longe uma grande forma luminosa dourada como marco do mundo (referência à Térvore, sem copiá-la). Abaixo da arena, névoa clara em vez de vazio preto.
- **Luz e ar:** partículas de poeira dourada flutuando devagar, feixes de luz diagonais muito sutis, vinheta leve. A sala do chefe tem luz mais quente e mais contraste.
- **Limite da área jogável:** uma linha de borda discreta no chão marca até onde se anda, para a silhueta nova não enganar o jogador.

**Escolhas do construtor (etapa 4):**

- **Adereços desenhados em código** (`arenaPropsView.ts`), sem arte renderizada: um `Graphics` por adereço, para ordenar com os personagens por x + y (um `Graphics` único não ordena). O braseiro tem dois: o suporte estático e um `Graphics` aditivo separado para a chama; o estandarte é um adereço próprio na célula do seu pilar, com o seu `Graphics`. Só a chama e o pano do estandarte são redesenhados a cada quadro; o resto, uma vez por sala. Custo: algumas dezenas de objetos de exibição a mais por sala (12 ms de quadro em média na medição). A posição segue regras determinísticas (`arenaProps.ts`): nenhum adereço a menos de 2 células (Chebyshev) da área jogável; um braseiro na célula ladrilhada (a 2 células ou mais) mais próxima de cada canto da área jogável, e na planta ponte mais dois braseiros nas pontas da passarela (esquerda e direita da linha do meio); adereços no centro da célula. A "tolerância de 4 células na ponte, 3 nas demais" é só o limite que o teste aceita entre o canto e o braseiro, não uma regra de posição.
- **Medalhão como uma única imagem** de 640×320 (5×5 células, mesma câmera dos tiles com escala ×5), posta no centro de um bloco 5×5 de `floor_slab` e tingida com o `floorTint` do tema.
- **Tiles em pedra clara e neutra**, para o tint multiplicativo do tema (que só escurece) funcionar; quatro tiles novos (`floor_cracked`, `floor_slab`, `floor_carved`, `floor_moss`) além do medalhão. Musgo e entalhe ficam fora do `ARENA_TILESET` base (lista `ARENA_EXTRA_TILE_IDS`): o entalhe é posto só pelo compositor (o anel ornamental); o musgo entra por peso, num tileset derivado com o `mossWeight` do tema (0 = nenhum; só o tema com musgo tem peso). Limiar de emenda entre tiles 25 → 40 e faixa de brilho recalibrada para a paleta clara.
- **As quatro plantas** (`arenaPlan.ts`) anulam células da saia, sem nunca tocar a área jogável nem o anel de 1 célula ao redor dela: círculo (elipse em volta do retângulo), octógono (cantos cortados em diagonal), pátio (só até uma curta distância, com a borda externa em dentes de 4 de cada 6 células) e ponte (faixas largas ao longo dos lados da área jogável e uma passarela curta de cada lado).
- **Céu** (`arenaSkyScene.ts`): degradê de fim de tarde, nuvens, marco dourado ao longe e névoa clara abaixo da arena.
- **Luz e ar** implementada como descrita acima, numa camada de tela (`arenaAirView.ts`, câmera da interface, abaixo da HUD e dos efeitos de tela; parte pura em `arenaAir.ts`): poeira dourada flutuando devagar com leve paralaxe, três feixes diagonais muito sutis (aditivos, alfa até 0,08) e vinheta leve (até 0,3 nas bordas). A cor da luz vem do tema; na sala do chefe a luz esquenta e a vinheta fica mais forte e mais quente (mais contraste) em transição suave, sem tingir o centro da luta. Partículas nunca passam de alfa 0,32 (§4.6). Com flashes desligados a luz não pulsa. Anima também na pausa e atrás da cortina, sem tocar a simulação.
- **Legibilidade dos telegraphs nos temas claros:** todo contorno de telegraph (e a linha de mira do Arqueiro) ganha por baixo um traço escuro azul-violeta (0x1b1d3a, alfa 0,55, 2 px mais largo); cores, formas e tempos não mudam. Os temas quentes foram clareados (calcário 0xfff5c8, arenito 0xffeed0, bordas 0xdccfae e 0xdcc8b0; musgo 0xdde0d0) para que o preenchimento laranja, vermelho e ciano (alfa 0,35) se destaque do piso: `arenaTheme.test.ts` exige distância RGB de pelo menos 60 sobre o piso (o vermelho do piso escuro antigo media 57) e 50 sobre a borda; o laranja do piso escuro (71) não é alcançável em piso claro com alfa 0,35, e o traço escuro devolve essa borda de luminância.

### 5.7 Chefe

O chefe hoje é o sprite do assaltante escalado 1,7× com tint vermelho-escuro e uma elipse pulsante. Passa a ter identidade própria, só na aparência.

- **Aparência:** modelo Barbarian renderizado em célula maior (para não borrar no 1,7×), com `axe_2handed`, `shield_spikes` e detalhes dourados; usa os clipes do `Rig_Medium` (ou `Rig_Large` se o resultado ficar melhor, *escolha do construtor*). A hitbox, o alcance e a escala lógica não mudam.
- **Nome:** o chefe ganha um nome para a faixa e a barra. *Decidido pelo autor (2026-11-13): "Guardião da Arena".*
- **Entrada (retenção de até 3 s, pulável):** a música da arena some; a câmera se afasta do jogador e vai até o chefe; ele faz uma pose de desafio; a faixa com o nome entra; a barra de vida se preenche da esquerda para a direita; a música do chefe começa; a câmera volta.
- **Presença na luta:** aura dourado-avermelhada no chão (substitui a elipse), brilho na arma durante os telegraphs, rastro de golpe maior, tremor mais forte nos golpes dele, poeira no slam, e a barragem com um efeito próprio por golpe.
- **Adaptação visível:** quando o chefe adapta (`boss.adapt`) ou aplica um contragolpe (`boss.counter`), um pulso curto na aura. Não diz o quê, só que ele "leu" o jogador, coerente com o texto do "Como jogar".
- **Fases de vida:** aos 50% e aos 25% a aura intensifica e a música ganha uma camada. Só aparência: o comportamento continua sendo o que a lógica já decide.
- **Morte:** no golpe final, o hitstop da lógica acontece como hoje; depois que `run.end` chega, entra a retenção: câmera lenta do chefe caindo, explosão de luz dourada, silêncio de meio segundo, faixa `CHEFE ABATIDO`, e então o resumo de vitória.
- *Feito (morte):* a retenção da morte guarda o último quadro, porque a lógica já recomeçou a run no mesmo passo da morte; a sala da run seguinte só é aplicada quando o jogador confirma, com Enter ou o mouse. Os primeiros 0,9 s não aceitam nada.

### 5.8 Opções e conforto

Tela **Opções** no menu, guardadas em `localStorage`, por navegador. Pausa no Esc (decisão do autor, 2026-11-12): congela a simulação, abaixa a música e oferece Continuar ou Voltar ao menu; a run interrompida não é descartada nem esperada para envio.

- Tremor de tela: desligado / reduzido / completo.
- Flashes de tela cheia: ligado / desligado (desligado troca flash por uma marca na borda da HUD, para não perder a informação).
- Volume: geral, efeitos, música.
- Padrão inicial: se o navegador pede `prefers-reduced-motion`, tremor começa em "reduzido" e flashes desligados.
- Base: diretriz 117 de acessibilidade do Xbox e Game Accessibility Guidelines.

## 6. Etapas

Cada etapa termina jogável, com os testes verdes, e pode ser avaliada pelo autor no navegador antes da seguinte. Cada uma tem o seu próprio plano de implementação.

1. **Efeitos e som** (§5.1, §5.2, §5.8, §9): maior ganho de sensação com o menor risco; não depende de arte nova.
2. **HUD e fluxo** (§5.3, §5.4).
3. **Personagens e animações** (§5.5): a etapa mais longa, por causa do Blender.
4. **Arena** (§5.6).
5. **Chefe** (§5.7): por último, porque usa tudo o que veio antes.

A ordem foi aprovada pelo autor em 2026-11-11. Na prática a arena veio antes do fluxo.

**Status em 2026-11-13** (tudo em `master`, publicado na Vercel; planos em `docs/superpowers/plans/`):

- **Feito:** efeitos e som (E1; o autor aprovou o som); pausa com Esc, cortina de carregamento e menu épico (partes de §5.4); arena (E4); HUD do jogador (§5.3, aprovada pelo autor); transições do fluxo (§5.4: tela de morte, faixa `SALA n` com clarão dourado, chegada do inimigo entre encontros), em retenções de apresentação; o fade entre menu e arena é a própria cortina de carregamento.
- **Falta:** vitória e entrada do chefe (§5.7, E5), personagens e animações (E3).
- **Pendências menores da HUD, aceitas pelo autor:** barra do inimigo pequena na tela; painel de ajuda que pode cobrir o aviso; temporizadores da HUD seguem o relógio real durante a pausa; sem teste unitário para a conta dos flashes desligados.

## 7. Testes e verificação

- Os testes continuam verdes (2233 em 2026-11-13; eram 2025 no início) e sem alteração de expectativa de regra de jogo.
- Módulos puros novos têm teste: mapa estado → ação e progresso → quadro; escolha de tema e de planta por semente (determinismo, e nenhum adereço dentro de `ARENA_BOUNDS`); modelo da HUD (barra fantasma, marcadores); tabela evento → som/efeito (todo evento da tabela de §5.1 tem entrada); opções (padrões, `prefers-reduced-motion`, persistência).
- Um teste de guarda: um log gerado com a mesma semente antes e depois do rework é idêntico, exceto pelo campo de §9. Isso prova que a apresentação não vazou para a simulação. *Situação:* só o payload do `session.start` tem teste de guarda. A garantia sobre o resto vem de nenhum arquivo de simulação (`combat`, `boss`, `enemy`, `game`, `ai`, `opportunity`, `predictor`, `profile`, `experiments`, `cloud`, `core`) ter mudado desde o início do rework (conferido com `git diff`, 2026-11-13).
- O que só se vê no navegador (aparência, som, fluidez) é verificado jogando, com capturas de tela registradas no plano de cada etapa. Quem aprova a aparência é o autor.

## 8. Fora de escopo que fica anotado

- Dificuldade inicial alta (14 de 18 morrem na run 1 com no máximo um encontro vencido): é balanceamento. O rework pode ajudar pela legibilidade, mas não muda nenhum número.
- Hábito candidato "esgota a estamina atacando": é do perfil, não daqui.
- Limpeza do MCP do Supabase e tela de análise: próximos itens do roteiro.

## 9. Dados de pesquisa

Feedback muda comportamento (Kao 2020; Juul e Begy 2016), então sessões de antes e de depois do rework não são diretamente comparáveis.

- `session.start` ganha o campo `visual_version` (texto). Valor inicial `'v2-epico-e1'`; o sufixo sobe a cada etapa entregue. *Feito:* hoje é `'v2-epico-e4-hud-fluxo'` (`VISUAL_VERSION` em `src/telemetry/schema.ts`, com a história de cada valor). Sessões antigas não têm o campo; a análise as lê como "v1".
- *Feito:* é um campo a mais, sem mudar `SCHEMA_VERSION`, `GAME_VERSION` (0.0.11) nem `CONFIG_VERSION`: as regras do jogo são as mesmas, e os dados continuam alimentando perfil, hábitos e preditor pelo conjunto de versões aceitas.
- *Feito:* as opções de conforto em uso (tremor, flashes, som ligado ou não) entram no mesmo evento, como `visual_options`, porque também são condição de exibição.
- *Decisão a confirmar pelo autor, ainda aberta:* se, na análise futura, os dados de "v1" e "v2" serão tratados juntos ou separados. Este design só garante que dá para separar; nada na análise lê o campo ainda.

## 10. Decisões do autor registradas (2026-11-11)

- Só visual; nenhuma mecânica muda, nem o formato da área jogável.
- Norte estético: épico, "como Elden Ring, mas sem a pegada dark"; o resto fica a critério do construtor.
- O chefe deve ser o mais impactante.
- A arena varia a estética dos tijolos e a silhueta de forma procedural.
- Direção, conteúdo e ordem das etapas aprovados em conversa.

## 11. Escolhas do construtor (o autor pode trocar qualquer uma)

- Som sintetizado em código, sem arquivos e sem dependência (§5.2).
- Fonte Cinzel, se o download for autorizado (§3).
- Arqueiro com o modelo Ranger (§5.5).
- Arma pesada do jogador e arma do chefe entre os adereços KayKit disponíveis (§5.5, §5.7).
- Nome do chefe: "Guardião da Arena", confirmado pelo autor em 2026-11-13 (§5.7).
- Quatro temas de pedra e três a quatro plantas de silhueta (§5.6).
- Durações máximas das retenções (§4.4).
- Campo `visual_version` e `visual_options` no `session.start` (§9).

## 12. Referências

- Swink, S. *Game Feel*. CRC Press, 2009.
- Sweetser, P.; Wyeth, P. GameFlow. *Computers in Entertainment*, 2005.
- Kao, D. The effects of juiciness in an action RPG. *Entertainment Computing* 34, 2020.
- Kao, D. et al. How does juicy game feedback motivate? CHI 2024.
- Juul, J.; Begy, J. Good feedback for bad players? 2016 (pôster; ler o original antes de citar).
- Hicks, K. et al. Good Game Feel: an empirically grounded framework for juicy design. DiGRA 2018.
- Lin, Z. et al. What features influence impact feel? IEEE GEM 2022.
- Iacovides, I. et al. Removing the HUD. CHI PLAY 2015.
- Nacke, L.; Grimshaw, M.; Lindley, C. More than a feeling. *Interacting with Computers* 22, 2010.
- Vanden Abeele, V. et al. Player Experience Inventory. *IJHCS* 135, 2020.
- Xbox Accessibility Guideline 117; Game Accessibility Guidelines.
