# Inimigos com sabedoria e inimigo à distância — design

Data: 2026-11-08. Autor: Lucas (decisões); texto e escolhas marcadas "(minha escolha)": Claude. Estado: rascunho para revisão do autor; nada implementado.

## 1. Intenção

Hoje o único inimigo comum (o Assaltante) tem IA fixa e o chefe só adapta depois de o jogador já tê-lo enfrentado e de ter 3 runs de hábito. O autor quer que **o sistema use os dados do perfil desde a primeira run**, mesmo que sejam poucos e levem a decisões falhas, e que isso fique **legível para o jogador** como um nível de inteligência do inimigo (gamificação). Também quer inimigos comuns um pouco mais punitivos, sobretudo contra quem faz *kiting*, e um **inimigo à distância**.

Por que importa para a tese: o perfil é o produto e o chefe/inimigos o validam. Um inimigo que age já com o dado fraco e melhora conforme o dado amadurece mostra o valor da **confiança** do perfil de forma observável.

## 2. Objetivos

1. **Régua de sabedoria** `W ∈ [0, 1]` derivada do perfil, com degraus nomeados (Incompetente … Sábio), válida para inimigos comuns e, depois, para o chefe. Sem trabalho extra do jogador: é uma leitura do que o sistema já coleta.
2. **Curva de inteligência dos inimigos comuns**: parâmetros do Assaltante variam continuamente com `W`, sendo o comportamento atual (0.0.7) o piso e cerca de **20% mais punitivo** o teto.
3. **Pressão contra kiting**: inimigo que cola mais e ataca mais quando o jogador mantém distância.
4. **Inimigo à distância** (Arqueiro, nome provisório), com ataque esquivável que abre janela de esquiva como os demais.
5. Tudo usável **desde a run 1**, com a confiança baixa visível na tela de análise ("dado insuficiente") e o nível de sabedoria visível.

## 3. Não objetivos e anti-objetivos

- Não muda o chefe neste sub-projeto (o chefe passa a consumir `W` em sub-projeto seguinte: remove o portão `facedBoss` e a entrada de 3 runs).
- Sem escolha de alvo por déficit, sem preditor (5b), sem tela de perfil para o jogador, sem validação com humanos.
- Sem arte final: o Arqueiro usa o personagem existente com tom/escala distintos ou primitivas.
- **Anti-objetivo:** o inimigo nunca pode parecer injusto. Todo ataque mantém telegrafia; nenhum dano inevitável; Sábio continua vencível.

## 4. Régua de sabedoria

- **Cálculo (minha escolha):** `W` = média, sobre as 6 habilidades do perfil, da `confidence` (relógio de traço) com a camada de leitura da Task 1 do Perfil v1: habilidade `insufficient` conta 0; `absent` e `defined` contam sua confiança. Calculada **no início de cada encontro** a partir do perfil vivo e congelada durante o encontro (reprodutibilidade).
- **Degraus (minha escolha, ajustáveis em config):**

| Degrau | Faixa de `W` |
| --- | --- |
| Incompetente | < 0,15 |
| Desatento | 0,15 – 0,35 |
| Espertinho | 0,35 – 0,55 |
| Astuto | 0,55 – 0,75 |
| Sábio | ≥ 0,75 |

- Os parâmetros dos inimigos usam `W` contínuo; o degrau é só o rótulo.
- **Visível:** linha de texto simples na HUD ("Inimigo: Espertinho") e na tela de análise junto de `W`. Polimento visual fica para o redesenho da HUD.
- **Logado:** evento no início do encontro com `W`, degrau e `enemy_type` (nome definido na implementação).

## 5. Curva de inteligência do Assaltante

O piso (`W` = 0) é o comportamento da versão 0.0.7. Cada efeito interpola até o teto em `W` = 1:

| Efeito | Teto (minha escolha, valores iniciais) | Teto rígido |
| --- | --- | --- |
| Pausa entre padrões (`patternPauseMs` 700) | ≈ 480 ms | nunca abaixo de 400 ms |
| Velocidade de perseguição (`ASSALTANTE_CHASE_SPEED` 150) | × 1,10 | × 1,25 contando o anti-kiting |
| Peso de `lunge`/`long lunge` quando o jogador mantém distância | até ×1,6 | recarga do lunge ≥ 3 s |
| Telegrafia | inalterada | nunca encurtar a telegrafia |

- **Critério de aceitação do "20%":** com os agentes sintéticos (semente 4242), o número de ataques iniciados por minuto de combate em `W` = 1 fica **entre +15% e +25%** do valor em `W` = 0, e o dano recebido pelo estilo de maior sobrevivência não passa de +30%. Os números iniciais acima são o ponto de partida; o plano ajusta até o critério.
- **Anti-kiting em luta:** um detector local (distância acima do alcance por T segundos, com decaimento) gera um nível de *kiting* `k ∈ [0, 1]` dentro do encontro; os efeitos de perseguição e de `lunge` crescem com `W × k`. Assim funciona na run 1 mesmo sem histórico, e o dado do perfil (`distance`) só dá o prior.
- Em `W` baixo o inimigo é o atual: sem decisões "erradas" extras nos comuns (minha escolha; o "decidir errado" do status Incompetente fica para o chefe).

## 6. Arqueiro (inimigo à distância)

Valores iniciais (minha escolha), a calibrar:

- Vida ≈ 80 (Assaltante 160); mantém distância preferida de 220–320 px, com deslocamento lateral lento; **recua** se o jogador chega a menos de 100 px.
- Ataque `shot`: telegrafia 600 ms (linha de mira visível), projétil em linha reta a ≈ 300 px/s (mais lento que o do jogador, 500), dano 12, recarga ≈ 1800 ms, alcance ≈ 400 px.
- Abre uma janela `dodge` ao disparar, com duração igual ao tempo de voo até o jogador (limitada a 350–800 ms). Bloqueio reduz o dano; não há *parry* do projétil.
- Sabedoria do Arqueiro: com `W` alto, mira ligeiramente à frente do deslocamento do jogador e recarrega mais rápido (teto -25% de recarga); em `W` baixo atira onde o jogador está.
- **Aparição (minha escolha):** o tipo de cada encontro é sorteado com uma PRNG própria da run (ver 8b-6), com 35% de Arqueiro, e o primeiro encontro de cada run é sempre o Assaltante. Um inimigo por encontro, como hoje.
- **Perfil:** o encontro com Arqueiro **não** alimenta `distance` nem `punish` (a métrica é "fração do tempo ao alcance corpo a corpo", que não faz sentido contra um atirador); alimenta as janelas de esquiva/defesa e um novo tipo de ataque `shot`.

## 7. Restrições técnicas conhecidas (levantamento de 2026-11-08)

- `Encounter`, `buildCtx`, `observe` (agentes), `worldView` e `RunDirector` assumem **um único** `AssaltanteController`. Um segundo tipo exige extrair uma interface de inimigo com a superfície mínima usada (estado, telegrafia, hurtbox, hitbox de ataque, `step`, `respawn`, `msUntilThreatens`, âncora de distância) **sem mudar comportamento** antes de qualquer feature.
- O único sistema de projéteis é o do jogador (`ProjectileSystem`, alvo único, constantes do jogador). Reuso: segunda instância ou generalização com dono e dano.
- O acerto do projétil precisa passar pelo mesmo fluxo de esquiva/defesa/dano das janelas (`defenseRecordedThisAttack`), com `enemy.attack_start {kind:'shot'}` emitido antes da janela. Um novo `kind` toca `eventGuards`, `windowAccumulator`, `metricsTypes`, `threatTiming` (agentes), a telegrafia em `WindowsMs`/`session.start` e `N_ATTACK_KINDS`.
- **Versionamento:** a mudança é de jogabilidade ⇒ `GAME_VERSION` 0.0.8 e `CONFIG_VERSION` novo. Consequências a verificar: literais `'0.0.7'` em testes; `HabitEvidence` só aceita sessões da versão corrente (a evidência do chefe de versões antigas deixa de contar); como o `replay` do perfil trata sessões de versões diferentes.
- Os experimentos V0, V0.1 e V0.2 são imutáveis e ficam como artefatos da versão 0.0.5/0.0.7; não são reexecutados. Testes sensíveis às sementes dos agentes podem mudar e precisam ser reexaminados, sem editar `src/experiments/v0/**` além do mínimo para o novo `kind` (a decidir no plano, com a regra de imutabilidade em mente).

## 8. Ordem sugerida de entrega (minha escolha)

1. Extrair a interface de inimigo (sem mudar comportamento).
2. Régua de sabedoria + curva do Assaltante + anti-kiting + HUD/log (já jogável e testável com os agentes).
3. Arqueiro (projétil, janela de esquiva, telemetria, aparição).
4. Chefe consome `W` desde a run 1 (sub-projeto seguinte).

## 8b. Decisões de construção (minhas, depois da checagem de um construtor independente)

1. **Escopo do chefe:** o corpo do chefe é o mesmo `AssaltanteController`. Nada deste sub-projeto o altera: a curva de `W`/`k` fica atrás de "não é chefe". O chefe só passa a consumir `W` no sub-projeto seguinte.
2. **Onde entra o ajuste:** um objeto de ajuste por encontro (`W`, `k`) é passado às regras (`ai/rules/assaltanteRules.ts`, onde mora o sorteio ponderado) e ao controlador. Os padrões do objeto são idênticos ao 0.0.7; **as constantes compartilhadas (`ELITE`, `LUNGE`, `LONG_LUNGE`) não são mutadas**. A recarga mínima de 3 s vale para `LUNGE` e `LONG_LUNGE`.
3. **Regressão obrigatória:** com `W` = 0 e `k` = 0 o comportamento é **idêntico bit a bit** ao 0.0.7 (teste de regressão antes de qualquer ajuste).
4. **`W` na run 1:** no primeiro encontro de um jogador novo, `W` = 0 (Incompetente), de propósito. O perfil usado é o **cumulativo entre runs** (reconstruído do log, relógio de traço), mais o que já foi aprendido na run corrente. O que vale desde o primeiro segundo é o detector `k` dentro da luta. `W` é calculado uma vez no `RunDirector` antes de montar o encontro; o log guarda o valor exato (ponto flutuante) e o degrau.
5. **Detector `k`:** sobe linearmente enquanto a distância fica acima de `ATTACK_REACH`, decai a 2× a velocidade da subida, constante de tempo ≈ 4 s, teto 1.
6. **Aparição do Arqueiro:** PRNG própria derivada da semente da run (não a PRNG compartilhada do jogo), para não deslocar sementes existentes.
7. **Tipos de ataque:** `AttackKind` do código existente **não é alterado** (os experimentos V0/V0.1/V0.2 o importam). O tiro usa um tipo de telemetria separado (`EnemyAttackKind = AttackKind | 'shot'`) e fica **fora** da entropia por tipo em `windowAccumulator` (`N_ATTACK_KINDS` continua 4). `src/experiments/v0/**` não é editado.
8. **Projétil do Arqueiro:** generalizar `ProjectileSystem` com dono, velocidade e dano por disparo (o comportamento do jogador não muda; os testes existentes cobrem). Sem interação projétil × projétil nem projétil × espada. O bloqueio só reduz o dano e registra a defesa `block`; sem *parry*. O tiro emite `enemy.attack_start {kind:'shot'}` antes da janela de esquiva, e o dano passa pelo mesmo fluxo de `defenseRecordedThisAttack`. A janela de esquiva (350–800 ms) não é telegrafia; a telegrafia do tiro continua 600 ms. *Emenda (implementação):* o tempo de voo (≈730–1333 ms) pode passar do teto da janela, que então fecha antes de o tiro cair; o rótulo vem do que acontece com o tiro (esquiva por invulnerabilidade a até 40 px, bloqueio, dano sem rótulo, ou recuo registrado após `eprojectile.expire`), sempre uma única defesa.
9. **Arqueiro:** recuo à velocidade de perseguição do Assaltante (150), deslocamento lateral 60; encurralado, dispara na próxima recarga. Tem hurtbox, morte e reinício como o Assaltante e conta igual para a progressão da sala; o chefe continua sendo o Assaltante.
10. **Perfil com Arqueiro:** `distance`, `patience` e `punish` são excluídos (emenda: `patience` também, porque `isPatientAttack` pressupõe ameaça corpo a corpo); repertório de arma/ação/defesa e janelas de esquiva contam. Como o primeiro encontro de toda run é Assaltante, `distance` e `punish` sempre recebem exposição.
11. **Medição dos 20%:** um script novo fora de `src/experiments/v0/**` (por exemplo `tools/`), que reaproveita os agentes pelo mesmo ponto de entrada público e conta `enemy.attack_start` por minuto de combate nos logs. Semente 4242.
12. **Log e HUD:** evento `encounter.enemy_wisdom {w, tier, enemy_type, enc_idx} (emenda: nomes seguem `EncounterBoundaryPayload`)` (com `SCHEMA_VERSION` mudando só se os guards forem estritos); linha "Inimigo: <degrau>" em texto simples; os limiares dos degraus (`WISDOM_TIERS`) ficam em config e entram na `CONFIG_VERSION`.
13. **Versão:** `GAME_VERSION` 0.0.8 e `CONFIG_VERSION` novo. **Consequência aceita:** o perfil local e a evidência do chefe de sessões 0.0.7 deixam de contar, então quem já jogou recomeça como Incompetente (os logs na nuvem permanecem). Literais `'0.0.7'` em testes são atualizados.

## 9. O que fica para quem constrói

Valores numéricos finais (calibrados pelo critério dos 20%), nomes de eventos e campos, aparência provisória do Arqueiro, detalhes do detector de *kiting*, e a estratégia de testes (propriedade da curva monotônica em `W`, tetos respeitados, determinismo por semente, nenhuma telegrafia encurtada, projétil esquivável).

## 10. Limites

Efeito medido só com agentes sintéticos; a sensação de "20% mais punitivo" para humanos depende de playtest do autor.
