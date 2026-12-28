export type MatchOutcome = 'win' | 'loss' | 'draw';

/** 对局胜负和圆形徽章：赢=绿↑、负=红↓、和=橙=（修长箭杆、居中粗细） */
export function OutcomeBadge({ outcome, size = 22 }: { outcome: MatchOutcome; size?: number }) {
  if (outcome === 'win') {
    return (
      <svg className="outcome-badge" viewBox="0 0 24 24" width={size} height={size} role="img" aria-label="胜">
        <circle cx="12" cy="12" r="11" fill="#4caf50" />
        <path
          d="M12 6.1L7.1 10.95a0.85 0.85 0 0 0 0.6 1.45H10.35v4.8a0.8 0.8 0 0 0 0.8 0.8h1.7a0.8 0.8 0 0 0 0.8-0.8v-4.8h2.65a0.85 0.85 0 0 0 0.6-1.45L12 6.1z"
          fill="#fff"
        />
      </svg>
    );
  }
  if (outcome === 'loss') {
    return (
      <svg className="outcome-badge" viewBox="0 0 24 24" width={size} height={size} role="img" aria-label="负">
        <circle cx="12" cy="12" r="11" fill="#b3261e" />
        <path
          d="M12 17.9l4.9-4.85a0.85 0.85 0 0 0-0.6-1.45H13.65V6.8a0.8 0.8 0 0 0-0.8-0.8h-1.7a0.8 0.8 0 0 0-0.8 0.8v4.8H7.7a0.85 0.85 0 0 0-0.6 1.45L12 17.9z"
          fill="#fff"
        />
      </svg>
    );
  }
  return (
    <svg className="outcome-badge" viewBox="0 0 24 24" width={size} height={size} role="img" aria-label="和">
      <circle cx="12" cy="12" r="11" fill="#f5a623" />
      <rect x="6.65" y="8.5" width="10.7" height="2.5" rx="1.25" fill="#fff" />
      <rect x="6.65" y="13" width="10.7" height="2.5" rx="1.25" fill="#fff" />
    </svg>
  );
}

/** 按我方视角将 PGN 结果转换为 win / loss / draw（未完归入 loss 显示向下红箭头） */
export function resolveOutcome(result: string, mySide: 'r' | 'b'): MatchOutcome {
  if (result === '1/2-1/2') return 'draw';
  if ((result === '1-0' && mySide === 'r') || (result === '0-1' && mySide === 'b')) return 'win';
  return 'loss';
}
