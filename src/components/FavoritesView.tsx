import { useMemo, useState } from 'react';
import type { Favorite } from '../types';
import { formatDate, relativeTime } from '../lib/text';
import { speak } from '../lib/speech';
import { api } from '../lib/api';
import { IconCopy, IconDownload, IconSearch, IconTrash, IconVolume } from '../icons';

interface Props {
  favorites: Favorite[];
  ttsRate: number;
  onOpenSource: (articleId: string) => void;
  onRemove: (id: string) => void;
  onExport: (format: 'csv' | 'md') => void;
  toast: (message: string, kind?: 'info' | 'error') => void;
}

type Filter = 'all' | 'word' | 'phrase' | 'sentence';

export function FavoritesView({ favorites, ttsRate, onOpenSource, onRemove, onExport, toast }: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<'new' | 'az'>('new');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return favorites
      .filter((f) => (filter === 'all' ? true : f.kind === filter))
      .filter((f) =>
        q
          ? f.term.toLowerCase().includes(q) ||
            f.translation.toLowerCase().includes(q) ||
            f.context.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => (sort === 'new' ? b.createdAt - a.createdAt : a.term.localeCompare(b.term)));
  }, [favorites, filter, query, sort]);

  const counts = useMemo(
    () => ({
      all: favorites.length,
      word: favorites.filter((f) => f.kind === 'word').length,
      phrase: favorites.filter((f) => f.kind === 'phrase').length,
      sentence: favorites.filter((f) => f.kind === 'sentence').length,
    }),
    [favorites]
  );

  return (
    <div className="view favorites">
      <div className="view-inner">
        <div className="page-head">
          <div>
            <div className="kicker">Saved words &amp; phrases</div>
            <h1>
              收藏夹<em>vocabulary</em>
            </h1>
            <p className="page-sub">单词、短语、句子都在这里。可以随时回顾，也能导出成表格。</p>
          </div>
          <div className="page-actions">
            <button className="btn" onClick={() => onExport('csv')}>
              <IconDownload size={14} />
              导出 CSV
            </button>
            <button className="btn" onClick={() => onExport('md')}>
              <IconDownload size={14} />
              导出 MD
            </button>
          </div>
        </div>

        <div className="fav-toolbar">
          <label className="search-box">
            <IconSearch size={15} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索词语、释义或上下文…"
            />
          </label>
          <div className="chips">
            {(
              [
                ['all', '全部'],
                ['word', '单词'],
                ['phrase', '短语'],
                ['sentence', '句子'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={`chip ${filter === key ? 'is-active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label} {counts[key]}
              </button>
            ))}
          </div>
          <span style={{ flex: 1 }} />
          <div className="chips">
            <button className={`chip ${sort === 'new' ? 'is-active' : ''}`} onClick={() => setSort('new')}>
              最新
            </button>
            <button className={`chip ${sort === 'az' ? 'is-active' : ''}`} onClick={() => setSort('az')}>
              A → Z
            </button>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="empty" style={{ marginTop: 28 }}>
            <h3>{favorites.length === 0 ? '收藏夹还是空的' : '没有匹配的收藏'}</h3>
            <p>
              {favorites.length === 0
                ? '阅读时选中一个词或一句话，点「藏」或词卡上的星标，它就会出现在这里。'
                : '换一个关键词，或切换筛选条件试试。'}
            </p>
          </div>
        ) : (
          <div className="fav-rows">
            {rows.map((fav) => (
              <div className="fav-row" key={fav.id}>
                <div>
                  <div className="fav-row-term">
                    {fav.term}
                    {fav.phonetic ? <span className="fav-row-phon">/{fav.phonetic}/</span> : null}
                    <span className="fav-row-kind">
                      {fav.kind === 'word' ? 'word' : fav.kind === 'phrase' ? 'phrase' : 'sentence'}
                    </span>
                  </div>
                  {fav.note ? <div className="fav-ctx" style={{ fontStyle: 'normal' }}>{fav.note}</div> : null}
                </div>
                <div>
                  {fav.translation ? <div className="fav-row-trans">{fav.translation}</div> : null}
                  {fav.context ? <div className="fav-row-ctx">{fav.context}</div> : null}
                </div>
                <div className="fav-row-side">
                  <div className="fav-row-actions">
                    <button className="mini-btn" title="朗读" onClick={() => speak(fav.term, ttsRate)}>
                      <IconVolume size={14} />
                    </button>
                    <button
                      className="mini-btn"
                      title="复制释义"
                      onClick={() => {
                        api.copy(`${fav.term}${fav.phonetic ? ` /${fav.phonetic}/` : ''} —— ${fav.translation || ''}`);
                        toast('已复制');
                      }}
                    >
                      <IconCopy size={14} />
                    </button>
                    <button
                      className="mini-btn is-danger"
                      title="删除"
                      onClick={() => onRemove(fav.id)}
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                  <span>{relativeTime(fav.createdAt)}</span>
                  {fav.articleId ? (
                    <button
                      className="source-link"
                      title={fav.articleTitle}
                      onClick={() => onOpenSource(fav.articleId)}
                    >
                      {fav.articleTitle || '打开文章'}
                    </button>
                  ) : null}
                  {!fav.articleId && <span>{formatDate(fav.createdAt)}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
