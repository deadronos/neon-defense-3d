import { OrbitControls } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, ChromaticAberration } from '@react-three/postprocessing';
import React from 'react';
import * as THREE from 'three';

import { useGameCallbacks, useUiSelector } from '../gameContexts';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { MAP_WIDTH, MAP_HEIGHT, TILE_SIZE } from '../maps/mapLayouts';
import { useAdaptiveQualityStore } from '../perf/adaptiveQualityStore';
import { resolveEffectiveQualityProfile } from '../perf/dprTuning';
import { RogueliteManager } from '../RogueliteManager';
import { StarField } from '../StarField';

import { InstancedExplosions } from './Effects';
import { InstancedEnemies } from './Enemies';
import { GameLoopBridge } from './GameLoop';
import { InstancedTowers } from './InstancedTowers';
import { InstancedProjectiles } from './Projectiles';
import { SynergyLinks } from './SynergyLinks'; // New import
// import { Tower } from './Tower'; // Keep for ref? No, replacing usage.
import { InstancedTrails } from './Trails';
import { World } from './World';

export const SceneContent = () => {
  const { removeEffect } = useGameCallbacks();
  const graphicsQuality = useUiSelector((state) => state.ui.graphicsQuality);
  const reducedMotion = usePrefersReducedMotion();
  const adaptiveTier = useAdaptiveQualityStore((state) => state.tier);
  const qualityProfile = React.useMemo(
    () => resolveEffectiveQualityProfile(adaptiveTier, graphicsQuality, reducedMotion),
    [adaptiveTier, graphicsQuality, reducedMotion],
  );
  const chromaticOffset = React.useMemo(() => new THREE.Vector2(0.002, 0.002), []);

  const offsetX = (-MAP_WIDTH * TILE_SIZE) / 2 + TILE_SIZE / 2;
  const offsetZ = (-MAP_HEIGHT * TILE_SIZE) / 2 + TILE_SIZE / 2;

  return (
    <>
      <StarField count={qualityProfile.starCount} />

      <GameLoopBridge />
      <RogueliteManager />

      <World />

      <group position={[offsetX, 0, offsetZ]}>
        <SynergyLinks />
        <InstancedTowers effectDensity={qualityProfile.particleDensity} />
        {qualityProfile.enableTrails ? <InstancedTrails /> : null}
        <InstancedEnemies effectDensity={qualityProfile.particleDensity} />
        <InstancedProjectiles effectDensity={qualityProfile.particleDensity} />
        <InstancedExplosions
          remove={removeEffect}
          particleDensity={qualityProfile.particleDensity}
        />
      </group>

      <OrbitControls
        makeDefault
        minPolarAngle={0}
        maxPolarAngle={Math.PI / 2.5}
        minDistance={10}
        maxDistance={50}
      />

      {/* Post Processing */}
      {qualityProfile.enablePostProcessing ? (
        <EffectComposer enableNormalPass={false}>
          <Bloom
            luminanceThreshold={1}
            mipmapBlur
            intensity={qualityProfile.tier === 'high' ? 1.5 : 1.0}
            radius={qualityProfile.tier === 'high' ? 0.6 : 0.4}
          />
          {qualityProfile.tier === 'high' ? (
            <Vignette eskil={false} offset={0.1} darkness={1.1} />
          ) : (
            <></>
          )}
          {qualityProfile.tier === 'high' && !reducedMotion ? (
            <ChromaticAberration
              offset={chromaticOffset}
              radialModulation={false}
              modulationOffset={0}
            />
          ) : (
            <></>
          )}
        </EffectComposer>
      ) : null}
    </>
  );
};
