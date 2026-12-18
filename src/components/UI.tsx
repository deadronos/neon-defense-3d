import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';

import { TOWER_CONFIGS } from '../game/config/towerConfigs';
import { DEFAULT_RUN_SEED } from '../game/engine/rng';
import { MAX_LIVES } from '../game/engine/uiReducer';
import { getWavePreview } from '../game/engine/waveDirector';
import { useGameUi } from '../game/gameContexts';
import { getDailyChallenge } from '../game/maps/challenges';
import type { DailyChallenge, SectorOption } from '../game/maps/challenges';
import { getMetaBonuses } from '../game/metaProgression';
import { resolveActiveMap } from '../game/runtimeSync';
import { TowerType } from '../types';

import { ResearchLabModal } from './ResearchLabModal';
import { TechTreeModal } from './TechTreeModal';
import { BreachBanner } from './ui/BreachBanner';
import { BuildMenu } from './ui/BuildMenu';
import { GameOverScreen } from './ui/GameOverScreen';
import { IdleScreen } from './ui/IdleScreen';
import { KillStreakAnnouncer } from './ui/KillStreakAnnouncer';
import { MapEditorModal } from './ui/MapEditorModal';
import { SectorSelectModal } from './ui/SectorSelectModal';
import { SettingsModal } from './ui/SettingsModal';
import { TopBar } from './ui/TopBar';
import { UpgradeInspector } from './ui/UpgradeInspector';
import { useGameShortcut } from './ui/useGameShortcut';
import { WaveIncomeBanner } from './ui/WaveIncomeBanner';
import { VictoryPopup } from './VictoryPopup';

interface MenuOverlayProps {
  victory: boolean;
  showTechTree: boolean;
  showMapEditor: boolean;
  showResearchLab: boolean;
  showSectorSelect: boolean;
  currentMapIndex: number;
  runSeed: string;
  shards: number;
  restoreFocusTo: Element | null;
  onStart: () => void;
  onStartRoguelite: (seed: string) => void;
  onOpenTechTree: () => void;
  onCloseTechTree: () => void;
  onOpenMapEditor: () => void;
  onCloseMapEditor: () => void;
  onOpenSectorSelect: () => void;
  onCloseSectorSelect: () => void;
  onSelectDaily: (challenge: DailyChallenge) => void;
  onSelectSector: (option: SectorOption) => void;
  onStartDailyChallenge: () => void;
  onPlayCustomMap: (layout: number[][]) => void;
  onOpenResearchLab: () => void;
  onCloseResearchLab: () => void;
  onStartNextSector: () => void;
}

const MenuOverlay = ({
  victory,
  showTechTree,
  showMapEditor,
  showResearchLab,
  showSectorSelect,
  currentMapIndex,
  runSeed,
  shards,
  restoreFocusTo,
  onStart,
  onStartRoguelite,
  onOpenTechTree,
  onCloseTechTree,
  onOpenMapEditor,
  onCloseMapEditor,
  onOpenSectorSelect,
  onCloseSectorSelect,
  onSelectDaily,
  onSelectSector,
  onStartDailyChallenge,
  onPlayCustomMap,
  onOpenResearchLab,
  onCloseResearchLab,
  onStartNextSector,
}: MenuOverlayProps) => (
  <>
    <div inert={showTechTree || showMapEditor || showResearchLab || showSectorSelect}>
      {victory ? (
        <VictoryPopup onOpenTechTree={onOpenTechTree} />
      ) : (
        <IdleScreen
          onStart={onStart}
          onOpenTechTree={onOpenTechTree}
          onOpenMapEditor={onOpenMapEditor}
          onOpenResearchLab={onOpenResearchLab}
          onOpenSectorSelect={onOpenSectorSelect}
          onStartDailyChallenge={onStartDailyChallenge}
          shards={shards}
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
    {showSectorSelect && (
      <SectorSelectModal
        sectorIndex={Math.max(0, currentMapIndex)}
        seed={runSeed}
        onClose={onCloseSectorSelect}
        onSelectDaily={onSelectDaily}
        onSelectSector={onSelectSector}
        restoreFocusTo={restoreFocusTo}
      />
    )}
    {showResearchLab && (
      <ResearchLabModal onClose={onCloseResearchLab} restoreFocusTo={restoreFocusTo} />
    )}
  </>
);

interface GameOverOverlayProps {
  wave: number;
  shardsEarned?: number;
  totalShards?: number;
  showResearchLab: boolean;
  restoreFocusTo: Element | null;
  onOpenResearchLab: () => void;
  onCloseResearchLab: () => void;
  onReset: () => void;
}

const GameOverOverlay = ({
  wave,
  shardsEarned,
  totalShards,
  showResearchLab,
  restoreFocusTo,
  onOpenResearchLab,
  onCloseResearchLab,
  onReset,
}: GameOverOverlayProps) => (
  <>
    <div inert={showResearchLab}>
      <GameOverScreen
        wave={wave}
        shardsEarned={shardsEarned}
        totalShards={totalShards}
        onOpenResearchLab={onOpenResearchLab}
        onReset={onReset}
      />
    </div>
    {showResearchLab && (
      <ResearchLabModal onClose={onCloseResearchLab} restoreFocusTo={restoreFocusTo} />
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
    startChallenge,
  } = useGameUi();

  const [showTechTree, setShowTechTree] = useState(false);
  const [showMapEditor, setShowMapEditor] = useState(false);
  const [showResearchLab, setShowResearchLab] = useState(false);
  const [showSectorSelect, setShowSectorSelect] = useState(false);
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
  const openResearchLab = () => {
    previousModalFocus.current = document.activeElement;
    setShowResearchLab(true);
  };
  const openSectorSelect = () => {
    previousModalFocus.current = document.activeElement;
    setShowSectorSelect(true);
  };
  const closeSettings = () => setSettingsSpeed(null);
  const closeTechTree = () => setShowTechTree(false);
  const closeMapEditor = () => setShowMapEditor(false);
  const closeResearchLab = () => setShowResearchLab(false);
  const closeSectorSelect = () => setShowSectorSelect(false);
  const playCustomMap = (layout: number[][]) => {
    setShowMapEditor(false);
    startCustomMap(layout);
  };
  const launchDaily = (challenge: DailyChallenge) => {
    setShowSectorSelect(false);
    if (startChallenge) {
      startChallenge({
        challengeId: challenge.id,
        seed: challenge.seed,
        layout: challenge.map.layout,
        modifiers: challenge.modifiers,
        tileModifiers: challenge.map.modifiers,
        themeId: challenge.map.themeId,
      });
    } else {
      startCustomMap(challenge.map.layout, {
        modifiers: challenge.map.modifiers,
        themeId: challenge.map.themeId,
      });
    }
  };
  const launchDailyFromIdle = () => launchDaily(getDailyChallenge());
  const launchSectorOption = (option: SectorOption) => {
    setShowSectorSelect(false);
    if (startChallenge) {
      startChallenge({
        challengeId: option.id,
        seed: option.seed,
        layout: option.map.layout,
        modifiers: option.modifiers,
        tileModifiers: option.map.modifiers,
        themeId: option.map.themeId,
      });
    } else {
      startCustomMap(option.map.layout, {
        modifiers: option.map.modifiers,
        themeId: option.map.themeId,
      });
    }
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
    else if (showResearchLab) closeResearchLab();
    else if (showTechTree) closeTechTree();
    else if (showMapEditor) closeMapEditor();
    else if (showSectorSelect) closeSectorSelect();
    else if (selectedTowerEntity) setSelectedEntityId(null);
    else if (selectedTower) setSelectedTower(null);
  };

  useGameShortcut((event) => {
    if (event.key === 'Escape') {
      dismiss();
      return;
    }
    if (gameState.gameStatus !== 'playing' || showSettings || showTechTree || showResearchLab)
      return;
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
    setShowResearchLab(false);
    setShowSectorSelect(false);
    setSettingsSpeed(null);
  }, [gameState.gameStatus]);

  const metaUpgrades = gameState.metaProgression?.upgrades;
  const maxLives = MAX_LIVES + getMetaBonuses(metaUpgrades).maxLives;
  const roguePhase = gameState.gameMode === 'ROGUELITE' ? gameState.roguePhase : 1;
  const fallbackPreviewWave = waveState ? waveState.wave + 1 : gameState.wave;
  const runSeed = gameState.runSeed ?? DEFAULT_RUN_SEED;
  const nextWavePreview = useMemo(
    () => waveState?.nextWavePreview ?? getWavePreview(fallbackPreviewWave, roguePhase, runSeed),
    [waveState?.nextWavePreview, fallbackPreviewWave, roguePhase, runSeed],
  );

  if (gameState.gameStatus === 'gameover') {
    return (
      <GameOverOverlay
        wave={gameState.wave}
        shardsEarned={gameState.lastRunShardsAwarded}
        totalShards={gameState.metaProgression?.shards}
        showResearchLab={showResearchLab}
        restoreFocusTo={previousModalFocus.current}
        onOpenResearchLab={openResearchLab}
        onCloseResearchLab={closeResearchLab}
        onReset={resetGame}
      />
    );
  }

  const victory = gameState.gameStatus === 'victory';
  if (victory || gameState.gameStatus === 'idle') {
    return (
      <MenuOverlay
        victory={victory}
        showTechTree={showTechTree}
        showMapEditor={showMapEditor}
        showResearchLab={showResearchLab}
        showSectorSelect={showSectorSelect}
        currentMapIndex={gameState.currentMapIndex}
        runSeed={runSeed}
        shards={gameState.metaProgression?.shards ?? 0}
        restoreFocusTo={previousModalFocus.current}
        onStart={startGame}
        onStartRoguelite={startRogueliteRun}
        onOpenTechTree={openTechTree}
        onCloseTechTree={closeTechTree}
        onOpenMapEditor={openMapEditor}
        onCloseMapEditor={closeMapEditor}
        onOpenSectorSelect={openSectorSelect}
        onCloseSectorSelect={closeSectorSelect}
        onSelectDaily={launchDaily}
        onSelectSector={launchSectorOption}
        onStartDailyChallenge={launchDailyFromIdle}
        onPlayCustomMap={playCustomMap}
        onOpenResearchLab={openResearchLab}
        onCloseResearchLab={closeResearchLab}
        onStartNextSector={startNextSector}
      />
    );
  }

  return (
    <div className="absolute inset-0 pointer-events-none z-10">
      <div inert={showSettings}>
        <TopBar
          lives={gameState.lives}
          maxLives={maxLives}
          money={gameState.money}
          lastWaveIncome={gameState.lastWaveIncome}
          wave={gameState.wave}
          waveState={waveState}
          nextWavePreview={nextWavePreview}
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

        <BreachBanner />

        <WaveIncomeBanner />

        <KillStreakAnnouncer />

        {!selectedTowerEntity ? (
          <BuildMenu
            selectedTower={selectedTower}
            onSelectTower={setSelectedTower}
            money={gameState.money}
            upgrades={gameState.upgrades}
            metaUpgrades={metaUpgrades}
          />
        ) : null}

        {selectedTowerEntity ? (
          <UpgradeInspector
            selectedTowerEntity={selectedTowerEntity}
            upgrades={gameState.upgrades}
            metaUpgrades={metaUpgrades}
            tileModifiers={
              resolveActiveMap({
                currentMapIndex: gameState.currentMapIndex,
                customMapLayout: gameState.customMapLayout,
              }).modifiers
            }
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
