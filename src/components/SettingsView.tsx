import type { AppInfo, Settings } from '../types';
import { IconCheck } from '../icons';

interface Props {
  settings: Settings;
  info: AppInfo | null;
  onChange: (patch: Partial<Settings>) => void;
  onClearCache: () => void;
  onExport: (format: 'csv' | 'md') => void;
  onOpenBackup: () => void;
  onRestoreBackup: () => void;
}

export function SettingsView({
  settings,
  info,
  onChange,
  onClearCache,
  onExport,
  onOpenBackup,
  onRestoreBackup,
}: Props) {
  const ai = settings.ai;

  return (
    <div className="view settings">
      <div className="view-inner">
        <div className="page-head">
          <div>
            <div className="kicker">偏好设置</div>
            <h1>
              设置<em>偏好</em>
            </h1>
            <p className="page-sub">阅读体验、取词方式、大模型讲解与本地数据。</p>
          </div>
        </div>

        <div className="settings-grid">
          <section className="set-section">
            <div className="set-title">阅读</div>

            <div className="set-row">
              <div>
                <div className="set-label">主题</div>
                <div className="set-hint">白纸最干净，纸色偏暖，墨色适合夜里。</div>
              </div>
              <div className="segmented">
                <button
                  className={settings.theme === 'plain' ? 'is-active' : ''}
                  onClick={() => onChange({ theme: 'plain' })}
                >
                  白纸
                </button>
                <button
                  className={settings.theme === 'paper' ? 'is-active' : ''}
                  onClick={() => onChange({ theme: 'paper' })}
                >
                  纸色
                </button>
                <button
                  className={settings.theme === 'night' ? 'is-active' : ''}
                  onClick={() => onChange({ theme: 'night' })}
                >
                  墨色
                </button>
              </div>
            </div>

            <div className="set-row">
              <div>
                <div className="set-label">翻页方式</div>
                <div className="set-hint">上下滚动和每日英语听力一样，滚轮就是正常滚动；两栏翻页适合大屏。</div>
              </div>
              <div className="segmented">
                <button
                  className={settings.layout === 'scroll' ? 'is-active' : ''}
                  onClick={() => onChange({ layout: 'scroll' })}
                >
                  上下滚动
                </button>
                <button
                  className={settings.layout === 'paged' ? 'is-active' : ''}
                  onClick={() => onChange({ layout: 'paged' })}
                >
                  两栏翻页
                </button>
              </div>
            </div>

            <div className="set-row">
              <div>
                <div className="set-label">一句一译</div>
                <div className="set-hint">
                  每句英文下面跟一行中文。文件自带译文的直接复用，没带的按需翻译。
                </div>
              </div>
              <div className="segmented">
                <button
                  className={settings.bilingual ? 'is-active' : ''}
                  onClick={() => onChange({ bilingual: true })}
                >
                  显示
                </button>
                <button
                  className={!settings.bilingual ? 'is-active' : ''}
                  onClick={() => onChange({ bilingual: false })}
                >
                  只看英文
                </button>
              </div>
            </div>

            <div className="set-row">
              <div>
                <div className="set-label">正文字号</div>
                <div className="set-hint">也可以在阅读页右上角的排版面板里调。</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  className="range"
                  type="range"
                  min={15}
                  max={27}
                  step={1}
                  value={settings.fontSize}
                  onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
                />
                <span className="value-badge">{settings.fontSize} 像素</span>
              </div>
            </div>

            <div className="set-row">
              <div className="set-label">行距</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  className="range"
                  type="range"
                  min={1.5}
                  max={2.4}
                  step={0.05}
                  value={settings.lineHeight}
                  onChange={(e) => onChange({ lineHeight: Number(e.target.value) })}
                />
                <span className="value-badge">{settings.lineHeight.toFixed(2)}</span>
              </div>
            </div>

            <div className="set-row">
              <div className="set-label">每行宽度</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  className="range"
                  type="range"
                  min={44}
                  max={86}
                  step={2}
                  value={settings.measure}
                  onChange={(e) => onChange({ measure: Number(e.target.value) })}
                />
                <span className="value-badge">{settings.measure} 字符</span>
              </div>
            </div>
          </section>

          <section className="set-section">
            <div className="set-title">取词与朗读</div>

            <div className="set-row">
              <div>
                <div className="set-label">悬停取词</div>
                <div className="set-hint">鼠标停在单词上 0.4 秒自动弹出释义，适合快速扫读。</div>
              </div>
              <button
                className={`switch ${settings.hoverLookup ? 'is-on' : ''}`}
                onClick={() => onChange({ hoverLookup: !settings.hoverLookup })}
                aria-label="悬停取词"
              />
            </div>

            <div className="set-row">
              <div>
                <div className="set-label">朗读语速</div>
                <div className="set-hint">使用系统内置英文语音，离线可用。</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  className="range"
                  type="range"
                  min={0.6}
                  max={1.15}
                  step={0.01}
                  value={settings.ttsRate}
                  onChange={(e) => onChange({ ttsRate: Number(e.target.value) })}
                />
                <span className="value-badge">{settings.ttsRate.toFixed(2)}×</span>
              </div>
            </div>

            <div className="set-row">
              <div>
                <div className="set-label">双击取词</div>
                <div className="set-hint">选中文字后双击，弹出词卡；这是默认行为，始终开启。</div>
              </div>
              <span className="segmented">
                <button className="is-active">
                  <IconCheck size={11} />
                </button>
              </span>
            </div>
          </section>

          <section className="set-section wide">
            <div className="set-title">大模型讲解（可选）</div>
            <div className="set-row">
              <div>
                <div className="set-label">启用大模型讲解</div>
                <div className="set-hint">
                  填入任意兼容接口的地址、模型名与密钥（深度求索、月之暗面、通义千问等服务都可以），模型会结合上下文讲解词义与语感。密钥只保存在本机。
                </div>
              </div>
              <button
                className={`switch ${ai.enabled ? 'is-on' : ''}`}
                onClick={() => onChange({ ai: { ...ai, enabled: !ai.enabled } })}
                aria-label="启用大模型讲解"
              />
            </div>

            <div className="field-row">
              <span className="field-label">接口地址</span>
              <input
                className="field"
                value={ai.baseUrl}
                placeholder="粘贴服务商提供的接口地址"
                onChange={(e) => onChange({ ai: { ...ai, baseUrl: e.target.value } })}
              />
            </div>

            <div className="field-row">
              <span className="field-label">模型名称</span>
              <input
                className="field"
                value={ai.model}
                placeholder="填模型名称"
                onChange={(e) => onChange({ ai: { ...ai, model: e.target.value } })}
              />
            </div>

            <div className="field-row">
              <span className="field-label">密钥</span>
              <input
                className="field"
                type="password"
                value={ai.apiKey}
                placeholder="粘贴密钥"
                onChange={(e) => onChange({ ai: { ...ai, apiKey: e.target.value } })}
              />
            </div>
          </section>

          <section className="set-section wide">
            <div className="set-title">数据</div>
            <div className="set-row">
              <div>
                <div className="set-label">本地存放位置</div>
                <div className="set-hint">文章、收藏与翻译缓存都是本机上的数据文件。</div>
              </div>
            </div>
            <div className="data-path">{info?.dataDir || '—'}</div>

            <div className="set-row" style={{ marginTop: 6 }}>
              <div>
                <div className="set-label">本机自动备份</div>
                <div className="set-hint">
                  {info?.backupCount
                    ? `已经存了 ${info.backupCount} 份，最近一份：${info.backupLatest}`
                    : '每次启动会在这里留一份完整备份，书库被误删时可以整份取回。'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button className="btn btn-sm" onClick={onOpenBackup}>
                  打开备份文件夹
                </button>
                <button className="btn btn-sm" onClick={onRestoreBackup}>
                  用最近备份恢复
                </button>
              </div>
            </div>
            <div className="data-path">{info?.backupDir || '—'}</div>

            <div className="set-row" style={{ marginTop: 6 }}>
              <div>
                <div className="set-label">清理翻译缓存</div>
                <div className="set-hint">缓存让重复查词瞬间返回，清空后需联网重新查询。</div>
              </div>
              <button className="btn btn-sm" onClick={onClearCache}>
                清空缓存
              </button>
            </div>

            <div className="set-row">
              <div>
                <div className="set-label">导出收藏夹</div>
                <div className="set-hint">导出成表格，或导出成纯文字清单。</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-sm" onClick={() => onExport('csv')}>
                  表格
                </button>
                <button className="btn btn-sm" onClick={() => onExport('md')}>
                  清单
                </button>
              </div>
            </div>

            <div className="meta-line" style={{ marginTop: 8 }}>
              <span>页边 {info?.version || ''}</span>
              <span>·</span>
              <span>本地优先</span>
              <span>·</span>
              <span>翻译：有道词典 · 必应 · 谷歌 · 记忆库</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
