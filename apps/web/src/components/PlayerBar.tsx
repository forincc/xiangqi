import { KING, type Color } from '@xq/core';
import { PieceIcon } from './Board';

export function formatClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

interface Props {
  color: Color;
  name: string;
  avatar?: string | null;
  rating?: number | null;
  active: boolean;
  clockMs?: number | null;
  moveClockMs?: number | null;
  note?: string;
}

function clockClass(ms: number) {
  return ms <= 10_000 ? 'critical' : ms <= 30_000 ? 'warning' : '';
}

export function PlayerBar({ color, name, avatar, rating, active, clockMs, moveClockMs, note }: Props) {
  return (
    <div className={`player ${active ? 'active' : ''}`}>
      <span className={`player-avatar ${color}${avatar ? ' has-image' : ' is-piece'}`} aria-hidden="true">
        {avatar ? <img src={avatar} alt="" /> : <PieceIcon color={color} type={KING} theme="wood" className="player-avatar-piece" label={color === 'r' ? '木纹红帅棋子' : '木纹黑将棋子'} />}
      </span>
      <span className="player-info">
        <span className="name">{name} {rating != null && <span className="rating">({rating})</span>}</span>
        {(moveClockMs != null || clockMs != null) && (
          <span className="player-clocks">
            {moveClockMs != null && <span className={`clock ${clockClass(moveClockMs)}`}>步时 {formatClock(moveClockMs)}</span>}
            {clockMs != null && <span className={`clock ${clockClass(clockMs)}`}>总时 {formatClock(clockMs)}</span>}
          </span>
        )}
        {note && <span className="rating">{note}</span>}
      </span>
    </div>
  );
}
