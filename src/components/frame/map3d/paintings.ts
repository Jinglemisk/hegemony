import { Color, DataArrayTexture, LinearFilter, LinearMipmapLinearFilter } from "three";
import { MirroredRepeatWrapping } from "three";

/**
 * The ground's paintings, one per terrain in the tile shader's order, in one array texture:
 * a tile picks its layer, so the tiles stay one draw call. A painting covers a whole tile,
 * so it never repeats on one, and each tile turns its own way.
 */

const SIZE = 512;
const FILES = [
  new URL("../../../../assets/ground/plains.webp", import.meta.url).href,
  new URL("../../../../assets/ground/hill.webp", import.meta.url).href,
  new URL("../../../../assets/ground/forest.webp", import.meta.url).href,
  new URL("../../../../assets/ground/mountain.webp", import.meta.url).href,
];

export function createPaintings() {
  const data = new Uint8Array(SIZE * SIZE * 4 * FILES.length);
  const texture = new DataArrayTexture(data, SIZE, SIZE, FILES.length);
  texture.wrapS = texture.wrapT = MirroredRepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  const uniforms = {
    uPaintings: { value: texture },
    /** Each painting's average colour: what its detail is measured from. */
    uMeans: { value: FILES.map(() => new Color(1, 1, 1)) },
    /** 1 once the paintings are in; until then, or should one fail, the tiles are flat. */
    uLoaded: { value: 0 },
  };
  const read = async (file: string, layer: number) => {
    const image = new Image();
    image.src = file;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(image, 0, 0, SIZE, SIZE);
    const px = g.getImageData(0, 0, SIZE, SIZE).data;
    data.set(px, layer * px.length);
    const sum = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += px[i + c];
    const [r, gr, b] = sum.map((v) => v / (SIZE * SIZE * 255));
    uniforms.uMeans.value[layer].setRGB(r, gr, b);
  };
  return {
    texture,
    uniforms,
    /** Read the paintings in. The map opens without them rather than not at all. */
    async load() {
      try {
        await Promise.all(FILES.map(read));
        texture.needsUpdate = true;
        uniforms.uLoaded.value = 1;
      } catch (error) {
        console.error("The map's ground paintings did not load.", error);
      }
    },
  };
}
