import { Canvas } from '@react-three/fiber';
import React from 'react';

import { CanvasErrorBoundary } from '../components/CanvasErrorBoundary';

import { DynamicResScaler } from './components/DynamicResScaler';
import { SceneContent } from './components/Scene';
import { RENDERER_TONE_MAPPING } from './render/toneMapping';

export const GameCanvas = () => {
  return (
    <CanvasErrorBoundary>
      <div className="w-full h-full bg-[#03030b]">
        <Canvas
          camera={{ position: [0, 25, 20], fov: 45 }}
          gl={{
            toneMapping: RENDERER_TONE_MAPPING.toneMapping,
            toneMappingExposure: RENDERER_TONE_MAPPING.toneMappingExposure,
            antialias: false,
          }}
        >
          <DynamicResScaler />
          <SceneContent />
        </Canvas>
      </div>
    </CanvasErrorBoundary>
  );
};
