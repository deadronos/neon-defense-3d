import { OrbitControls } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, ChromaticAberration } from '@react-three/postprocessing';
import type { BloomEffect, ChromaticAberrationEffect } from 'postprocessing';
import React from 'react';
import * as THREE from 'three';

import { useGameCallbacks, useUiSelector } from '../gameContexts';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { computeMapOriginOffset } from '../maps/mapDefinition';
import { TILE_SIZE } from '../maps/mapLayouts';
import { useAdaptiveQualityStore } from '../perf/adaptiveQualityStore';
import { resolveEffectiveQualityProfile } from '../perf/dprTuning';
import { RogueliteManager } from '../RogueliteManager';
import { resolveActiveMap } from '../runtimeSync';
import { StarField } from '../StarField';

import { InstancedExplosions } from './Effects';
import { InstancedEnemies } from './Enemies';
import { FeedbackController } from './FeedbackController';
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
  const selectedEntityId = useUiSelector((state) => state.ui.selectedEntityId);
  const currentMapIndex = useUiSelector((state) => state.ui.currentMapIndex);
  const customMapLayout = useUiSelector((state) => state.ui.customMapLayout);
  const customMapModifiers = useUiSelector((state) => state.ui.customMapModifiers);
  const customMapThemeId = useUiSelector((state) => state.ui.customMapThemeId);
  const reducedMotion = usePrefersReducedMotion();
  const adaptiveTier = useAdaptiveQualityStore((state) => state.tier);
  const qualityProfile = React.useMemo(
    () => resolveEffectiveQualityProfile(adaptiveTier, graphicsQuality, reducedMotion),
    [adaptiveTier, graphicsQuality, reducedMotion],
  );
  const chromaticOffset = React.useMemo(() => new THREE.Vector2(0.002, 0.002), []);
  const bloomRef = React.useRef<BloomEffect>(null);
  const chromaticRef = React.useRef<ChromaticAberrationEffect>(null);
  const bloomIntensity = qualityProfile.tier === 'high' ? 1.5 : 1.0;
  const bloomRadius = qualityProfile.tier === 'high' ? 0.6 : 0.4;

  const activeMap = React.useMemo(
    () =>
      resolveActiveMap({
        currentMapIndex,
        customMapLayout,
        customMapModifiers,
        customMapThemeId,
      }),
    [currentMapIndex, customMapLayout, customMapModifiers, customMapThemeId],
  );
  const [offsetX, offsetZ] = computeMapOriginOffset(activeMap.width, activeMap.height, TILE_SIZE);

  return (
    <>
      <StarField count={qualityProfile.starCount} />

      <GameLoopBridge />
      <RogueliteManager />

      <World />

      <group position={[offsetX, 0, offsetZ]}>
        <SynergyLinks selectedEntityId={selectedEntityId} />
        <InstancedTowers effectDensity={qualityProfile.particleDensity} />
        {qualityProfile.enableTrails ? <InstancedTrails /> : null}
        <InstancedEnemies effectDensity={qualityProfile.particleDensity} />
        <InstancedProjectiles effectDensity={qualityProfile.particleDensity} />
        <InstancedExplosions
          remove={removeEffect}
          particleDensity={qualityProfile.particleDensity}
        />
        <FeedbackController
          feedbackIntensity={qualityProfile.feedbackIntensity}
          baseBloomIntensity={bloomIntensity}
          baseChromaticOffset={chromaticOffset}
          bloomRef={bloomRef}
          chromaticRef={chromaticRef}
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
            ref={bloomRef}
            luminanceThreshold={1}
            mipmapBlur
            intensity={bloomIntensity}
            radius={bloomRadius}
          />
          {qualityProfile.tier === 'high' ? (
            <Vignette eskil={false} offset={0.1} darkness={1.1} />
          ) : (
            <></>
          )}
          {qualityProfile.tier === 'high' && !reducedMotion ? (
            <ChromaticAberration
              ref={chromaticRef}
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
