// Floor tile asset registry: ids, texture keys and URLs of the Blender-rendered tiles and the
// arena medallion (tools/blender/render_floor_tiles.py). The tiles are light, neutral stone:
// the game tints them per stone theme. No Phaser import: the floor dependency rule forbids it,
// so loadFloorTiles takes the structural slice of a scene it needs (a Phaser.Scene satisfies it).

export const FLOOR_TILE_IDS: readonly string[] = [
  'floor_base',
  'floor_a',
  'floor_b',
  'floor_worn',
  'floor_edge',
  'floor_cracked',
  'floor_slab',
  'floor_carved',
  'floor_moss',
];

export const FLOOR_TILE_KEYS: Record<string, string> = Object.fromEntries(
  FLOOR_TILE_IDS.map((id) => [id, `floor:${id}`]),
);

export const FLOOR_TILE_URLS: Record<string, string> = Object.fromEntries(
  FLOOR_TILE_IDS.map((id) => [id, `/assets/tiles/floor/${id}.png`]),
);

/** Native pixel size of every floor tile PNG (drawn at half size as a 64x32 diamond). */
export const FLOOR_TILE_TEXTURE = { width: 128, height: 64 } as const;

/** The arena's central medallion: a disc inside a 5x5-cell diamond, same projection as the tiles. */
export const MEDALLION_KEY = 'floor:medallion';
export const MEDALLION_URL = '/assets/tiles/floor/medallion.png';
/** Native pixel size of the medallion PNG: FLOOR_TILE_TEXTURE scaled x5 (a 5x5-cell diamond). */
export const MEDALLION_TEXTURE = { width: 640, height: 320 } as const;

export interface FloorTileLoaderScene {
  load: { image(key: string, url: string): unknown };
}

export function loadFloorTiles(scene: FloorTileLoaderScene): void {
  for (const id of FLOOR_TILE_IDS) scene.load.image(FLOOR_TILE_KEYS[id], FLOOR_TILE_URLS[id]);
  scene.load.image(MEDALLION_KEY, MEDALLION_URL);
}
