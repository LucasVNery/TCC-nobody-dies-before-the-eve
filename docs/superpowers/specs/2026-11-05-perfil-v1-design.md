# Perfil v1: fechar o sistema de perfil e análise como funcional (validação por simulação) — design

Data: 2026-11-05. Proposta para revisão do autor (nada implementado). Por delegação do autor ("tome a decisão para
concluir como funcional; pode usar dados simulados"), as escolhas abaixo são **do construtor** e estão marcadas
"decisão minha". Substitui, como próximo passo, o preditor 5b: ele só começa depois que este fechamento passar.

## 1. Intenção

O foco da tese é o **sistema de perfil e a análise do perfil** (D-0). O instrumento já existe (seis dimensões, oportunidades,
reconstrução, painel de análise) e a V0.1 (seed 20261105, 7 agentes × 60 runs) mostrou, **só com agentes sintéticos**:

- discriminação de estilos: H1, H1u, H2, H2u, H3, H7–H11 confirmadas; H4 refutada; H5, H6 indefinidas;
- estabilidade: ICC(1,1) de 0,56 a 0,96 nas seis dimensões, todas acima do critério 0,50 (limite superior).

Falta o que a própria V0.1 deixou escrito em `experiments/v0/results/2026-11-01/LEITURA.md` como **proposta, não decisão**:
o perfil ao vivo ainda entrega só um número por dimensão, não distingue "indefinido por falta de dado" de "indefinido
porque o comportamento não existe", não aplica a regra de 8 ações, e a validação cobre pares de estilos, não a pergunta
central: **dado o perfil, dá para saber que estilo é, quão cedo, e as dimensões medem coisas diferentes?**

"Concluído como funcional" aqui significa: o perfil tem uma **leitura completa e honesta** (valor, confiança, exposição,
motivo da indefinição) e passa por critérios **pré-registrados** de recuperação de estilo, independência, convergência e
robustez, em simulação. Não significa validade em humanos; isso continua pendente e declarado.

## 2. Objetivos

1. **Leitura do perfil (`ProfileReading`)**: por dimensão e relógio, `{ domain, confidence, exposure, status }` com
   `status ∈ defined | insufficient | absent` (insuficiente: poucos dados; ausente: comportamento com dados suficientes
   mas sem variedade, por exemplo uma arma só). O painel de análise e o chefe passam a ler daqui (o chefe só ganha o
   motivo da indefinição; nenhuma resposta dele muda).
2. **Regra de evidência mínima ao vivo** nas dimensões de entropia (1, 2, 4): abaixo de 8 ações efetivas o domínio é
   `null` com status `insufficient`, igual à análise offline.
3. **Canal de exposição**: a leitura expõe o volume de janelas válidas (já existe como `sampleSize`) ao lado da taxa, como
   a V0.1 mostrou necessário (H4: taxa e volume invertem a ordem entre bloqueador e evasivo).
4. **V0.2 (validação por simulação, pré-registrada)** com as hipóteses da seção 5, agentes e parâmetros da V0.1
   **congelados**, sementes novas.
5. **Relatório e texto**: o que foi mostrado, o que não, e a redação das limitações para a tese.

## 3. Não objetivos

- Preditor sequencial (5b), mudanças no chefe, dimensão 7, novos agentes ou novas mecânicas.
- Alterar a V0/V0.1 (pré-registros, código de execução, resultados arquivados): imutáveis.
- Validação com humanos (fica explicitamente como etapa futura).
- Mudar balanceamento do jogo.

## 4. Decisões (decisão minha, revisáveis)

| # | Decisão | Motivo | Custo se errada |
|---|---|---|---|
| D1 | Evidência mínima ao vivo = 8 ações **efetivas** (contagem decaída do relógio traço), não eventos brutos | O acumulador só guarda contagens decaídas; a regra offline usa brutos. A diferença é medida na V0.2 (hipótese V8) | Domínio indefinido um pouco antes ou depois do offline; coberto pelo teste de equivalência |
| D2 | `absent` = dados suficientes (≥ 8 efetivas) e um único rótulo usado; `insufficient` = menos de 8 | Separa os dois significados de `null` que a V0.1 catalogou | Rótulos mudam, números não |
| D3 | `GAME_VERSION` sobe para `0.0.8` quando o domínio ao vivo mudar | O replay filtra sessões por `game_version`; o domínio das dims 1, 2 e 4 muda para amostras pequenas | Mais um corte de versão nos dados (só o autor jogou até agora) |
| D4 | Validação por simulação com sementes novas (calibração/estimativa: 11; execução oficial: 20261110), 7 agentes × 60 runs, 10 runs por sessão, teto 600 s como na V0.1 | Mesma escala da V0.1, sementes diferentes | Se a semente colidir com algo, troca-se antes da execução |
| D5 | A execução oficial roda **uma vez**, depois de os critérios estarem commitados e de o autor aprovar este design; aprovar este design autoriza essa execução | Mantém o rito da V0 (pré-registro, revisão, uma execução) | Nenhum: se falhar, o resultado é resultado |

## 5. Hipóteses e critérios (pré-registro proposto; limiares são minha escolha)

Unidade de análise: o vetor de leituras `domain` das seis dimensões por **run** (e por sessão de 10 runs onde indicado),
só valores definidos; indefinidos entram como categoria própria (status), nunca como 0.

| Id | Pergunta | Procedimento | Critério para "confirmada" |
|---|---|---|---|
| V1 | O estilo é recuperável a partir do perfil? | Classificador de centróide mais próximo sobre o vetor (domínio + status) por **sessão**, treinado nas sessões de metade das runs e testado na outra metade (divisão por semente de embaralhamento fixa); 7 classes | Acurácia macro ≥ 0,70 (acaso = 0,14); matriz de confusão reportada; estilos confundidos entre si são listados, não escondidos |
| V2 | O status (`absent`/`insufficient`) carrega informação de estilo? | Repete V1 sem o status (só domínio) | Diferença de acurácia reportada com IC bootstrap; critério: status não piora (IC inclui ≥ 0) |
| V3 | As dimensões medem coisas diferentes? | Correlação de Spearman entre pares de dimensões nos valores por run (definidos em ambas) | Nenhum par com \|ρ\| ≥ 0,85; pares ≥ 0,60 listados como redundância parcial |
| V4 | Com quantas runs o perfil se estabiliza? | Por agente, perfil acumulado run a run; run de convergência = primeira run a partir da qual o domínio fica a ≤ 0,10 do valor final por 5 runs seguidas **e** a confiança ≥ 0,60 | Mediana ≤ 20 runs nas dimensões que ficam definidas; dimensões que nunca convergem são listadas |
| V5 | O estilo é recuperável cedo? | V1 usando só as primeiras 1, 3, 5 e 10 runs de cada sessão | Curva de acurácia × runs reportada; critério: acurácia com 10 runs ≥ 0,60 |
| V6 | Robustez a ruído? | V1 com o humanizador em 2× (atraso de reação, lapsos e ruído de mira) para todos os estilos | Queda de acurácia ≤ 0,15 em relação a V1 |
| V7 | Taxa e exposição separam o que a taxa sozinha confunde? (reformulação da H4) | Bloqueador vs evasivo em `punish`: delta de Cliff da exposição (janelas válidas por run) e da taxa | Exposição: delta ≥ 0,33 com IC acima de 0 (a V0.1 já viu +0,85 em dados crus; aqui é a leitura oficial) |
| V9 | **Condição do autor (2026-11-05):** a análise distingue paciente, bloqueador e evasivo? | Classificação **par a par** entre os três estilos, com o vetor completo do perfil (seis dimensões + status), mesmo procedimento de V1 | Acurácia ≥ 0,80 em **cada** um dos três pares. Se algum par falhar, o resultado é reportado com o mecanismo e **o fechamento não é declarado**: a próxima versão do perfil precisa de um atributo que separe o par (nova pré-registração), em vez de afrouxar o critério |
| V8 | A regra ao vivo se comporta como a offline? | Para dims 1, 2, 4: fração das leituras em que ao vivo e offline concordam em definido/indefinido | Concordância ≥ 0,90 |

Sem correção para comparações múltiplas (exploratório, como a V0; com Bonferroni o alfa seria 0,05/9). Hipótese refutada ou
indefinida é resultado e entra no relatório com o mecanismo, como na `LEITURA.md`.

## 6. Entregas e ordem

1. **Código do perfil** (TDD): `ProfileReading` e a regra de evidência mínima ao vivo; painel de análise e chefe leem da
   leitura sem mudar comportamento (testes de regressão); `GAME_VERSION` 0.0.8; teste de equivalência
   reconstrução-contra-vivo mantido.
2. **Código da V0.2** em `src/experiments/v02/` (puro, sem relógio nem arquivos) e `tools/run-v02.ts` (CLI), reusando agentes,
   humanizador e pipeline da V0.1 sem editá-los. Fumaça com semente 4242.
3. **Pré-registro**: as hipóteses da seção 5 e os parâmetros congelados num arquivo `experiments/v0/v02-preregistro.md`,
   commitado **antes** da execução oficial.
4. **Execução oficial** (uma vez, semente 20261110) e relatório em `experiments/v0/results/<data>/`.
5. **Leitura dos resultados** (estilo `LEITURA.md`, pós-hoc marcado) e texto de limitações para a tese.

## 7. Restrições

- Mesmas da branch de trabalho do autor: commits só com mensagem aprovada e sem trailer; nada de push/merge sem ordem;
  V0/V0.1 intactos; sementes 20261019 e 20261105 nunca em testes (testes usam 4242); sem credenciais no repositório.
- Trabalho em branch própria a partir da `master` (`perfil-v1`), separada da `supabase`.
- A execução oficial só depois do pré-registro commitado.

## 8. Fica para o construtor

Formato exato de `ProfileReading` e como o painel o exibe (sem mudança visual além do motivo da indefinição), como obter a
contagem efetiva por dimensão sem quebrar a reconstrução, e a estrutura dos arquivos de saída da V0.2 (mesmo padrão da V0).

## 9. Limites declarados desde já

- Agentes sintéticos de política estacionária, sem aprendizado nem fadiga; validade discriminante entre agentes não é validade
  em humanos.
- O classificador de V1 é deliberadamente simples: mede se a informação está no perfil, não busca o melhor classificador.
- Paciente, bloqueador e evasivo são parecidos na paciência (dimensão 6), mas a V0.1 já os separa em outras dimensões
  (distância: evasivo 0,08 contra 0,65 e 0,82; repertório defensivo: 0,80 contra 0,55 e 0,50). A **condição do autor** é que
  a análise os distinga (V9, por par, com o vetor completo). A V9 é o critério mais exigente; falhar nela impede declarar o
  fechamento, e o relatório mostra a confusão em vez de esconder.
- A dimensão 7 segue fora.
