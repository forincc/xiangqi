import { useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { Menu, X } from 'lucide-react';
import { KING, PAWN, ROOK } from '@xq/core';
import { PieceArtwork, PieceHighlightGradient } from './Board';
import { AccountSections, DefaultUserIcon, useAccountAuth } from './AccountSections';
import { useBoardTheme, type BoardSurface } from '../lib/boardTheme';
import { VOICE_PACKS, setSoundEnabled, setVoicePack, soundEnabled, voicePack, type VoicePack } from '../lib/sound';

type ModalPanel = 'account' | 'settings' | null;

interface SettingsModalState {
  panel: ModalPanel;
  openAccount(): void;
  openSettings(): void;
  closeModal(): void;
}

export const useSettingsModal = create<SettingsModalState>((set) => ({
  panel: null,
  openAccount: () => set({ panel: 'account' }),
  openSettings: () => set({ panel: 'settings' }),
  closeModal: () => set({ panel: null }),
}));

/** 复用 StarMath 项目的齿轮设置图标 */
export function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M 9.42 4.84 Q 9.75 4.70 9.82 4.35 L 10.25 2.23 Q 10.32 1.90 10.66 1.90 L 13.34 1.90 Q 13.68 1.90 13.75 2.23 L 14.18 4.35 Q 14.25 4.70 14.58 4.84 L 15.24 5.11 Q 15.57 5.25 15.87 5.05 L 17.67 3.86 Q 17.95 3.67 18.19 3.91 L 20.09 5.81 Q 20.33 6.05 20.14 6.33 L 18.95 8.13 Q 18.75 8.43 18.89 8.76 L 19.16 9.42 Q 19.30 9.75 19.65 9.82 L 21.77 10.25 Q 22.10 10.32 22.10 10.66 L 22.10 13.34 Q 22.10 13.68 21.77 13.75 L 19.65 14.18 Q 19.30 14.25 19.16 14.58 L 18.89 15.24 Q 18.75 15.57 18.95 15.87 L 20.14 17.67 Q 20.33 17.95 20.09 18.19 L 18.19 20.09 Q 17.95 20.33 17.67 20.14 L 15.87 18.95 Q 15.57 18.75 15.24 18.89 L 14.58 19.16 Q 14.25 19.30 14.18 19.65 L 13.75 21.77 Q 13.68 22.10 13.34 22.10 L 10.66 22.10 Q 10.32 22.10 10.25 21.77 L 9.82 19.65 Q 9.75 19.30 9.42 19.16 L 8.76 18.89 Q 8.43 18.75 8.13 18.95 L 6.33 20.14 Q 6.05 20.33 5.81 20.09 L 3.91 18.19 Q 3.67 17.95 3.86 17.67 L 5.05 15.87 Q 5.25 15.57 5.11 15.24 L 4.84 14.58 Q 4.70 14.25 4.35 14.18 L 2.23 13.75 Q 1.90 13.68 1.90 13.34 L 1.90 10.66 Q 1.90 10.32 2.23 10.25 L 4.35 9.82 Q 4.70 9.75 4.84 9.42 L 5.11 8.76 Q 5.25 8.43 5.05 8.13 L 3.86 6.33 Q 3.67 6.05 3.91 5.81 L 5.81 3.91 Q 6.05 3.67 6.33 3.86 L 8.13 5.05 Q 8.43 5.25 8.76 5.11 Z M 15.80 12.00 A 3.80 3.80 0 1 0 8.20 12.00 A 3.80 3.80 0 1 0 15.80 12.00 Z"
      />
    </svg>
  );
}

/** 与齿轮、人形风格统一的实心小房子图标（方案 ④ 开口门小屋） */
function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M11.3 2.9a1.1 1.1 0 0 1 1.4 0l8.2 7a0.95 0.95 0 0 1-.62 1.67H19v7.23a2.2 2.2 0 0 1-2.2 2.2h-2.55v-5.15a1.25 1.25 0 0 0-1.25-1.25h-2a1.25 1.25 0 0 0-1.25 1.25V21H7.2A2.2 2.2 0 0 1 5 18.8v-7.23H3.72a0.95 0.95 0 0 1-.62-1.67l8.2-7z" />
    </svg>
  );
}

/** 右上角三横线菜单按钮：下拉显示「登录 / 账号安全」「设置」及（非首页时的）「回到首页」 */
export function TopMenuButton({ className = '' }: { className?: string }) {
  const location = useLocation();
  const nav = useNavigate();
  const isSubPage = location.pathname !== '/';
  const hasHomeModule = !isSubPage && Boolean((location.state as { openModal?: string } | null)?.openModal);
  const showHomeItem = isSubPage || hasHomeModule;
  const { user, registered } = useAccountAuth();
  const openAccount = useSettingsModal((state) => state.openAccount);
  const openSettings = useSettingsModal((state) => state.openSettings);
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div ref={rootRef} className={['top-menu', className].filter(Boolean).join(' ')}>
      <button
        type="button"
        className="settings-btn"
        aria-label="菜单"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="菜单"
        onClick={() => setMenuOpen((v) => !v)}
      >
        <Menu size={20} strokeWidth={2} aria-hidden="true" />
      </button>
      {menuOpen && (
        <div className="top-menu-dropdown" role="menu" aria-label="快捷菜单">
          <button
            type="button"
            className="top-menu-item"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              openAccount();
            }}
          >
            {registered && user?.avatar ? (
              <span className="top-menu-avatar" aria-hidden="true">
                <img src={user.avatar} alt="" />
              </span>
            ) : (
              <span className="top-menu-icon" aria-hidden="true">
                <DefaultUserIcon />
              </span>
            )}
            <span>{registered ? '账号安全' : '登录'}</span>
          </button>
          <button
            type="button"
            className="top-menu-item"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              openSettings();
            }}
          >
            <span className="top-menu-icon" aria-hidden="true">
              <SettingsIcon />
            </span>
            <span>设置</span>
          </button>
          {showHomeItem && (
            <button
              type="button"
              className={`top-menu-item${hasHomeModule ? ' top-menu-home-mobile-only' : ''}`}
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                nav('/');
              }}
            >
              <span className="top-menu-icon" aria-hidden="true">
                <HomeIcon />
              </span>
              <span>回到首页</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PreferencesCard() {
  const [sound, setSound] = useState(soundEnabled());
  const [voice, setVoice] = useState<VoicePack>(voicePack());
  const boardTheme = useBoardTheme((state) => state.theme);
  const setBoardTheme = useBoardTheme((state) => state.setTheme);
  const boardSurface = useBoardTheme((state) => state.surface);
  const setBoardSurface = useBoardTheme((state) => state.setSurface);
  const variantPieces = useBoardTheme((state) => state.variantPieces);
  const setVariantPieces = useBoardTheme((state) => state.setVariantPieces);
  const previewGradientId = `${useId().replaceAll(':', '')}-preview-highlight`;

  return (
    <div className="card">
      <div className="form">
        <div>
          <div className="setting-label">象棋样式</div>
          <div className="seg board-theme-options" role="group" aria-label="象棋样式">
            <button type="button" className={boardTheme === 'wood' ? 'on' : ''} aria-pressed={boardTheme === 'wood'} onClick={() => setBoardTheme('wood')}>
              <svg className="board wood theme-piece-preview" viewBox="-29 -29 58 58" aria-hidden="true">
                <defs><PieceHighlightGradient id={`${previewGradientId}-wood`} /></defs>
                <g className="piece-body"><PieceArtwork color="r" type={KING} theme="wood" highlightId={`${previewGradientId}-wood`} variant={variantPieces} /></g>
              </svg>
              <span>木质</span>
            </button>
            <button type="button" className={boardTheme === 'horn' ? 'on' : ''} aria-pressed={boardTheme === 'horn'} onClick={() => setBoardTheme('horn')}>
              <svg className="board horn theme-piece-preview" viewBox="-29 -29 58 58" aria-hidden="true">
                <defs><PieceHighlightGradient id={previewGradientId} /></defs>
                <g className="piece-body"><PieceArtwork color="b" type={KING} theme="horn" highlightId={previewGradientId} variant={variantPieces} /></g>
              </svg>
              <span>牛角</span>
            </button>
            <button type="button" className={boardTheme === 'jade' ? 'on' : ''} aria-pressed={boardTheme === 'jade'} onClick={() => setBoardTheme('jade')}>
              <svg className="board jade theme-piece-preview" viewBox="-29 -29 58 58" aria-hidden="true">
                <g className="piece-body"><PieceArtwork color="r" type={PAWN} theme="jade" highlightId={`${previewGradientId}-jade`} variant={variantPieces} /></g>
              </svg>
              <span>白玉</span>
            </button>
            <button type="button" className={boardTheme === 'gem' ? 'on' : ''} aria-pressed={boardTheme === 'gem'} onClick={() => setBoardTheme('gem')}>
              <svg className="board gem theme-piece-preview" viewBox="-29 -29 58 58" aria-hidden="true">
                <g className="piece-body"><PieceArtwork color="r" type={ROOK} theme="gem" highlightId={`${previewGradientId}-gem`} variant={variantPieces} /></g>
              </svg>
              <span>玛瑙</span>
            </button>
          </div>
        </div>

        <div>
          <div className="setting-label">棋盘样式</div>
          <div className="seg board-theme-options" role="group" aria-label="棋盘样式">
            {([
              { id: 'wood', label: '木纹' },
              { id: 'paper', label: '宣纸' },
              { id: 'walnut', label: '胡桃' },
              { id: 'celadon', label: '青灰' },
            ] as { id: BoardSurface; label: string }[]).map((item) => (
              <button
                key={item.id}
                type="button"
                className={boardSurface === item.id ? 'on' : ''}
                aria-pressed={boardSurface === item.id}
                onClick={() => setBoardSurface(item.id)}
              >
                <svg className={`board surface-${item.id} surface-preview`} viewBox="0 0 44 44" aria-hidden="true">
                  <rect x="0" y="0" width="44" height="44" rx="5" className="board-bg" />
                  <rect x="5" y="5" width="34" height="34" className="board-frame" />
                  <g className="board-lines">
                    <line x1="5" y1="16" x2="39" y2="16" />
                    <line x1="5" y1="28" x2="39" y2="28" />
                    <line x1="16" y1="5" x2="16" y2="39" />
                    <line x1="28" y1="5" x2="28" y2="39" />
                    <line x1="16" y1="16" x2="28" y2="28" />
                    <line x1="28" y1="16" x2="16" y2="28" />
                  </g>
                </svg>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="setting-switches">
          <label className="setting-switch-row">
            <span className="setting-switch-text">
              <span className="setting-switch-title">异体字棋子</span>
              <span className="setting-switch-desc">传统异体字（俥、傌、砲）</span>
            </span>
            <span className="switch-control">
              <input
                type="checkbox"
                role="switch"
                checked={variantPieces}
                onChange={(e) => setVariantPieces(e.target.checked)}
              />
              <span className="switch-track" aria-hidden="true" />
            </span>
          </label>
          <label className="setting-switch-row">
            <span className="setting-switch-text">
              <span className="setting-switch-title">音效</span>
              <span className="setting-switch-desc">走棋、吃子、将军、绝杀等音效</span>
            </span>
            <span className="switch-control">
              <input
                type="checkbox"
                role="switch"
                checked={sound}
                onChange={(e) => { setSound(e.target.checked); setSoundEnabled(e.target.checked); }}
              />
              <span className="switch-track" aria-hidden="true" />
            </span>
          </label>
          <div className="setting-voice-row">
            <div className="setting-switch-title">语音音色</div>
            <div className="seg voice-pack-options" role="group" aria-label="语音音色">
              {VOICE_PACKS.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  className={voice === pack.id ? 'on' : ''}
                  aria-pressed={voice === pack.id}
                  disabled={!sound}
                  onClick={() => {
                    setVoice(pack.id);
                    setVoicePack(pack.id, true);
                  }}
                >
                  {pack.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 全局独立弹窗：分别承载「登录 / 账号安全」与「设置」，游戏中切换不打断对局 */
export function SettingsModal() {
  const panel = useSettingsModal((state) => state.panel);
  const closeModal = useSettingsModal((state) => state.closeModal);
  const { registered } = useAccountAuth();
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>('login');

  useEffect(() => {
    if (!panel) {
      setAuthMode('login');
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [panel, closeModal]);

  if (!panel) return null;

  const isAccount = panel === 'account';
  const authTitle = authMode === 'register' ? '注册' : authMode === 'reset' ? '找回密码' : '登录';
  const title = isAccount ? (registered ? '账号安全' : authTitle) : '设置';

  return (
    <div
      className="modal-mask settings-modal-mask"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={closeModal}
    >
      <div
        className={`modal settings-modal ${isAccount ? 'account-panel' : 'preferences-panel'}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="settings-modal-head">
          <h2>{title}</h2>
          <button type="button" className="settings-close-btn" aria-label={`关闭${title}`} onClick={closeModal}>
            <X size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="settings-modal-body">
          {isAccount ? <AccountSections inModal onAuthModeChange={setAuthMode} /> : <PreferencesCard />}
        </div>
      </div>
    </div>
  );
}
