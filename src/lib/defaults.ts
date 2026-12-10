import type { Settings } from '../types';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'plain',
  // 默认跟每日英语听力一样：单栏，滚轮上下滚动
  layout: 'scroll',
  // 紧凑排版：一行英文 + 下面一行中文，行距和段距都收窄
  fontSize: 17,
  lineHeight: 1.5,
  measure: 68,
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
