import { useEffect, useRef, useState } from 'react';
import type { FavoriteDraft, LookupKind, TranslationResult } from '../types';
import { translateText } from '../lib/translateClient';
import { speak } from '../lib/speech';
import { IconArrowUpRight, IconStar, IconVolume } from '../icons';
import { Popover, type Anchor } from './Popover';

interface Props {
  anchor: Anchor;
  term: string;
  context: string;
  isFavorite: boolean;
  ttsRate: number;
  onToggleFavorite: (draft: FavoriteDraft) => void;
  onOpenDetail: (result: TranslationResult) => void;
}

export function WordCard({
  anchor,
  term,
  context,
  isFavorite,
  ttsRate,
  onToggleFavorite,
  onOpenDetail,
}: Props) {
  const [state, setState] = useState<{
    status: 'loading' | 'ok' | 'error';
    result?: TranslationResult;
    error?: string;
  }>({ status: 'loading' });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setState({ status: 'loading' });
    translateText(term)
      .then((result) => {
        if (alive.current) setState({ status: 'ok', result });
      })
      .catch((err: Error) => {
        if (alive.current) setState({ status: 'error', error: err.message });
      });
    return () => {
      alive.current = false;
    };
  }, [term]);

  const result = state.result;
  const phonetic = result?.phonetic ? result.phonetic.us || result.phonetic.uk : '';
  const kind: LookupKind = result?.kind || (term.trim().split(/\s+/).length > 1 ? 'phrase' : 'word');

  const fav = () => {
    onToggleFavorite({
      term,
      kind,
      translation: result ? result.brief || result.translation : '',
      phonetic: phonetic || '',
      context,
    });
  };

  return (
    <Popover anchor={anchor} className="wordcard">
      <div className="wc-top">
        <div className={`wc-term ${kind !== 'word' ? 'is-phrase' : ''}`}>{term}</div>
        <span className="wc-kind">{kind === 'word' ? 'word' : kind === 'phrase' ? 'phrase' : 'sentence'}</span>
      </div>

      {phonetic ? (
        <div className="wc-phon">
          <span>/{phonetic}/</span>
          <button className="mini-btn" title="朗读" onClick={() => speak(term, ttsRate)}>
            <IconVolume size={13} />
          </button>
        </div>
      ) : null}

      <div className="wc-body">
        {state.status === 'loading' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span className="shimmer" style={{ width: '74%' }} />
            <span className="shimmer" style={{ width: '46%' }} />
          </div>
        )}
        {state.status === 'error' && <div className="mini-note">{state.error}</div>}
        {state.status === 'ok' && result && (
          <>
            <div className="wc-brief">{result.brief || result.translation}</div>
            {result.entries && result.entries.length > 1 && (
              <div className="wc-entries">
                {result.entries.slice(1, 3).map((entry, i) => (
                  <div className="wc-entry" key={i}>
                    {entry.pos ? <span className="pos-chip">{entry.pos}</span> : null}
                    <span>{entry.defs.slice(0, 3).join('；')}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="wc-actions">
        <button className={`act ${isFavorite ? 'is-on' : ''}`} onClick={fav} title="收藏">
          <IconStar size={14} />
          {isFavorite ? '已收藏' : '收藏'}
        </button>
        <button className="act" onClick={() => speak(term, ttsRate)} title="朗读">
          <IconVolume size={14} />
          发音
        </button>
        <span className="grow" />
        <button
          className="act"
          onClick={() => result && onOpenDetail(result)}
          disabled={!result}
          title="在侧栏查看完整释义"
        >
          详情
          <IconArrowUpRight size={13} />
        </button>
      </div>
    </Popover>
  );
}
