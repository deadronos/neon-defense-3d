import { generateProceduralMap } from './generateMap';
import type { GenerateMapOptions, MapTopology } from './generateMap';

export interface WFCGenerateOptions {
  topology?: MapTopology;
  includeModifiers?: boolean;
  themeId?: string;
}

// Worker types
export type GenerateMapMessage = {
  type: 'GENERATE_MAP';
  requestId: number;
  seed: string;
  width: number;
  height: number;
  options?: WFCGenerateOptions;
};

export type MapGeneratedMessage = {
  type: 'MAP_GENERATED';
  map: number[][]; // Raw 2D array of TileType values
  success: boolean;
  requestId: number;
};

self.onmessage = ({ data }: MessageEvent<GenerateMapMessage>) => {
  const { requestId, seed, width, height, options } = data;

  try {
    let map: number[][];
    if (options) {
      const genOptions: GenerateMapOptions = {
        seed,
        width,
        height,
        ...options,
      };
      map = generateProceduralMap(genOptions);
    } else {
      map = generateProceduralMap(seed, width, height);
    }
    const response: MapGeneratedMessage = {
      type: 'MAP_GENERATED',
      map,
      success: true,
      requestId,
    };
    self.postMessage(response);
  } catch {
    self.postMessage({
      type: 'MAP_GENERATED',
      map: [],
      success: false,
      requestId,
    });
  }
};
