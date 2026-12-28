import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CircleAlert, Lightbulb, Undo2 } from 'lucide-react';
import { Color, opposite } from '@xq/core';
import { LEVELS, Level } from '@xq/engine';
import { Board, MOVE_ANIMATION_MS } from '../components/Board';
import { MoveList } from '../components/MoveList';
import { MoreMenu } from '../components/MoreMenu';
import { PageHeader } from '../components/PageHeader';
import { SelectPicker } from '../components/TimeControlPicker';
import { AppFooter } from '../components/AppFooter';
import { PlayerBar } from '../components/PlayerBar';
import { ResultDialog } from '../components/ResultDialog';
import { EngineStatus, useEngineReady } from '../components/EngineLoader';
import { getEngine } from '../lib/engine';
import { useGame } from '../lib/useGame';
import { saveLocalRecord } from '../lib/saveRecord';
import { exportPgn } from '../lib/exportPgn';
import { useMyAvatar } from '../lib/avatar';
import { newId } from '../lib/db';
import { sound } from '../lib/sound';

interface Setup {
  level: Level;
  side: Color;
}

interface AiRouteState {
  levelId?: number;
  side?: Color | 'random';
}

function resolveSetup(levelId: number, side: Color | 'random'): Setup {
  return {
    level: LEVELS.find((l) => l.id === levelId) ?? LEVELS[2]!,
    side: side === 'random' ? (Math.random() < 0.5 ? 'r' : 'b') : side,
  };
}

/** 复用的「难度 / 执子」选择表单（供独立 /ai 页面与首页弹窗共同使用） */
export function AiSetupFields({
  level,
  side,
  onLevelChange,
  onSideChange,
}: {
  level: number;
  side: Color | 'random';
  onLevelChange: (level: number) => void;
  onSideChange: (side: Color | 'random') => void;
}) {
  return (
    <div className="ai-setup-fields">
      <div className="ai-setup-row">
        <span className="ai-setup-label">难度</span>
        <SelectPicker
          value={String(level)}
          options={LEVELS.map((l) => ({
            value: String(l.id),
            label: `${l.name} · ${l.desc}`,
            content: (
              <>
                <strong>{l.name}</strong>
                <span className="muted ai-level-desc"> · {l.desc}</span>
              </>
            ),
          }))}
          onChange={(val) => onLevelChange(Number(val))}
          ariaLabel="选择难度"
          menuLabel="难度"
        />
      </div>
      <div className="ai-setup-row">
        <span className="ai-setup-label">执子</span>
        <SelectPicker
          value={side}
          options={[
            { value: 'r', label: '执红先走', content: <strong>执红先走</strong> },
            { value: 'b', label: '执黑后走', content: <strong>执黑后走</strong> },
            { value: 'random', label: '随机', content: <strong>随机</strong> },
          ]}
          onChange={onSideChange}
          ariaLabel="选择执子"
          menuLabel="执子"
        />
      </div>
    </div>
  );
}

export function AiGame() {
  const engine = useEngineReady();
  const location = useLocation();
  const nav = useNavigate();
  const routeState = (location.state as AiRouteState | null) ?? null;
  const [setup, setSetup] = useState<Setup | null>(null);
  const [pendingSetup, setPendingSetup] = useState<Setup | null>(() => {
    if (routeState?.levelId != null && routeState?.side != null) {
      return resolveSetup(routeState.levelId, routeState.side);
    }
    return null;
  });
  const [startProgress, setStartProgress] = useState(0);
  const [level, setLevel] = useState(() => routeState?.levelId ?? Number(localStorage.getItem('xq.aiLevel') ?? 3));
  const [side, setSide] = useState<Color | 'random'>(() => routeState?.side ?? 'r');

  useEffect(() => {
    if (routeState?.levelId != null && routeState?.side != null) {
      nav(location.pathname, { replace: true, state: null });
    }
    // 仅在首次挂载时消费首页弹窗传来的开局参数
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!pendingSetup) return;
    const started = performance.now();
    let frame = 0;
    const advance = (now: number) => {
      const progress = Math.min(1, (now - started) / 1400);
      setStartProgress(progress);
      if (progress < 1) frame = requestAnimationFrame(advance);
      else {
        setSetup(pendingSetup);
        setPendingSetup(null);
      }
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [pendingSetup]);

  if (!engine.ready) return <EngineStatus {...engine} fullPage />;
  if (pendingSetup) return <EngineStatus ready={false} error={null} progress={startProgress} downloading={false} fullPage />;

  if (!setup) {
    return (
      <div className="page page-with-footer">
        <div className="card">
          <PageHeader title="人机对战" plain />
          <AiSetupFields level={level} side={side} onLevelChange={setLevel} onSideChange={setSide} />
          <div style={{ marginTop: 16 }}>
            <button
              className="primary primary-lg"
              onClick={() => {
                localStorage.setItem('xq.aiLevel', String(level));
                setStartProgress(0);
                setPendingSetup(resolveSetup(level, side));
              }}
            >
              开始对局
            </button>
          </div>
        </div>
        <AppFooter />
      </div>
    );
  }
  return <AiBoard setup={setup} onExit={() => nav('/', { state: { openModal: 'ai' } })} />;
}

function AiBoard({ setup, onExit }: { setup: Setup; onExit: () => void }) {
  const nav = useNavigate();
  const { game, version, move, undo, reset, refresh } = useGame();
  const myAvatar = useMyAvatar();
  const me = setup.side;
  const ai = opposite(me);
  const [thinking, setThinking] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [hintsLeft, setHintsLeft] = useState(3);
  const [undosLeft, setUndosLeft] = useState(3);
  const [hintBusy, setHintBusy] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMoves, setSavedMoves] = useState<string | null>(null);
  const recordId = useRef(newId());
  // 悔棋或重开后丢弃旧的搜索结果
  const epoch = useRef(0);
  const hintEpoch = useRef(0);
  const saved = useRef(false);

  useEffect(() => {
    void getEngine().newGame();
  }, []);

  // 轮到 AI 时搜索
  useEffect(() => {
    if (game.over || game.turn !== ai) return;
    const my = ++epoch.current;
    setError(null);
    setThinking(true);
    const t0 = Date.now();
    const minDelay = game.history.at(-1)?.color === me ? MOVE_ANIMATION_MS + 300 : 400;
    getEngine()
      .bestMove(game.startFen, game.moves(), setup.level)
      .then(async (mv) => {
        const wait = minDelay - (Date.now() - t0);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        if (my !== epoch.current) return;
        if (!mv || !move(mv)) setError(`引擎给出无效着法：${mv}`);
      })
      .catch((e: Error) => my === epoch.current && setError(e.message))
      .finally(() => my === epoch.current && setThinking(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  useEffect(() => {
    if (game.result && !saved.current) {
      saved.current = true;
      const timer = setTimeout(() => setShowResult(true), game.result?.reason === 'checkmate' ? MOVE_ANIMATION_MS : 0);
      if (game.result.reason !== 'checkmate') {
        if (game.result.winner === me) sound.win();
        else if (game.result.winner === ai) sound.lose();
      }
      const names = { r: me === 'r' ? '我' : `电脑·${setup.level.name}`, b: me === 'b' ? '我' : `电脑·${setup.level.name}` };
      void saveLocalRecord(game, 'ai', names.r, names.b, `人机对战（${setup.level.name}）`, recordId.current, me);
      return () => clearTimeout(timer);
    }
  }, [game.result, game, me, ai, setup.level.name]);

  const takeBack = () => {
    if (undosLeft === 0 || game.history.length === 0 || (game.history.length === 1 && ai === 'r')) return;
    epoch.current++;
    hintEpoch.current++;
    setError(null);
    setThinking(false);
    setHint(null);
    // 撤回到上一次轮到我走的局面
    const n = game.turn === me ? 2 : 1;
    undo(Math.min(n, game.history.length));
    setUndosLeft((count) => count - 1);
    saved.current = false;
  };

  const askHint = async () => {
    if (hintBusy || hintsLeft === 0) return;
    const request = ++hintEpoch.current;
    setError(null);
    setHintBusy(true);
    setHint(null);
    try {
      const r = await getEngine().analyze(game.startFen, game.moves(), { depth: 12 });
      if (request === hintEpoch.current && r.bestmove) {
        setHint(r.bestmove);
        setHintsLeft((n) => n - 1);
      }
    } catch (e) {
      if (request === hintEpoch.current) setError((e as Error).message);
    } finally {
      if (request === hintEpoch.current) setHintBusy(false);
    }
  };

  const resign = () => {
    if (!confirm('确定认输吗？')) return;
    epoch.current++;
    hintEpoch.current++;
    setThinking(false);
    game.finish({ winner: ai, reason: 'resign' });
    refresh();
  };

  const restart = () => {
    epoch.current++;
    hintEpoch.current++;
    saved.current = false;
    setError(null);
    setThinking(false);
    setHint(null);
    setHintBusy(false);
    setHintsLeft(3);
    setUndosLeft(3);
    recordId.current = newId();
    setSavedMoves(null);
    setShowResult(false);
    reset();
    void getEngine().newGame();
  };

  const top = opposite(me);
  const moveSignature = game.moves().join(' ');
  const saveRecord = async () => {
    try {
      const names = { r: me === 'r' ? '我' : `电脑·${setup.level.name}`, b: me === 'b' ? '我' : `电脑·${setup.level.name}` };
      await exportPgn(game, `人机对战（${setup.level.name}）`, names.r, names.b);
      await saveLocalRecord(game, 'ai', names.r, names.b, `人机对战（${setup.level.name}）`, recordId.current, me);
      setSavedMoves(moveSignature);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError(`导出棋谱失败：${(e as Error).message}`);
    }
  };

  return (
    <div className="page game-page play-page ai-game">
      <PageHeader title={`人机对战 · ${setup.level.name}`} />
      <div className="game-layout">
        <div className="board-wrap">
          <Board
            pos={game.pos}
            movable={!game.over && game.turn === me && !thinking ? me : null}
            flipped={me === 'b'}
            lastMove={game.lastMove()}
            hint={hint}
            onMove={(u) => {
              hintEpoch.current++;
              setHint(null);
              setHintBusy(false);
              move(u);
            }}
          />
        </div>
        <aside className="side">
          <PlayerBar color={top} name={setup.level.name} active={!game.over && game.turn === top} />
          {error && (
            <div className="error-notice" role="alert">
              <CircleAlert size={16} strokeWidth={2} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <MoveList history={game.history} />
          <div className="actions ai-actions">
            <button className="hint-button" onClick={askHint} disabled={game.over || game.turn !== me || thinking || hintBusy || hintsLeft === 0}>
              <Lightbulb size={18} aria-hidden="true" />提示 <span className="action-count" aria-label={`剩余 ${hintsLeft} 次`}>{hintsLeft}</span>
            </button>
            <button className="icon-label-button undo-button" onClick={takeBack} disabled={undosLeft === 0 || game.history.length === 0 || (game.history.length === 1 && ai === 'r')}>
              <Undo2 size={18} aria-hidden="true" />悔棋 <span className="action-count" aria-label={`剩余 ${undosLeft} 次`}>{undosLeft}</span>
            </button>
            <MoreMenu>
              <button onClick={() => void saveRecord()} disabled={game.history.length === 0}>
                {savedMoves === moveSignature ? '棋谱已导出' : '导出棋谱'}
              </button>
              <button onClick={resign} disabled={game.over}>认输</button>
              <button onClick={onExit}>重新开始</button>
            </MoreMenu>
          </div>
          <PlayerBar color={me} name="我" avatar={myAvatar} active={!game.over && game.turn === me} />
        </aside>
      </div>
      {showResult && game.result && (
        <ResultDialog
          result={game.result}
          me={me}
          onClose={() => setShowResult(false)}
          matchupActions={{
            red: me === 'r' ? '我' : `电脑·${setup.level.name}`,
            black: me === 'b' ? '我' : `电脑·${setup.level.name}`,
            redAvatar: me === 'r' ? myAvatar : null,
            blackAvatar: me === 'b' ? myAvatar : null,
            onRematch: restart,
            onReplay: () => {
              const red = me === 'r' ? '我' : `电脑·${setup.level.name}`;
              const black = me === 'b' ? '我' : `电脑·${setup.level.name}`;
              void saveLocalRecord(game, 'ai', red, black, `人机对战（${setup.level.name}）`, recordId.current, me)
                .then(() => nav(`/replay/local/${recordId.current}`))
                .catch((e: Error) => setError(`打开复盘失败：${e.message}`));
            },
          }}
          actions={<button className="primary" onClick={restart}>再来一局</button>}
        />
      )}
    </div>
  );
}
