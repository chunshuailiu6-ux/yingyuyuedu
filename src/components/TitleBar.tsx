import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { IconMaximize, IconMinus, IconRestore, IconX } from '../icons';

interface Props {
  label: string;
}

export function TitleBar({ label }: Props) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    api.win.isMaximized().then(setMaximized).catch(() => undefined);
    return api.win.onMaximized(setMaximized);
  }, []);

  return (
    <div className="titlebar" onDoubleClick={() => api.win.toggleMaximize()}>
      <div className="titlebar-label">
        <span className="titlebar-dot" />
        <b>MARGIN</b>
        <span>/</span>
        <span>{label}</span>
      </div>
      <div className="win-controls" onDoubleClick={(e) => e.stopPropagation()}>
        <button className="win-btn" title="最小化" onClick={() => api.win.minimize()}>
          <IconMinus size={14} />
        </button>
        <button className="win-btn" title={maximized ? '还原' : '最大化'} onClick={() => api.win.toggleMaximize()}>
          {maximized ? <IconRestore size={13} /> : <IconMaximize size={13} />}
        </button>
        <button className="win-btn is-close" title="关闭" onClick={() => api.win.close()}>
          <IconX size={14} />
        </button>
      </div>
    </div>
  );
}
