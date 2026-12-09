import { useEffect, useRef, useState } from 'react';
import { IconFolder, IconX } from '../icons';

interface Props {
  open: boolean;
  initialTab?: 'paste' | 'file';
  onClose: () => void;
  onCreateText: (title: string, text: string) => void;
  onPickFiles: () => void;
}

export function ImportDialog({ open, initialTab = 'paste', onClose, onCreateText, onPickFiles }: Props) {
  const [tab, setTab] = useState<'paste' | 'file'>('paste');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) {
      setTitle('');
      setText('');
    } else {
      setTab(initialTab);
      window.setTimeout(() => areaRef.current?.focus(), 120);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>导入文章</h2>
          <button className="icon-btn" onClick={onClose} title="关闭">
            <IconX size={16} />
          </button>
        </div>

        <div className="tab-row">
          <button className={tab === 'paste' ? 'is-active' : ''} onClick={() => setTab('paste')}>
            粘贴文本
          </button>
          <button className={tab === 'file' ? 'is-active' : ''} onClick={() => setTab('file')}>
            从文件导入
          </button>
        </div>

        <div className="modal-body">
          {tab === 'paste' && (
            <>
              <div className="field-row">
                <span className="field-label">标题（可选）</span>
                <input
                  className="field"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="不填就用正文第一句"
                />
              </div>
              <div className="field-row">
                <span className="field-label">正文</span>
                <textarea
                  ref={areaRef}
                  className="field"
                  style={{ minHeight: 240, lineHeight: 1.7, resize: 'vertical', fontFamily: 'var(--font-read)', fontSize: 14 }}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="把英文文章粘贴到这里，空行分段。"
                />
              </div>
              <div className="meta-line" style={{ marginTop: 0 }}>
                <span>{words} words</span>
                <span>·</span>
                <span>{text.split(/\n{2,}/).filter((p) => p.trim()).length} 段</span>
              </div>
            </>
          )}

          {tab === 'file' && (
            <>
              <div className="drop-hint">
                直接<b>把文件拖进窗口</b>也可以导入。
                <br />
                支持 .txt、.md、.html 与 .pdf（提取文字，扫描件不行），自动识别 UTF-8 / GBK 编码。
              </div>
              <button className="btn-primary" onClick={onPickFiles} style={{ alignSelf: 'flex-start' }}>
                <IconFolder size={15} />
                选择文件…
              </button>
            </>
          )}
        </div>

        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button
            className="btn-primary"
            disabled={tab === 'paste' ? !text.trim() : false}
            onClick={() => {
              if (tab === 'paste') onCreateText(title, text);
              else onPickFiles();
            }}
          >
            {tab === 'paste' ? '加入书架' : '打开文件选择'}
          </button>
        </div>
      </div>
    </div>
  );
}
