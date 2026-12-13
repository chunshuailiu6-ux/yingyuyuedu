export type HighlightColor = 'ochre' | 'sage' | 'sky' | 'rose';

export type LookupKind = 'word' | 'phrase' | 'sentence';

/** PDF 上的高亮按「页内相对坐标」保存，缩放/换窗口都不会跑位 */
export interface HlRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Highlight {
  id: string;
  pi: number;
  start: number;
  end: number;
  color: HighlightColor;
  text: string;
  note?: string;
  createdAt: number;
  /** PDF 原文：第几页（从 0 开始）与高亮矩形（0~1 的比例） */
  page?: number;
  rects?: HlRect[];
}

export type ArticleKind = 'text' | 'pdf';

export interface Article {
  id: string;
  title: string;
  source: string;
  /** pdf: 阅读页按 PDF 原样显示；text: 重排成一句英文一句中文 */
  kind?: ArticleKind;
  pdfFile?: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  paragraphs: string[];
  /** Paragraph-aligned Chinese text that shipped with the document (bilingual PDFs). */
  translations?: string[];
  highlights: Highlight[];
  progress: number;
  wordCount: number;
  pages?: number;
}

export interface ArticleMeta {
  id: string;
  title: string;
  source: string;
  kind?: ArticleKind;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  wordCount: number;
  paragraphCount: number;
  progress: number;
  highlightCount: number;
  noteCount: number;
  excerpt: string;
  pages?: number;
}

export interface Favorite {
  id: string;
  term: string;
  kind: LookupKind;
  translation: string;
  phonetic: string;
  context: string;
  articleId: string;
  articleTitle: string;
  note: string;
  createdAt: number;
}

export interface FavoriteDraft {
  term: string;
  kind: LookupKind;
  translation?: string;
  phonetic?: string;
  context?: string;
  articleId?: string;
  articleTitle?: string;
}

export interface DefEntry {
  pos: string;
  defs: string[];
}

export interface TranslationResult {
  query: string;
  kind: LookupKind;
  translation: string;
  brief?: string;
  entries: DefEntry[];
  phonetic: { us?: string; uk?: string };
  forms: { name: string; value: string }[];
  examples: { en: string; zh: string }[];
  provider: 'youdao' | 'google' | 'mymemory' | string;
  cached?: boolean;
  latency?: number;
}

export interface AiNote {
  meaning: string;
  nuance: string;
  example: { en: string; zh: string };
  model: string;
}

export interface Settings {
  theme: 'plain' | 'paper' | 'night';
  layout: 'scroll' | 'paged';
  fontSize: number;
  lineHeight: number;
  measure: number;
  hoverLookup: boolean;
  bilingual: boolean;
  ttsRate: number;
  /** 扫描件识别用的语言包：eng 或 eng+chi_sim */
  ocrLang?: string;
  /** 扫描件识别时把页面重画到多宽（像素），越大越准也越慢 */
  ocrWidth?: number;
  ai: {
    enabled: boolean;
    baseUrl: string;
    model: string;
    apiKey: string;
  };
}

export interface AppInfo {
  version: string;
  dataDir: string;
  /** 自动备份落在隔壁目录，数据被误删时可以从这里取回。 */
  backupDir?: string;
  backupCount?: number;
  backupLatest?: string;
  platform: string;
  isDev: boolean;
}

export interface ImportedFile {
  name: string;
  path: string;
  ext?: string;
  text?: string;
  /** Filled in by the main process for PDFs, which cannot be read as text. */
  paragraphs?: string[];
  title?: string;
  pages?: number;
  /** pdf: 原件已复制进数据目录，阅读页按原样渲染 */
  kind?: ArticleKind;
  pdfFile?: string;
  error?: string;
}

export interface OcrWord {
  text: string;
  /** 位图里的像素框 */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrPageResult {
  words?: OcrWord[];
  width?: number;
  height?: number;
  ms?: number;
  cached?: boolean;
  error?: string;
}

export interface NativeApi {
  info(): Promise<AppInfo>;
  articles: {
    list(): Promise<ArticleMeta[]>;
    get(id: string): Promise<Article | null>;
    create(payload: {
      title: string;
      text?: string;
      paragraphs?: string[];
      translations?: string[];
      source?: string;
      pages?: number;
      kind?: ArticleKind;
      pdfFile?: string;
    }): Promise<Article>;
    update(id: string, patch: Partial<Article>): Promise<Article | null>;
    remove(id: string): Promise<boolean>;
  };
  favorites: {
    list(): Promise<Favorite[]>;
    add(fav: FavoriteDraft): Promise<{ duplicate: boolean; favorite: Favorite; list: Favorite[] }>;
    remove(id: string): Promise<Favorite[]>;
    update(id: string, patch: Partial<Favorite>): Promise<Favorite[]>;
    export(format: 'csv' | 'md'): Promise<{ ok: boolean; path?: string; canceled?: boolean }>;
  };
  settings: {
    get(): Promise<Settings>;
    set(patch: Partial<Settings>): Promise<Settings>;
  };
  translate(payload: { text: string; force?: boolean }): Promise<{ ok: boolean; result?: TranslationResult; error?: string; detail?: string }>;
  aiExplain(payload: { term: string; context?: string; translation?: string }): Promise<{ ok: boolean; result?: AiNote; error?: string }>;
  clearCache(): Promise<boolean>;
  importFiles(): Promise<ImportedFile[]>;
  readDropped(paths: string[]): Promise<ImportedFile[]>;
  /** PDF 原件字节，阅读页按原样渲染 */
  pdfData(id: string): Promise<{ data?: Uint8Array; size?: number; name?: string; error?: string } | null>;
  /** pdf.js 要用的 CMap / 标准字体文件（打包后在 asar 里，按名字取） */
  pdfAsset(payload: { kind: 'cmaps' | 'standard_fonts'; name: string }): Promise<Uint8Array | null>;
  /** 扫描件按页离线识别：传这一页的位图，拿回词和词框（已识别过的走本地缓存） */
  ocrPage(payload: {
    articleId: string;
    page: number;
    image: Uint8Array;
    width: number;
    height: number;
    lang?: string;
  }): Promise<OcrPageResult>;
  pathForFile(file: File): string;
  openBackup(): Promise<string>;
  backupNow(): Promise<{ dir: string; snapshots: number; latest: string; created: string | null }>;
  restoreBackup(): Promise<{
    ok: boolean;
    snapshot?: string;
    articles?: number;
    safety?: string;
    error?: string;
  }>;
  exportFavorites(format: 'csv' | 'md'): Promise<{ ok: boolean; path?: string; canceled?: boolean }>;
  copy(text: string): Promise<boolean>;
  openExternal(url: string): Promise<boolean>;
  win: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<boolean>;
    close(): Promise<void>;
    isMaximized(): Promise<boolean>;
    onMaximized(cb: (value: boolean) => void): () => void;
  };
}
