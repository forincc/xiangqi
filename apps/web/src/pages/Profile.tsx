import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import type { GameSummary } from '@xq/core';
import { AccountSections, useAccountAuth } from '../components/AccountSections';
import { OutcomeBadge, resolveOutcome } from '../components/OutcomeBadge';
import { api } from '../lib/api';

interface GamesPage {
  games: GameSummary[];
  next: number | null;
}

export function ProfileContent({ onPick }: { onPick?: () => void }) {
  const { user, registered } = useAccountAuth();
  const [games, setGames] = useState<GameSummary[]>([]);
  const [nextGamesCursor, setNextGamesCursor] = useState<number | null>(null);
  const [loadingMoreGames, setLoadingMoreGames] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const gamesEpoch = useRef(0);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    const epoch = ++gamesEpoch.current;
    loadingMoreRef.current = false;
    setGames([]);
    setNextGamesCursor(null);
    setLoadingMoreGames(false);
    setLoadMoreError(false);
    if (!registered || !user?.id) return;
    api<GamesPage>(`/api/users/${user.id}/games`).then((r) => {
      if (gamesEpoch.current !== epoch) return;
      setGames(r.games);
      setNextGamesCursor(r.next);
    }, () => {});
    return () => { gamesEpoch.current++; };
  }, [registered, user?.id]);

  const loadMoreGames = async () => {
    if (!registered || !user?.id || nextGamesCursor === null || loadingMoreRef.current) return;
    const epoch = gamesEpoch.current;
    loadingMoreRef.current = true;
    setLoadingMoreGames(true);
    setLoadMoreError(false);
    try {
      const r = await api<GamesPage>(`/api/users/${user.id}/games?before=${nextGamesCursor}`);
      if (gamesEpoch.current !== epoch) return;
      setGames((current) => {
        const seen = new Set(current.map((game) => game.id));
        return [...current, ...r.games.filter((game) => !seen.has(game.id))];
      });
      setNextGamesCursor(r.next);
    } catch {
      if (gamesEpoch.current === epoch) setLoadMoreError(true);
    } finally {
      if (gamesEpoch.current === epoch) {
        loadingMoreRef.current = false;
        setLoadingMoreGames(false);
      }
    }
  };

  return (
    <div className={registered ? 'profile-modal-inner' : 'profile-login-inner'}>
      <AccountSections inModal showSecurityTitle />
      {registered && (
        <div className="profile-modal-games">
          <h3>最近对局</h3>
          <div
            className="list profile-games-list"
            role="region"
            aria-label="最近对局"
            tabIndex={0}
            onScroll={(event) => {
              const list = event.currentTarget;
              if (list.scrollHeight - list.scrollTop - list.clientHeight < 80) void loadMoreGames();
            }}
          >
            {games.length === 0 && <div className="muted profile-games-empty">暂无对局</div>}
            {games.map((g) => {
              const mySide = g.red.id === user?.id ? 'r' : 'b';
              const opponent = mySide === 'r' ? g.black.name : g.red.name;
              const outcome = resolveOutcome(g.result, mySide);
              return (
                <Link key={g.id} to={`/replay/online/${g.id}`} className="list-item match-row" onClick={onPick}>
                  <OutcomeBadge outcome={outcome} size={22} />
                  <span className="match-row-body">
                    <span className="match-row-opp">{opponent}</span>
                    <time className="muted match-row-meta" dateTime={new Date(g.createdAt).toISOString()}>
                      {g.moveCount} 步 · {new Date(g.createdAt).toLocaleString()}
                    </time>
                  </span>
                  <span className="profile-game-chevron" aria-hidden="true">›</span>
                </Link>
              );
            })}
            {loadingMoreGames && <div className="muted" role="status">正在加载更多对局…</div>}
            {loadMoreError && <button type="button" onClick={() => void loadMoreGames()}>加载失败，重试</button>}
          </div>
        </div>
      )}
    </div>
  );
}

export function Profile() {
  return <Navigate to="/" replace state={{ openModal: 'profile' }} />;
}
