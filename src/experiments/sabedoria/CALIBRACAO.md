# Calibração da pressão dos inimigos (critério dos 20%)

Spec: `docs/superpowers/specs/2026-11-08-inimigos-sabedoria-design.md` §5 e §8b.11. Só calibração; nenhuma run oficial
(as sementes 20261019, 20261105 e 20261110 são recusadas pelo CLI).

## Comando

```
npm run calibrate:sabedoria            # = --seed 4242 --runs 10
```

Os agentes sintéticos da V0 (7 estilos) jogam com `enemies: { wisdom: { fixed: W } }`, W = 0 e W = 1, com as mesmas
sementes de agente e de jogo nos dois casos. Conta-se `enemy.attack_start` e o `dmg` de `player.hurt` por minuto
simulado de run (do `run.start` ao último evento da run na própria sessão; runs vazias descartadas). `survivedMs` é a
duração média da run.

## Valores finais de `PRESSURE_CONFIG`

Única mudança: `pauseAtMaxMs` 480 → **450** (pausa entre padrões em W = 1: 700 → 450 ms; teto rígido 400 ms respeitado).
Demais valores inalterados: `chaseBase` 0,10, `chaseKiting` 0,15, `chaseMaxMult` 1,25, `lungeWeightKiting` 0,6,
`lungeCooldownKiting` 0,4 (recarga do lunge em W = k = 1: 6000 × 0,6 = 3600 ms ≥ 3000), telegrafia intocada.

## Tabela final (semente 4242, 10 runs/estilo)

| estilo | ataques/min W0 | ataques/min W1 | razão | PV perdidos/min W0 | PV perdidos/min W1 | razão | run média s W0 | run média s W1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agressivo | 32.05 | 34.05 | 1.062 | 611.85 | 668.09 | 1.092 | 9.4 | 8.5 |
| evasivo | 14.72 | 24.92 | 1.693 | 26.61 | 30.16 | 1.134 | 250.1 | 208.0 |
| bloqueador | 34.02 | 39.89 | 1.173 | 147.97 | 189.52 | 1.281 | 39.4 | 30.2 |
| paciente | 36.83 | 43.70 | 1.187 | 284.70 | 421.42 | 1.480 | 20.9 | 14.0 |
| variado | 31.63 | 36.44 | 1.152 | 299.24 | 329.58 | 1.101 | 19.1 | 17.2 |
| repetitivo | 34.24 | 39.77 | 1.161 | 448.10 | 493.48 | 1.101 | 12.9 | 11.4 |
| aleatorio | 32.08 | 37.53 | 1.170 | 317.79 | 473.57 | 1.490 | 18.2 | 12.2 |

- Mediana da razão de ataques: **1,170** (alvo [1,15; 1,25]).
- Estilo de maior sobrevivência em W0: **evasivo**, razão de dano **1,134** (máx. 1,30).
- Veredito: **PASS**.

## Histórico do ajuste (semente 4242, 10 runs)

| `pauseAtMaxMs` | mediana ataques | dano do evasivo | veredito |
| --- | --- | --- | --- |
| 480 (inicial) | 1,141 | 1,290 | FAIL (mediana) |
| 460 | 1,177 | 1,259 | PASS |
| 450 | 1,170 | 1,134 | PASS (escolhido) |
| 440 | 1,170 | 1,134 | PASS (tabela idêntica à de 450) |
| 430 | 1,171 | 1,116 | PASS |

450 e 440 deram tabelas idênticas; provavelmente a pausa é consumida em passos de 1/60 s, e as duas caem no mesmo
número de passos.

## Robustez (fora da semente de calibração, mesmo valor 450)

| semente / runs | mediana ataques | dano do evasivo | veredito |
| --- | --- | --- | --- |
| 4242 / 30 | 1,175 | 1,192 | PASS |
| 4243 / 10 | 1,208 | 0,843 | PASS |
| 4244 / 10 | 1,161 | 1,224 | PASS |
| 4243 / 30 | 1,178 | 1,245 | PASS |

## O que a tabela diz por estilo (leitura honesta)

- O critério é uma **mediana**: os estilos que lutam de perto (agressivo, bloqueador, paciente, variado, repetitivo,
  aleatório) ficam perto de +6% a +24% de ataques, e é a pausa entre padrões que os move.
- **evasivo** fica muito longe da mediana: +59% a +100% de ataques/min nas sementes testadas. É o efeito anti-kiting
  (`k` alto: perseguição mais rápida e mais lunge), o que a spec pretende, mas não é "20%" para esse estilo. O dano
  dele cresce bem menos (a maioria desses ataques é esquivada) e fica ≤ 1,30 em todas as sementes testadas, perto do
  teto em algumas (1,22–1,25).
- **agressivo** ganha pouco em ataques (+6% a +17%): morre em ~9 s, então mal chega a ver a diferença de pausa.
- **Dano** dos estilos que não são o sobrevivente passa de +30% com frequência (paciente ~1,48, aleatório ~1,49,
  bloqueador 1,28–2,11 entre sementes). O critério só limita o dano do estilo de maior sobrevivência; esses números
  ficam registrados para a decisão do autor no playtest.
- Amostra pequena (10 runs curtas por estilo): as razões por estilo oscilam ±0,05–0,1 entre sementes; a mediana é estável
  (1,16–1,21).
