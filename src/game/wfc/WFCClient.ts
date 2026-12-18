import type { GenerateMapMessage, MapGeneratedMessage, WFCGenerateOptions } from './wfc.worker';

export type { WFCGenerateOptions } from './wfc.worker';

interface PendingRequest {
  cacheKey: string;
  resolve: (map: number[][]) => void;
}

const cloneMap = (map: readonly (readonly number[])[]): number[][] => map.map((row) => [...row]);

/**
 * Deterministic cache key for procedural map generation requests.
 */
export const buildMapCacheKey = (
  seed: string,
  width: number,
  height: number,
  options?: WFCGenerateOptions,
): string =>
  `${seed}:${width}:${height}:${options?.topology ?? 'auto'}:${options?.includeModifiers ? '1' : '0'}`;

export class WFCClient {
  private worker?: Worker;
  private nextRequestId = 0;
  private pendingResolves = new Map<number, PendingRequest>();
  private cache = new Map<string, number[][]>();

  private createWorker(): Worker {
    const worker = new Worker(new URL('./wfc.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<MapGeneratedMessage>) => {
      if (this.worker !== worker) return;
      const { map, requestId, success } = data;
      const pending = this.pendingResolves.get(requestId);
      this.pendingResolves.delete(requestId);
      if (success && map.length > 0 && pending) {
        this.cache.set(pending.cacheKey, cloneMap(map));
      }
      pending?.resolve(success ? map : []);
    };
    const handleFailure = () => {
      if (this.worker === worker) this.terminate();
    };
    worker.onerror = handleFailure;
    worker.onmessageerror = handleFailure;
    return worker;
  }

  public generateMap(
    seed: string,
    width: number,
    height: number,
    options?: WFCGenerateOptions,
  ): Promise<number[][]> {
    const cacheKey = buildMapCacheKey(seed, width, height, options);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return Promise.resolve(cloneMap(cached));
    }

    return new Promise((resolve) => {
      const requestId = this.nextRequestId++;
      try {
        this.worker ??= this.createWorker();
        this.pendingResolves.set(requestId, { cacheKey, resolve });
        const request: GenerateMapMessage = {
          type: 'GENERATE_MAP',
          requestId,
          seed,
          width,
          height,
          ...(options ? { options } : {}),
        };
        this.worker.postMessage(request);
      } catch {
        this.pendingResolves.delete(requestId);
        resolve([]);
      }
    });
  }

  public getCacheSize(): number {
    return this.cache.size;
  }

  public clearCache(): void {
    this.cache.clear();
  }

  public terminate() {
    this.worker?.terminate();
    this.worker = undefined;
    for (const pending of this.pendingResolves.values()) pending.resolve([]);
    this.pendingResolves.clear();
  }
}

export const wfcClient = new WFCClient();
