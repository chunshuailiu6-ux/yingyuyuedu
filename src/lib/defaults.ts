import type { Settings } from '../types';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'plain',
  // 紧凑排版：一行英文 + 下面一行中文，行距和段距都收窄
  fontSize: 17,
  lineHeight: 1.68,
  measure: 52,
  hoverLookup: false,
  bilingual: true,
  ttsRate: 0.92,
  ai: {
    enabled: false,
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: '',
  },
};
