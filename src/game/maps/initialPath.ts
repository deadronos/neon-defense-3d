import { INITIAL_MAP_LAYOUT } from './mapLayouts';
import { generatePath } from './pathfinding';

export const INITIAL_PATH = generatePath(INITIAL_MAP_LAYOUT);
