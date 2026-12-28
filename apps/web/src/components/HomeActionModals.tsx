import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { Color } from '@xq/core';
import { AiSetupFields } from '../pages/AiGame';
import { LobbyContent } from '../pages/Lobby';
import { PuzzleGrid } from '../pages/Puzzles';
import { RecordsContent } from '../pages/Records';
import { ProfileContent } from '../pages/Profile';
import { useAccountAuth } from './AccountSections';
import { BoardEditor } from './BoardEditor';
import { PUZZLES } from '../lib/puzzles';
import { initialEditorState, parseEditorFen } from '../lib/customPosition';

function HomeModalShell({
  title,
  subtitle,
  headerRight,
  modalClassName,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  headerRight?: ReactNode;
  modalClassName: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-mask settings-modal-mask"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div className={`modal settings-modal home-action-modal ${modalClassName}`} onClick={(event) => event.stopPropagation()}>
        <div className="settings-modal-head home-action-modal-head">
          <h2 id={titleId}>
            {title}
            {subtitle && <small className="home-action-modal-sub">{subtitle}</small>}
          </h2>
          <div className="home-action-modal-head-right">
            {headerRight}
            <button type="button" className="settings-close-btn" aria-label={`关闭${title}`} onClick={onClose}>
              <X size={20} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="home-action-modal-body">{children}</div>
      </div>
    </div>
  );
}

/** 首页「人机对战」弹窗：选定难度与执子后携带参数进入 /ai 直接开局 */
export function AiSetupModal({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const [level, setLevel] = useState(() => Number(localStorage.getItem('xq.aiLevel') ?? 3));
  const [side, setSide] = useState<Color | 'random'>('r');

  return (
    <HomeModalShell title="人机对战" modalClassName="ai-setup-modal" onClose={onClose}>
      <div className="ai-modal-inner">
        <AiSetupFields level={level} side={side} onLevelChange={setLevel} onSideChange={setSide} />
        <div className="ai-modal-actions">
          <button
            type="button"
            className="primary primary-full"
            onClick={() => {
              localStorage.setItem('xq.aiLevel', String(level));
              onClose();
              nav('/ai', { state: { levelId: level, side } });
            }}
          >
            开始对局
          </button>
        </div>
      </div>
    </HomeModalShell>
  );
}

/** 首页「在线对局」弹窗：复用大厅核心逻辑，关闭时自动清理未完成的匹配 */
export function LobbyModal({ onClose }: { onClose: () => void }) {
  return (
    <HomeModalShell title="在线对局" modalClassName="lobby-setup-modal" onClose={onClose}>
      <LobbyContent compact />
    </HomeModalShell>
  );
}

/** 首页「残局闯关」弹窗：8 行 × 5 列清晰展示 40 关，加大两侧与底部留白 */
export function PuzzlesModal({ solved, onClose }: { solved: Set<number>; onClose: () => void }) {
  return (
    <HomeModalShell
      title="残局闯关"
      subtitle={`已通关 ${solved.size} / ${PUZZLES.length} 关`}
      modalClassName="puzzles-setup-modal"
      onClose={onClose}
    >
      <PuzzleGrid solved={solved} className="puzzle-grid-compact" onPick={onClose} />
    </HomeModalShell>
  );
}

/** 首页「编辑棋盘」弹窗：摆盘完成后携带 startFen 进入 /custom 开始残局破解 */
export function CustomEditorModal({ initialFen, onClose }: { initialFen?: string | null; onClose: () => void }) {
  const nav = useNavigate();
  const [editorState, setEditorState] = useState<{ board: Int8Array; turn: Color }>(() => {
    if (initialFen) {
      try {
        return parseEditorFen(initialFen);
      } catch {
        // 非法 FEN 时回退到初始摆盘
      }
    }
    return initialEditorState();
  });

  return (
    <HomeModalShell title="编辑棋盘" modalClassName="custom-setup-modal" onClose={onClose}>
      <BoardEditor
        board={editorState.board}
        turn={editorState.turn}
        onChange={(board, turn) => setEditorState({ board, turn })}
        onStart={(fen) => {
          onClose();
          nav('/custom', { state: { startFen: fen } });
        }}
      />
    </HomeModalShell>
  );
}

/** 首页「棋谱复盘」弹窗：本机棋谱列表与 PGN 导入 */
export function RecordsModal({ onClose }: { onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <HomeModalShell
      title="棋谱"
      headerRight={
        <button type="button" className="records-import-btn" onClick={() => fileRef.current?.click()}>
          导入 PGN
        </button>
      }
      modalClassName="records-setup-modal"
      onClose={onClose}
    >
      <RecordsContent fileRef={fileRef} onPick={onClose} />
    </HomeModalShell>
  );
}

/** 首页「个人信息」弹窗：未登录态与人机/在线同宽居中，已登录态展示账号安全与最近对局 */
export function ProfileModal({ onClose }: { onClose: () => void }) {
  const { registered } = useAccountAuth();

  return (
    <HomeModalShell
      title="个人信息"
      modalClassName={registered ? 'profile-setup-modal' : 'profile-setup-modal profile-login-modal'}
      onClose={onClose}
    >
      <ProfileContent onPick={onClose} />
    </HomeModalShell>
  );
}
