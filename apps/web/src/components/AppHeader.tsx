import { Link } from 'react-router-dom';
import { BISHOP } from '@xq/core';
import { PieceIcon } from './Board';
import { TopMenuButton } from './SettingsModal';

/** 全站常驻顶部导航栏：左侧缩小版 Logo（点击返回首页），右侧三横线菜单 */
export function AppHeader() {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <Link to="/" className="logo" aria-label="返回文哥象棋首页">
          <PieceIcon color="r" type={BISHOP} theme="gem" className="logo-piece" label="玛瑙红相棋子" />
          <span className="brand-name app-header-brand">文哥象棋</span>
        </Link>
        <TopMenuButton />
      </div>
    </header>
  );
}
