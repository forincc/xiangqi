import { useEffect, useState, type RefObject } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { parsePgn, resultToPgn, type Color } from '@xq/core';
import { OutcomeBadge, resolveOutcome } from '../components/OutcomeBadge';
import { useAuth } from '../lib/api';
import { LocalRecord, newId, records } from '../lib/db';

const ALLOWED_KINDS = new Set(['ai', 'online']);
const PAGE_SIZE = 10;

function detectMySide(r: LocalRecord, userId?: string): Color {
  if (r.viewerSide === 'r' || r.viewerSide === 'b') return r.viewerSide;
  if (userId) {
    if (r.redId === userId) return 'r';
    if (r.blackId === userId) return 'b';
  }
  if (r.red === '我') return 'r';
  if (r.black === '我') return 'b';
  return 'r';
}

export function RecordsContent({
  fileRef,
  onPick,
}: {
  fileRef: RefObject<HTMLInputElement | null>;
  onPick?: () => void;
}) {
  const user = useAuth((s) => s.user);
  const [list, setList] = useState<LocalRecord[]>([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [error, setError] = useState<string | null>(null);
  const nav = useNavigate();

  const load = () =>
    records.list().then((all) => setList(all.filter((item) => ALLOWED_KINDS.has(item.kind))));
  useEffect(() => {
    void load();
  }, []);

  const visibleList = list.slice(0, visibleCount);
  const hasMore = visibleCount < list.length;

  const importPgn = async (file: File) => {
    setError(null);
    try {
      const text = await file.text();
      const { headers, game } = parsePgn(text);
      const id = newId();
      await records.put({
        id,
        kind: 'import',
        title: headers.Event || file.name.replace(/\.\w+$/, ''),
        red: headers.Red || '红方',
        black: headers.Black || '黑方',
        startFen: game.startFen,
        moves: game.moves(),
        result: headers.Result || resultToPgn(game.result),
        createdAt: Date.now(),
      });
      onPick?.();
      nav(`/replay/local/${id}`);
    } catch (e) {
      setError(`导入失败：${(e as Error).message}`);
    }
  };

  return (
    <div className="records-modal-inner">
      <input
        ref={fileRef}
        type="file"
        accept=".pgn,.txt"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importPgn(f);
          e.target.value = '';
        }}
      />
      {error && <div className="banner error">{error}</div>}
      {list.length === 0 ? (
        <div className="records-empty">
          <p className="muted">还没有棋谱，下完一局后会自动保存。</p>
        </div>
      ) : (
        <>
          <div className="list">
            {visibleList.map((r) => {
              const mySide = detectMySide(r, user?.id);
              const opponent = mySide === 'r' ? r.black : r.red;
              const outcome = resolveOutcome(r.result, mySide);
              return (
                <Link key={r.id} to={`/replay/local/${r.id}`} className="list-item match-row" onClick={onPick}>
                  <OutcomeBadge outcome={outcome} size={22} />
                  <span className="match-row-body">
                    <span className="match-row-opp">{opponent}</span>
                    <span className="muted match-row-meta">
                      {r.moves.length} 步 · {new Date(r.createdAt).toLocaleString()}
                    </span>
                  </span>
                  <span className="profile-game-chevron" aria-hidden="true">›</span>
                </Link>
              );
            })}
          </div>
          {hasMore && (
            <div className="records-more">
              <button type="button" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
                显示更多
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function Records() {
  return <Navigate to="/" replace state={{ openModal: 'records' }} />;
}
