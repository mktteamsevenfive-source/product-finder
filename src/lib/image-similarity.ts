import { Product } from "./types";

type DifferenceHash = Uint8Array;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (!src.startsWith("data:")) image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image could not be loaded for comparison."));
    image.src = src;
  });
}

async function getDifferenceHash(src: string): Promise<DifferenceHash> {
  const image = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = 9;
  canvas.height = 8;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Image comparison is unavailable.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const hash = new Uint8Array(64);
  let index = 0;

  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const left = (y * 9 + x) * 4;
      const right = left + 4;
      const leftGray = data[left] * 0.299 + data[left + 1] * 0.587 + data[left + 2] * 0.114;
      const rightGray = data[right] * 0.299 + data[right + 1] * 0.587 + data[right + 2] * 0.114;
      hash[index] = leftGray > rightGray ? 1 : 0;
      index += 1;
    }
  }
  return hash;
}

function hashSimilarity(left: DifferenceHash, right: DifferenceHash) {
  let sameBits = 0;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] === right[index]) sameBits += 1;
  }
  return Math.round((sameBits / left.length) * 100);
}

async function mapLimited<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index]);
    }
  }));
  return results;
}

export async function rankProductsByImageSimilarity<T extends Product>(
  referenceImage: string | null | undefined,
  products: T[],
): Promise<{ products: T[]; scores: Record<number, number> }> {
  if (!referenceImage || !products.length || typeof document === "undefined") {
    return { products, scores: {} };
  }

  try {
    const referenceHash = await getDifferenceHash(referenceImage);
    const comparisons = await mapLimited(products, 6, async (product) => {
      if (!product.image) return null;
      try {
        const candidateHash = await getDifferenceHash(product.image);
        return { goodId: product.goodId, score: hashSimilarity(referenceHash, candidateHash) };
      } catch {
        return null;
      }
    });

    const scores: Record<number, number> = {};
    for (const result of comparisons) {
      if (result) scores[result.goodId] = result.score;
    }

    const bestScore = Math.max(0, ...Object.values(scores));
    if (bestScore < 55) return { products, scores };

    const originalIndex = new Map(products.map((product, index) => [product.goodId, index]));
    return {
      products: [...products].sort((a, b) =>
        (scores[b.goodId] ?? -1) - (scores[a.goodId] ?? -1) ||
        (originalIndex.get(a.goodId) ?? 0) - (originalIndex.get(b.goodId) ?? 0)
      ),
      scores,
    };
  } catch {
    return { products, scores: {} };
  }
}
