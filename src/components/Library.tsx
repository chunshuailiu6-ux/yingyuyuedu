import type { ArticleMeta, Favorite } from '../types';
import { formatDate, readingMinutes, relativeTime } from '../lib/text';
import { IconHighlighter, IconNote, IconStar, IconTrash } from '../icons';

interface Props {
  articles: ArticleMeta[];
  favorites: Favorite[];
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onImport: () => void;
  onPaste: () => void;
  onCreateSample: () => void;
  onOpenFavorites: () => void;
}

export function Library({
  articles,
  favorites,
  onOpen,
  onDelete,
  onImport,
  onPaste,
  onCreateSample,
  onOpenFavorites,
}: Props) {
  const totalWords = articles.reduce((sum, a) => sum + a.wordCount, 0);
  const totalHighlights = articles.reduce((sum, a) => sum + a.highlightCount, 0);
  const latest = articles[0];

  return (
    <div className="view library">
      <div className="view-inner">
        <div className="page-head">
          <div>
            <div className="kicker">Your reading room</div>
            <h1>
              书架<em>library</em>
            </h1>
            <p className="page-sub">
              导入英文长文，边读边标记。选中的词句即时翻译，值得留下的收进收藏夹。
            </p>
          </div>
          <div className="page-actions">
            <button className="btn" onClick={onPaste}>
              <IconNote size={14} />
              粘贴文本
            </button>
            <button className="btn-primary" onClick={onImport}>
              <IconStar size={14} />
              导入文章
            </button>
          </div>
        </div>

        <div className="lib-stats">
          <div className="stat">
            <span className="stat-num">{articles.length}</span>
            <span className="stat-label">Articles</span>
          </div>
          <div className="stat">
            <span className="stat-num">{totalWords.toLocaleString('en-US')}</span>
            <span className="stat-label">Words</span>
          </div>
          <div className="stat">
            <span className="stat-num">{totalHighlights}</span>
            <span className="stat-label">Highlights</span>
          </div>
          <div className="stat">
            <span className="stat-num">{favorites.length}</span>
            <span className="stat-label">Saved</span>
          </div>
        </div>

        <div className="lib-layout">
          <div className="lib-grid">
            {articles.length === 0 && (
              <div className="empty">
                <h3>书架是空的</h3>
                <p>把一篇英文文章拖进窗口，或点击「导入文章」选择 txt / md / html 文件。</p>
                <div className="empty-actions">
                  <button className="btn-primary" onClick={onImport}>
                    导入文章
                  </button>
                  <button className="btn" onClick={onCreateSample}>
                    放一篇示例文章
                  </button>
                </div>
              </div>
            )}

            {articles.map((article, index) => (
              <article
                className="card"
                key={article.id}
                onClick={() => onOpen(article.id)}
                style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
              >
                <div className="card-top">
                  <span className="card-index">
                    No.{String(index + 1).padStart(2, '0')} · {formatDate(article.createdAt)}
                  </span>
                  <button
                    className="card-del"
                    title="删除文章"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(article.id);
                    }}
                  >
                    <IconTrash size={13} />
                  </button>
                </div>
                <h2 className="card-title">{article.title}</h2>
                <p className="card-excerpt">{article.excerpt}</p>
                <div className="card-meta">
                  {article.pages ? (
                    <>
                      <span>PDF · {article.pages} 页</span>
                      <span className="dot" />
                    </>
                  ) : null}
                  <span>{article.wordCount} words</span>
                  <span className="dot" />
                  <span>{readingMinutes(article.wordCount)} min</span>
                  {article.highlightCount > 0 && (
                    <>
                      <span className="dot" />
                      <span className="marks">
                        <IconHighlighter size={11} />
                        {article.highlightCount}
                      </span>
                    </>
                  )}
                  {article.noteCount > 0 && (
                    <span className="marks">
                      <IconNote size={11} />
                      {article.noteCount}
                    </span>
                  )}
                  <span style={{ marginLeft: 'auto' }}>
                    {relativeTime(article.lastOpenedAt || article.createdAt)}
                  </span>
                </div>
                {article.progress > 0.01 && (
                  <span className="card-bar" style={{ width: `${Math.round(article.progress * 100)}%` }} />
                )}
              </article>
            ))}
          </div>

          <aside className="lib-aside">
            {latest && (
              <div className="aside-block">
                <div className="aside-kicker">Pick up again</div>
                <button className="aside-continue" onClick={() => onOpen(latest.id)}>
                  <span className="aside-continue-title">{latest.title}</span>
                  <span className="aside-progress">
                    <i style={{ width: `${Math.max(2, Math.round((latest.progress || 0) * 100))}%` }} />
                  </span>
                  <span className="aside-meta">
                    {latest.progress > 0.01
                      ? `已读 ${Math.round(latest.progress * 100)}% · 约 ${Math.max(1, readingMinutes(latest.wordCount - latest.wordCount * latest.progress))} 分钟`
                      : `${latest.wordCount} words · 还没开始`}
                  </span>
                </button>
              </div>
            )}

            <div className="aside-block">
              <div className="aside-kicker">Marginalia</div>
              {favorites.length === 0 && (
                <div className="aside-note">阅读时选中的词句，点「藏」就会收在这里。</div>
              )}
              {favorites.slice(0, 5).map((fav) => (
                <button className="aside-item" key={fav.id} onClick={onOpenFavorites}>
                  <span className="aside-item-term">
                    {fav.term}
                    {fav.phonetic ? <span>/{fav.phonetic}/</span> : null}
                  </span>
                  <span className="aside-item-trans">{fav.translation || '—'}</span>
                </button>
              ))}
              {favorites.length > 0 && (
                <button className="aside-link" onClick={onOpenFavorites}>
                  All {favorites.length} saved →
                </button>
              )}
            </div>

            <div className="aside-block">
              <div className="aside-kicker">Margin tips</div>
              <div className="aside-note">
                双击单词取词；划选句子后浮出工具条，四种颜色高亮，或写一句笔记。所有内容都留在本机。
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
