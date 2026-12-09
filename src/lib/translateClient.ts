import { api } from './api';
import type { TranslationResult } from '../types';

const cache = new Map<string, TranslationResult>();
const inflight = new Map<string, Promise<TranslationResult>>();

function keyOf(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

export async function translateText(text: string, force = false): Promise<TranslationResult> {
  const key = keyOf(text);
  if (!key) throw new Error('没有可翻译的内容');
  if (!force && cache.has(key)) return cache.get(key)!;
  const running = inflight.get(key);
  if (running) return running;

  const task = (async () => {
    const res = await api.translate({ text, force });
    if (!res.ok || !res.result) throw new Error(res.error || '翻译失败');
    cache.set(key, res.result);
    return res.result;
  })().finally(() => inflight.delete(key));

  inflight.set(key, task);
  return task;
}

export function cachedTranslation(text: string): TranslationResult | undefined {
  return cache.get(keyOf(text));
}

export function clearMemoryCache(): void {
  cache.clear();
}
