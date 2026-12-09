import { useEffect, useMemo, useState } from 'react';
import type { Article, ArticleMeta, Highlight } from '../types';
import { api } from '../lib/api';
import { formatDate } from '../lib/text';
import { IconChevronRight } from '../icons';

interface Props {
  articles: ArticleMeta[];
  onOpen: (articleId: string, highlightId?: string) => void;
}

export function NotesView({ articles, onOpen }: Props) {
  const [loaded, setLoaded] = useState<{ article: Article }[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all(articles.map((meta) => api.articles.get(meta.id)))
      .then((list) => {
        if (!alive) return;
        setLoaded(
          list
            .filter((a): a is Article => Boolean(a))
            .map((article) => ({ article }))
            .filter(({ article }) => article.highlights.length > 0)
        );
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [articles]);

  const total = useMemo(
    () => loaded.reduce((sum, item) => sum + item.article.highlights.length, 0),
    [loaded]
  );
  const notes = useMemo(
    () =>
      loaded.reduce(
        (sum, item) => sum + item.article.highlights.filter((h: Highlight) => h.note && h.note.trim()).length,
        0
      ),
    [loaded]
  );

  return (
    <div className="view notes">
      <div className="view-inner">
        <div className="page-head">
          <div>
            <div className="kicker">Marginalia</div>
            <h1>
              笔记<em>marginalia</em>
            </h1>
            <p className="page-sub">所有文章里的高亮与批注，按文章归在一起。</p>
          </div>
          <div className="page-actions">
            <div className="stat">
              <span className="stat-num">{total}</span>
              <span className="stat-label">Highlights</span>
            </div>
            <div className="stat">
              <span className="stat-num">{notes}</span>
              <span className="stat-label">Notes</span>
            </div>
          </div>
        </div>

        {loading && <div className="empty" style={{ marginTop: 28 }}><h3>正在整理…</h3></div>}

        {!loading && loaded.length === 0 && (
          <div className="empty" style={{ marginTop: 28 }}>
            <h3>还没有标记</h3>
            <p>打开一篇文章，划选一段文字，挑个颜色。高亮和笔记会汇集到这里。</p>
          </div>
        )}

        {loaded.map(({ article }) => (
          <section className="notes-group" key={article.id}>
            <div className="notes-group-head">
              <h3>{article.title}</h3>
              <span>{formatDate(article.createdAt)}</span>
              <span style={{ flex: 1 }} />
              <button className="btn btn-sm" onClick={() => onOpen(article.id)}>
                继续阅读
                <IconChevronRight size={12} />
              </button>
            </div>
            {[...article.highlights].reverse().map((hl) => (
              <button className="note-item" key={hl.id} onClick={() => onOpen(article.id, hl.id)}>
                <span className={`note-swatch ${hl.color}`} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="note-quote" style={{ display: 'block' }}>
                    {hl.text}
                  </span>
                  {hl.note ? <span className="note-text" style={{ display: 'block' }}>{hl.note}</span> : null}
                </span>
              </button>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
