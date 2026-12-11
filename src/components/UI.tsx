import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';

import { TOWER_CONFIGS } from '../constants';
import { useGameUi } from '../game/gameContexts';
import { TowerType } from '../types';

import { TechTreeModal } from './TechTreeModal';
import { BuildMenu } from './ui/BuildMenu';
import { GameOverScreen } from './ui/GameOverScreen';
import { IdleScreen } from './ui/IdleScreen';
import { KillStreakAnnouncer } from './ui/KillStreakAnnouncer';
import { MapEditorModal } from './ui/MapEditorModal';
import { SettingsModal } from './ui/SettingsModal';
import { TopBar } from './ui/TopBar';
import { UpgradeInspector } from './ui/UpgradeInspector';
import { useGameShortcut } from './ui/useGameShortcut';
import { VictoryPopup } from './VictoryPopup';

interface MenuOverlayProps {
  victory: boolean;
  showTechTree: boolean;
  showMapEditor: boolean;
  restoreFocusTo: Element | null;
  onStart: () => void;
  onStartRoguelite: (seed: string) => void;
  onOpenTechTree: () => void;
  onCloseTechTree: () => void;
  onOpenMapEditor: () => void;
  onCloseMapEditor: () => void;
  onPlayCustomMap: (layout: number[][]) => void;
  onStartNextSector: () => void;
}

const MenuOverlay = ({
  victory,
  showTechTree,
  showMapEditor,
  restoreFocusTo,
  onStart,
  onStartRoguelite,
  onOpenTechTree,
  onCloseTechTree,
  onOpenMapEditor,
  onCloseMapEditor,
  onPlayCustomMap,
  onStartNextSector,
}: MenuOverlayProps) => (
  <>
    <div inert={showTechTree || showMapEditor}>
      {victory ? (
        <VictoryPopup onOpenTechTree={onOpenTechTree} />
      ) : (
        <IdleScreen
          onStart={onStart}
          onOpenTechTree={onOpenTechTree}
          onOpenMapEditor={onOpenMapEditor}
          onStartRoguelite={onStartRoguelite}
        />
      )}
    </div>
    {showTechTree && (
      <TechTreeModal
        onClose={onCloseTechTree}
        restoreFocusTo={restoreFocusTo}
        actionLabel={victory ? 'WARP TO NEXT SECTOR' : undefined}
        onAction={victory ? onStartNextSector : undefined}
      />
    )}
    {showMapEditor && (
      <MapEditorModal
        onClose={onCloseMapEditor}
        onPlayMap={onPlayCustomMap}
        restoreFocusTo={restoreFocusTo}
      />
    )}
  </>
);

/**
 * The main user interface overlay component.
 */
export const UI = () => {
  const {
    gameState,
    startGame,
    resetGame,
    selectedTower,
    setSelectedTower,
    selectedEntityId,
    towers,
    upgradeTower,
    setTowerTargetingMode,
    sellTower,
    setSelectedEntityId,
    waveState,
    skipWave,
    startNextSector,
    gameSpeed,
    setGameSpeed,
    startRogueliteRun,
    startCustomMap,
  } = useGameUi();

  const [showTechTree, setShowTechTree] = useState(false);
  const [showMapEditor, setShowMapEditor] = useState(false);
  const [settingsSpeed, setSettingsSpeed] = useState<number | null>(null);
  const showSettings = settingsSpeed !== null;
  const lastSpeed = useRef(1);
  const previousModalFocus = useRef<Element | null>(null);
  const selectedTowerEntity = towers.find((tower) => tower.id === selectedEntityId);
  const openSettings = () => {
    previousModalFocus.current = document.activeElement;
    setSettingsSpeed(gameSpeed);
  };
  const openTechTree = () => {
    previousModalFocus.current = document.activeElement;
    setShowTechTree(true);
  };
  const openMapEditor = () => {
    previousModalFocus.current = document.activeElement;
    setShowMapEditor(true);
  };
  const closeSettings = () => setSettingsSpeed(null);
  const closeTechTree = () => setShowTechTree(false);
  const closeMapEditor = () => setShowMapEditor(false);
  const playCustomMap = (layout: number[][]) => {
    setShowMapEditor(false);
    startCustomMap(layout);
  };

  const togglePause = () => {
    if (gameSpeed !== 0) lastSpeed.current = gameSpeed;
    setGameSpeed(gameSpeed === 0 ? lastSpeed.current : 0);
  };

  useLayoutEffect(() => {
    if (settingsSpeed === null || settingsSpeed === 0) return;
    setGameSpeed(0);
    return () => setGameSpeed(settingsSpeed);
  }, [settingsSpeed, setGameSpeed]);

  const dismiss = () => {
    if (showSettings) closeSettings();
    else if (showTechTree) closeTechTree();
    else if (showMapEditor) closeMapEditor();
    else if (selectedTowerEntity) setSelectedEntityId(null);
    else if (selectedTower) setSelectedTower(null);
  };

  useGameShortcut((event) => {
    if (event.key === 'Escape') {
      dismiss();
      return;
    }
    if (gameState.gameStatus !== 'playing' || showSettings || showTechTree) return;
    if (event.code === 'Space' || event.key === ' ') {
      event.preventDefault();
      togglePause();
      return;
    }
    if (!/^[1-5]$/.test(event.key)) return;
    const type = Object.values(TowerType)[Number(event.key) - 1];
    if (selectedTower !== type && gameState.money < TOWER_CONFIGS[type].cost) return;
    setSelectedEntityId(null);
    setSelectedTower(selectedTower === type ? null : type);
  });

  useEffect(() => {
    setShowTechTree(false);
    setShowMapEditor(false);
    setSettingsSpeed(null);
  }, [gameState.gameStatus]);

  if (gameState.gameStatus === 'gameover') {
    return <GameOverScreen wave={gameState.wave} onReset={resetGame} />;
  }

  const victory = gameState.gameStatus === 'victory';
  if (victory || gameState.gameStatus === 'idle') {
    return (
      <MenuOverlay
        victory={victory}
        showTechTree={showTechTree}
        showMapEditor={showMapEditor}
        restoreFocusTo={previousModalFocus.current}
        onStart={startGame}
        onStartRoguelite={startRogueliteRun}
        onOpenTechTree={openTechTree}
        onCloseTechTree={closeTechTree}
        onOpenMapEditor={openMapEditor}
        onCloseMapEditor={closeMapEditor}
        onPlayCustomMap={playCustomMap}
        onStartNextSector={startNextSector}
      />
    );
  }

  return (
    <div className="absolute inset-0 pointer-events-none z-10">
      <div inert={showSettings}>
        <TopBar
          lives={gameState.lives}
          money={gameState.money}
          wave={gameState.wave}
          waveState={waveState}
          onOpenSettings={openSettings}
          onTogglePause={togglePause}
          location={
            gameState.gameMode === 'ROGUELITE'
              ? `PHASE ${gameState.roguePhase}`
              : gameState.currentMapIndex < 0
                ? 'CUSTOM MAP'
                : `SECTOR ${gameState.currentMapIndex + 1}`
          }
          seed={gameState.gameMode === 'ROGUELITE' ? gameState.customMapSeed : null}
          onSkipWave={skipWave}
          gameSpeed={gameSpeed}
          onSetGameSpeed={setGameSpeed}
        />

        <KillStreakAnnouncer />

        {!selectedTowerEntity ? (
          <BuildMenu
            selectedTower={selectedTower}
            onSelectTower={setSelectedTower}
            money={gameState.money}
            upgrades={gameState.upgrades}
          />
        ) : null}

        {selectedTowerEntity ? (
          <UpgradeInspector
            selectedTowerEntity={selectedTowerEntity}
            upgrades={gameState.upgrades}
            money={gameState.money}
            onClose={() => setSelectedEntityId(null)}
            onUpgrade={upgradeTower}
            onTargetingMode={setTowerTargetingMode}
            onSell={sellTower}
            shortcutsEnabled={!showSettings}
          />
        ) : null}
      </div>
      <SettingsModal
        open={showSettings}
        onClose={closeSettings}
        restoreFocusTo={previousModalFocus.current}
      />
    </div>
  );
};

export default UI;
