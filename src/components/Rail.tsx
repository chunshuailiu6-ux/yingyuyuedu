import type { ArticleMeta, Favorite } from '../types';
import { IconBook, IconNote, IconPlus, IconSettings, IconStar, IconChevronRight } from '../icons';
import { classNames } from '../lib/text';

export type ViewName = 'library' | 'favorites' | 'notes' | 'settings' | 'reader';

interface Props {
  view: ViewName;
  articles: ArticleMeta[];
  favorites: Favorite[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (view: ViewName) => void;
  onOpenArticle: (id: string) => void;
  onImport: () => void;
}

export function Rail({
  view,
  articles,
  favorites,
  collapsed,
  onToggleCollapsed,
  onNavigate,
  onOpenArticle,
  onImport,
}: Props) {
  const recent = articles.slice(0, 4);
  const nav = [
    { key: 'library' as const, label: '书架', icon: <IconBook size={17} />, count: articles.length },
    { key: 'favorites' as const, label: '收藏夹', icon: <IconStar size={17} />, count: favorites.length },
    { key: 'notes' as const, label: '笔记', icon: <IconNote size={17} /> },
  ];

  return (
    <aside className={classNames('rail', collapsed && 'is-collapsed')}>
      <button className="brand" onClick={() => onNavigate('library')} title="Margin 页边">
        <span className="brand-mark">
          <span>M</span>
        </span>
        <span className="brand-text">
          <span className="brand-en">Margin</span>
          <span className="brand-cn">页边</span>
        </span>
      </button>

      <nav className="rail-nav">
        {nav.map((item) => (
          <button
            key={item.key}
            className={classNames('nav-item', view === item.key && 'is-active')}
            onClick={() => onNavigate(item.key)}
            title={collapsed ? item.label : undefined}
          >
            {item.icon}
            <span className="nav-label">{item.label}</span>
            {item.count ? <span className="nav-count">{item.count}</span> : null}
          </button>
        ))}
      </nav>

      <div className="rail-section">
        <div className="rail-section-title">最近在读</div>
        <div className="recent-list">
          {recent.length === 0 && <div className="recent-item"><span>还没有文章</span></div>}
          {recent.map((article) => (
            <button
              key={article.id}
              className="recent-item"
              onClick={() => onOpenArticle(article.id)}
              title={article.title}
            >
              <i />
              <span>{article.title}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="rail-foot">
        <button className="btn-primary" onClick={onImport} title="导入文章">
          <IconPlus size={15} />
          <span className="btn-text">导入文章</span>
        </button>
        <button
          className={classNames('nav-item', view === 'settings' && 'is-active')}
          onClick={() => onNavigate('settings')}
          title={collapsed ? '设置' : undefined}
        >
          <IconSettings size={17} />
          <span className="nav-label">设置</span>
          {!collapsed && <IconChevronRight size={13} />}
        </button>
        <div className="rail-mini">
          <span>LOCAL · OFFLINE</span>
          <button className="rail-collapse" onClick={onToggleCollapsed} title={collapsed ? '展开' : '收起'}>
            <IconChevronRight size={13} style={{ transform: collapsed ? 'none' : 'rotate(180deg)' }} />
          </button>
        </div>
      </div>
    </aside>
  );
}
