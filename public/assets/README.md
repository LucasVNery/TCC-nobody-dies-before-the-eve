# Assets

Pasta `public/` do Vite: tudo aqui é servido como está e copiado para o build, e o Phaser carrega por `this.load.*('/assets/...')` (ver `ArenaScene.preload`).

## Estrutura em uso

```
public/assets/
├── characters/
│   ├── player/      idle.png, walk.png
│   └── assaltante/  idle.png, walk.png
├── tiles/floor/     floor_base, floor_a, floor_b, floor_worn, floor_edge,
│                    floor_cracked, floor_slab, floor_carved, floor_moss, medallion (.png)
└── LICENSES.md
```

## Projeção e sprites

- O jogo usa a **projeção em losango 2:1** (giro de 45°; W/A/S/D girados para ficarem alinhados à tela). Câmera do render a elevação de 30° (`asin(0,5)`); tile lógico de 64 unidades = losango de 64 x 32 px na tela. (17/10/2026: vista retangular 64 x 48, descartada em 19/10/2026.)
- Personagens: sprites **128 x 128 px em 8 direções**, pré-renderizados no Blender a partir dos modelos KayKit (CC0), **re-renderizados em 19/10/2026** para a câmera de 30° (em 17/10 tinham sido feitos a 48,59°, vista descartada). **idle** com 1 quadro e **walk** com 6 quadros a 8 fps. O pipeline está em `tools/blender/`.
- Tiles do piso: `tiles/floor/` (`floor_base`, `floor_a`, `floor_b`, `floor_worn`, `floor_edge`, `floor_cracked`, `floor_slab`, `floor_carved`, `floor_moss`), **128 x 64 px** (losango com cantos transparentes), câmera de 30°, plano a 1,05× e filtro de pixel 1,0 px, gerados por `tools/blender/render_floor_tiles.py` (geometria procedural, sem textura externa). A arena é composta por eles em tempo de execução (`composeFloor`).
  - **Pedra clara e neutra (13/11/2026):** os tiles foram re-renderizados em pedra clara, levemente quente (albedo linear da laje 0,80/0,78/0,74, rejunte 0,42/0,40/0,37), com sol mais fraco e luz ambiente mais forte (1,2 e 0,74) para o relevo não virar contraste duro. O jogo aplica um tint multiplicativo por tema de pedra (calcário dourado, mármore claro, arenito quente, pedra com musgo); como o tint só escurece, a base precisa ser clara. Antes eram pedra fria e escura de masmorra.
  - Tiles novos: `floor_cracked` (laje com uma rachadura funda e dois ramos), `floor_slab` (uma lajota inteira com chanfro largo e veios leves), `floor_carved` (laje com roseta entalhada: anel, oito sulcos radiais e um cubo) e `floor_moss` (laje com musgo no rejunte e sobre o chanfro de dois lados de um canto, e uma mancha no canto; albedo do musgo 0,30/0,42/0,20, de luminância próxima à do rejunte, para as bordas continuarem casando).
  - Toda borda externa é a mesma faixa de rejunte plano em z = 0, por isso os tiles se juntam sem emenda; os testes de formato de `src/visual/floor/floorAssets.test.ts` checam isso (rede sem vazamento, bordas parecidas).
- Medalhão: `tiles/floor/medallion.png`, **640 x 320 px** (losango de 5 x 5 células, mesma câmera com escala ortográfica ×5), gerado pelo mesmo script. Um disco de raio 2,3 células em pedra clara com anéis concêntricos e uma estrela de 12 pontas incrustados em ouro metálico (albedo 0,83/0,62/0,22, rugosidade 0,4), transparente fora do disco. Vai no centro da arena.

## Histórico

`public/assets/_unused/` (pacotes de terceiros isométricos e modelos 3D recebidos em 2026-08-24, sem uso no código) foi removido em 2026-10-16; o conteúdo continua no histórico do git.

`tiles/grass.png` e `tiles/water.png` (losango 2:1, de terceiros) foram removidos em 17/10/2026, ao fim do E2.

Licenças e fontes: ver `LICENSES.md`.
