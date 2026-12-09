import { useEffect, useState } from 'react';
import type { AiNote, Article, Favorite, FavoriteDraft, Settings, TranslationResult } from '../types';
import { api } from '../lib/api';
import { speak } from '../lib/speech';
import { relativeTime } from '../lib/text';
import {
  IconArrowUpRight,
  IconCopy,
  IconSparkles,
  IconStar,
  IconTrash,
  IconVolume,
  IconX,
} from '../icons';

export interface Lookup {
  query: string;
  context: string;
  status: 'loading' | 'ok' | 'error';
  result?: TranslationResult;
  error?: string;
}

interface Props {
  tab: 'trans' | 'favs' | 'notes';
  onTab: (tab: 'trans' | 'favs' | 'notes') => void;
  onClose: () => void;
  lookup: Lookup | null;
  favorites: Favorite[];
  article: Article | null;
  settings: Settings;
  isFavorite: (term: string) => boolean;
  onToggleFavorite: (draft: FavoriteDraft) => void;
  onRemoveFavorite: (id: string) => void;
  onOpenSource: (articleId: string) => void;
  onJumpToHighlight: (id: string) => void;
  onDeleteHighlight: (id: string) => void;
  onRetry: () => void;
  onOpenSettings: () => void;
  toast: (message: string, kind?: 'info' | 'error') => void;
}

const kindLabel = (kind?: string) =>
  kind === 'word' ? '单词' : kind === 'phrase' ? '短语' : '句子';

const PROVIDER_LABELS: Record<string, string> = {
  youdao: '有道词典',
  bing: '必应翻译',
  google: '谷歌翻译',
  mymemory: '记忆库',
};

const providerLabel = (provider?: string) =>
  provider ? PROVIDER_LABELS[provider] || '在线词典' : '';

export function Inspector({
  tab,
  onTab,
  onClose,
  lookup,
  favorites,
  article,
  settings,
  isFavorite,
  onToggleFavorite,
  onRemoveFavorite,
  onOpenSource,
  onJumpToHighlight,
  onDeleteHighlight,
  onRetry,
  onOpenSettings,
  toast,
}: Props) {
  const [ai, setAi] = useState<{ loading: boolean; data?: AiNote; error?: string } | null>(null);

  useEffect(() => {
    setAi(null);
  }, [lookup?.query, lookup?.status]);

  const result = lookup?.result;
  const phonetic = result?.phonetic ? result.phonetic.us || result.phonetic.uk : '';
  const highlighted = lookup ? isFavorite(lookup.query) : false;

  const runAi = async () => {
    if (!lookup) return;
    setAi({ loading: true });
    const res = await api.aiExplain({
      term: lookup.query,
      context: lookup.context,
      translation: result?.translation,
    });
    if (res.ok && res.result) setAi({ loading: false, data: res.result });
    else setAi({ loading: false, error: res.error });
  };

  const favorite = () => {
    if (!lookup) return;
    onToggleFavorite({
      term: lookup.query,
      kind: result?.kind || 'word',
      translation: result ? result.brief || result.translation : '',
      phonetic: phonetic || '',
      context: lookup.context,
      articleId: article?.id,
      articleTitle: article?.title,
    });
  };

  const notes = article ? article.highlights.filter((h) => h.note && h.note.trim()) : [];

  return (
    <aside className="inspector">
      <div className="insp-head">
        <div className="tabs">
          {(['trans', 'favs', 'notes'] as const).map((key) => (
            <button
              key={key}
              className={`tab ${tab === key ? 'is-active' : ''}`}
              onClick={() => onTab(key)}
            >
              {key === 'trans' ? '翻译' : key === 'favs' ? '收藏' : '笔记'}
            </button>
          ))}
        </div>
        <button className="icon-btn" onClick={onClose} title="关闭面板">
          <IconX size={16} />
        </button>
      </div>

      <div className="insp-body">
        {tab === 'trans' && (
          <>
            {!lookup && (
              <div className="insp-empty">
                <h3>选中，即译</h3>
                <p>在正文里选中单词、短语或整句，这里会给出释义、音标、例句与大模型讲解。</p>
                <div className="insp-hints">
                  <div className="hint-row">
                    <kbd>双击</kbd> 单词，弹出即时释义
                  </div>
                  <div className="hint-row">
                    <kbd>划选</kbd> 句子，浮出高亮工具条
                  </div>
                  <div className="hint-row">
                    <kbd>Esc</kbd> 关闭弹层
                  </div>
                </div>
              </div>
            )}

            {lookup && (
              <>
                <div className="trans-head">
                  <div className="trans-kind">
                    <b>{kindLabel(result?.kind)}</b>
                    <span>{result?.cached ? '已缓存' : '实时'}</span>
                  </div>
                  <div className="trans-query">{lookup.query}</div>
                  {phonetic ? (
                    <div className="trans-phon">
                      <span>/{phonetic}/</span>
                      <button className="mini-btn" title="朗读" onClick={() => speak(lookup.query, settings.ttsRate)}>
                        <IconVolume size={14} />
                      </button>
                      {result?.phonetic?.uk ? <span className="tag">英式</span> : null}
                    </div>
                  ) : null}
                </div>

                {lookup.status === 'loading' && (
                  <div className="trans-section" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                    <span className="shimmer" style={{ width: '82%' }} />
                    <span className="shimmer" style={{ width: '62%' }} />
                    <span className="shimmer" style={{ width: '70%' }} />
                  </div>
                )}

                {lookup.status === 'error' && (
                  <div className="trans-section">
                    <div className="error-box">{lookup.error}</div>
                    <div className="trans-actions">
                      <button className="btn btn-sm" onClick={onRetry}>
                        重试
                      </button>
                    </div>
                  </div>
                )}

                {lookup.status === 'ok' && result && (
                  <>
                    {result.entries.length > 0 ? (
                      <div className="trans-section">
                        <div className="section-label">释义</div>
                        {result.entries.map((entry, i) => (
                          <div className="def-entry" key={i}>
                            {entry.pos ? <span className="pos-chip">{entry.pos}</span> : null}
                            <div className="sense-list">
                              {entry.defs.slice(0, 6).map((def, j) => (
                                <span className="sense" key={j}>
                                  {def}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="trans-section">
                        <div className="section-label">译文</div>
                        <div className="def-entry">
                          <span className="sense">{result.brief || result.translation}</span>
                        </div>
                      </div>
                    )}

                    {result.forms.length > 0 && (
                      <div className="trans-section">
                        <div className="section-label">变形</div>
                        <div className="forms">
                          {result.forms.map((form, i) => (
                            <span className="form-chip" key={i}>
                              <b>{form.name}</b>
                              {form.value}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {result.examples.length > 0 && (
                      <div className="trans-section">
                        <div className="section-label">例句</div>
                        {result.examples.map((example, i) => (
                          <div className="example" key={i}>
                            <div className="en">{example.en}</div>
                            <div className="zh">{example.zh}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="trans-section">
                      <div className="section-label">大模型讲解</div>
                      {!ai && (
                        <div className="hint-row" style={{ marginBottom: 8 }}>
                          <IconSparkles size={13} />
                          用大模型讲解这个词在当前语境里的用法
                        </div>
                      )}
                      {ai?.loading && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                          <span className="shimmer" style={{ width: '90%' }} />
                          <span className="shimmer" style={{ width: '66%' }} />
                        </div>
                      )}
                      {ai?.error && (
                        <>
                          <div className="error-box">{ai.error}</div>
                          <div className="trans-actions">
                            <button className="btn btn-sm" onClick={onOpenSettings}>
                              去设置
                            </button>
                          </div>
                        </>
                      )}
                      {ai?.data && (
                        <div className="ai-block">
                          <div className="ai-title">
                            <IconSparkles size={12} /> {ai.data.model}
                          </div>
                          {ai.data.meaning && <p>{ai.data.meaning}</p>}
                          {ai.data.nuance && <p style={{ color: 'var(--ink-2)' }}>{ai.data.nuance}</p>}
                          {ai.data.example.en && (
                            <div className="example">
                              <div className="en">{ai.data.example.en}</div>
                              <div className="zh">{ai.data.example.zh}</div>
                            </div>
                          )}
                        </div>
                      )}
                      {!ai && settings.ai.enabled && (
                        <button className="btn btn-sm" onClick={runAi}>
                          <IconSparkles size={13} />
                          让大模型讲解
                        </button>
                      )}
                      {!ai && !settings.ai.enabled && (
                        <button className="btn btn-sm" onClick={onOpenSettings}>
                          <IconSparkles size={13} />
                          启用大模型讲解
                        </button>
                      )}
                    </div>

                    <div className="trans-actions">
                      <button className={`btn ${highlighted ? 'is-ghost' : ''}`} onClick={favorite}>
                        <IconStar size={14} />
                        {highlighted ? '已在收藏夹' : '收藏'}
                      </button>
                      <button
                        className="btn"
                        onClick={() => {
                          api.copy(result.brief || result.translation);
                          toast('已复制释义');
                        }}
                      >
                        <IconCopy size={14} />
                        复制
                      </button>
                    </div>

                    <div className="meta-line">
                      <span>{providerLabel(result.provider)}</span>
                      {typeof result.latency === 'number' ? (
                        <>
                          <span>·</span>
                          <span>{result.latency} 毫秒</span>
                        </>
                      ) : null}
                      {result.cached ? (
                        <>
                          <span>·</span>
                          <span>已缓存</span>
                        </>
                      ) : null}
                      <span style={{ flex: 1 }} />
                      <button className="mini-btn" onClick={onRetry} title="重新查询">
                        <IconArrowUpRight size={13} />
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}

        {tab === 'favs' && (
          <>
            {favorites.length === 0 && (
              <div className="insp-empty">
                <h3>还没有收藏</h3>
                <p>选中词语或句子，点「藏」，就会收进这里。收藏夹里的内容也能导出成表格或清单。</p>
              </div>
            )}
            <div className="insp-list">
              {favorites.map((fav) => (
                <button
                  className="fav-card"
                  key={fav.id}
                  onClick={() => fav.articleId && onOpenSource(fav.articleId)}
                  title={fav.articleTitle || undefined}
                >
                  <div className="fav-card-top">
                    <span className="fav-term">{fav.term}</span>
                    {fav.phonetic ? <span className="fav-phon">/{fav.phonetic}/</span> : null}
                  </div>
                  {fav.translation ? <div className="fav-trans">{fav.translation}</div> : null}
                  {fav.context ? <div className="fav-ctx">{fav.context}</div> : null}
                  <div className="meta-line">
                    <span>{relativeTime(fav.createdAt)}</span>
                    {fav.articleTitle ? (
                      <>
                        <span>·</span>
                        <span style={{ textTransform: 'none', letterSpacing: 0 }}>{fav.articleTitle}</span>
                      </>
                    ) : null}
                  </div>
                  <span
                    className="fav-remove"
                    role="button"
                    title="移除收藏"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveFavorite(fav.id);
                    }}
                  >
                    <IconTrash size={13} />
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {tab === 'notes' && (
          <>
            {!article && (
              <div className="insp-empty">
                <h3>先打开一篇文章</h3>
                <p>高亮和笔记会按文章归档，打开文章后这里会显示它的标记。</p>
              </div>
            )}
            {article && article.highlights.length === 0 && (
              <div className="insp-empty">
                <h3>这一页还是干净的</h3>
                <p>划选一段文字，挑一个颜色，或点「记」写下你的想法。</p>
              </div>
            )}
            {article && article.highlights.length > 0 && (
              <div className="insp-list">
                {[...article.highlights].reverse().map((hl) => (
                  <div key={hl.id} style={{ borderBottom: '1px solid var(--line)', padding: '10px 0' }}>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <span className={`note-swatch ${hl.color}`} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <button
                          className="note-quote"
                          style={{ display: 'block', textAlign: 'left', width: '100%' }}
                          onClick={() => onJumpToHighlight(hl.id)}
                        >
                          {hl.text}
                        </button>
                        {hl.note ? <div className="note-text">{hl.note}</div> : null}
                      </div>
                      <button className="mini-btn" title="删除" onClick={() => onDeleteHighlight(hl.id)}>
                        <IconTrash size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {notes.length > 0 && (
              <div className="meta-line" style={{ marginTop: 18 }}>
                <span>{notes.length} 条笔记</span>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
