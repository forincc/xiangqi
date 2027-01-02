import { useEffect, useState } from 'react';
import { Bot, Flag, History, Lightbulb, Swords, UserRound } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AppFooter } from '../components/AppFooter';
import {
  AiSetupModal,
  CustomEditorModal,
  LobbyModal,
  ProfileModal,
  PuzzlesModal,
  RecordsModal,
} from '../components/HomeActionModals';
import { PUZZLES, loadSolvedPuzzles } from '../lib/puzzles';
import homeBgImage from '../assets/home-bg.jpg';

type HomeModalKey = 'ai' | 'lobby' | 'puzzles' | 'custom' | 'records' | 'profile';

interface HomeRouteState {
  openModal?: HomeModalKey;
  editorFen?: string;
}

export function Home() {
  const location = useLocation();
  const nav = useNavigate();
  const routeState = (location.state as HomeRouteState | null) ?? null;
  const routeModal = routeState?.openModal ?? null;
  const solved = loadSolvedPuzzles();
  const solvedCount = solved.size;
  const [openModal, setOpenModal] = useState<HomeModalKey | null>(() => routeModal);
  const [editorFen, setEditorFen] = useState<string | null>(() => routeState?.editorFen ?? null);

  useEffect(() => {
    if (routeModal) {
      nav('/', { replace: true, state: null });
    }
    // 仅在首次挂载时消费一次性弹窗打开状态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const entries = [
    { key: 'ai', title: '人机对战', desc: '六档难度，离线可用', Icon: Bot, modal: 'ai' as const },
    { key: 'lobby', title: '在线对局', desc: '随机匹配 · 好友房间', Icon: Swords, modal: 'lobby' as const },
    { key: 'puzzles', title: '残局闯关', desc: solvedCount > 0 ? `已通关 ${solvedCount} / ${PUZZLES.length} 关` : `精选杀棋 · 共 ${PUZZLES.length} 关`, Icon: Flag, modal: 'puzzles' as const },
    { key: 'custom', title: '残局破解', desc: 'AI破解自定义残局', Icon: Lightbulb, modal: 'custom' as const },
    { key: 'records', title: '棋谱复盘', desc: '回看对局 · 引擎分析', Icon: History, modal: 'records' as const },
    { key: 'profile', title: '个人信息', desc: '账号 · 等级分 · 战绩', Icon: UserRound, modal: 'profile' as const },
  ];

  return (
    <div className="page home page-with-footer">
      <div className="home-bg-layer" aria-hidden="true">
        <div className="home-bg-image" style={{ backgroundImage: `url(${homeBgImage})` }} />
      </div>
      <nav className="home-grid">
        {entries.map((entry) => (
          <button
            key={entry.key}
            type="button"
            className="home-card home-card-btn"
            onClick={() => {
              if (entry.modal === 'custom') setEditorFen(null);
              setOpenModal(entry.modal);
            }}
          >
            <span className="home-card-icon" aria-hidden="true">
              <entry.Icon size={22} strokeWidth={1.9} />
            </span>
            <span className="home-card-body">
              <strong>{entry.title}</strong>
              <span className="home-card-desc">{entry.desc}</span>
            </span>
            <span className="home-card-chevron" aria-hidden="true">›</span>
          </button>
        ))}
      </nav>
      <AppFooter />
      {openModal === 'ai' && <AiSetupModal onClose={() => setOpenModal(null)} />}
      {openModal === 'lobby' && <LobbyModal onClose={() => setOpenModal(null)} />}
      {openModal === 'puzzles' && <PuzzlesModal solved={solved} onClose={() => setOpenModal(null)} />}
      {openModal === 'custom' && <CustomEditorModal initialFen={editorFen} onClose={() => setOpenModal(null)} />}
      {openModal === 'records' && <RecordsModal onClose={() => setOpenModal(null)} />}
      {openModal === 'profile' && <ProfileModal onClose={() => setOpenModal(null)} />}
    </div>
  );
}
