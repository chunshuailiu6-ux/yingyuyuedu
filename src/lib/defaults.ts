import type { Settings } from '../types';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'plain',
  fontSize: 19,
  lineHeight: 1.9,
  measure: 58,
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
