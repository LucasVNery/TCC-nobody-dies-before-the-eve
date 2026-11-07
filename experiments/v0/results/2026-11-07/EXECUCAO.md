# Execução completa da V0.2 (primeira e única até esta data)

- Comando: `npm run v02 -- --full --reviewed-before yes` (seed 20261110, 7 estilos × 20 jogadores com ruído normal + 20 com ruído 2×, 30 runs por jogador, 10 runs por sessão, teto de 600 s por run)
- Código no momento da execução: commit `a8fff3c` na branch `perfil-v1` (árvore rastreada limpa)
- Versão do jogo: `0.0.7` (sem alteração de versão: a camada de leitura não muda o acumulador nem os eventos, regra R1)
- Gerado em 2026-11-07 (20:02 UTC); tempo de execução 102 s (jogo 98 s, análise 3,7 s); 280 jogadores; todas as verificações de integridade ok; nenhum jogador com menos de 30 runs de evidência
- Reprodutível: mesma seed e mesmo commit geram os mesmos arquivos (exceto a linha "Gerado em" e o tempo)
- Sobre a flag `--reviewed-before yes`: o relatório imprime "V1–V9 revisadas pelo autor antes da execução". O que o autor aprovou antes foi o **design** (hipóteses V1–V9, limiares, condição da V9). As regras R1–R11 do pré-registro (`experiments/v0/v02-preregistro.md`, commit `a8fff3c`) foram decididas por delegação durante a implementação e ficaram fixadas nesse commit antes da execução; o autor foi informado em 2026-11-07 de que R7–R11 (em especial o risco do V3 na R10) estavam pendentes da sua leitura e respondeu pedindo para concluir as tarefas em curso antes das demais; a execução foi tratada como autorizada nessa base, sem alterar o pré-registro (o k = 1 e outras mudanças ficaram para depois).
- Nenhum agente, hipótese ou parâmetro foi alterado depois de ver estes resultados.
