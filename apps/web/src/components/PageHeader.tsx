import { Link } from 'react-router-dom';

interface PageHeaderProps {
  title: string;
  right?: React.ReactNode;
  backTo?: string;
  backLabel?: string;
  /** 已嵌入圆角卡片内部时使用，避免重复套框 */
  plain?: boolean;
}

/** 内容区上方标题栏：默认自带圆角矩形框，传入 plain 时直接融入外层卡片 */
export function PageHeader({ title, right, backTo, backLabel, plain = false }: PageHeaderProps) {
  const showBack = !!backTo && backTo !== '/' && !!backLabel;
  return (
    <div className={plain ? 'page-header' : 'page-header page-header-card'}>
      <div className="page-header-left">
        {showBack && <Link to={backTo} className="back">{backLabel}</Link>}
        <h1>{title}</h1>
      </div>
      {right && <div className="header-right">{right}</div>}
    </div>
  );
}
