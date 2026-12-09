'use strict';

/**
 * Translation pipeline.
 *
 * Priority:
 *   word / phrase  -> Youdao dictionary (rich entries, phonetics, examples)
 *                  -> Google translate (gtx) as definition/translation fallback
 *   sentence       -> Google translate
 *   anything       -> MyMemory as last resort
 *
 * Results are cached on disk, so re-reading a word is instant and works offline.
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const TIMEOUT_MS = 6000;
const GOOGLE_TIMEOUT_MS = 3500;
const GOOGLE_HEAD_START_MS = 700;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolve with the first non-null value; resolve null once every task settled. */
function firstOk(tasks) {
  return new Promise((resolve) => {
    let pending = tasks.length;
    if (!pending) resolve(null);
    for (const task of tasks) {
      task
        .then((value) => {
          if (value) resolve(value);
        })
        .catch(() => undefined)
        .finally(() => {
          pending -= 1;
          if (pending === 0) resolve(null);
        });
    }
  });
}

function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeQuery(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'“”‘’(\[（【]+|[\s"'“”‘’)\]）】]+$/g, '')
    .trim();
}

function detectKind(text) {
  const value = text.trim();
  if (!value) return 'word';
  const words = value.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
  const endsLikeSentence = /[.!?。！？]$/.test(value);
  if (words.length <= 1) return 'word';
  if (words.length <= 6 && !endsLikeSentence) return 'phrase';
  return 'sentence';
}

/** Dictionary word classes arrive as "n." / "vt." — the interface is Chinese. */
const POS_LABELS = {
  n: '名词',
  v: '动词',
  vt: '及物动词',
  vi: '不及物动词',
  adj: '形容词',
  adv: '副词',
  prep: '介词',
  conj: '连词',
  pron: '代词',
  num: '数词',
  art: '冠词',
  int: '感叹词',
  aux: '助动词',
  modal: '情态动词',
  abbr: '缩写',
  pl: '复数',
  pref: '前缀',
  suf: '后缀',
};

function posLabel(pos) {
  const raw = String(pos || '').trim();
  if (!raw) return '';
  const key = raw.replace(/[.。·【】\[\]()（）\s]/g, '').toLowerCase();
  if (POS_LABELS[key]) return POS_LABELS[key];
  // Unknown Latin abbreviations are hidden rather than shown in English;
  // Chinese labels that a dictionary already provides are kept as they are.
  return /^[a-z.]+$/i.test(raw) ? '' : raw;
}

function splitSenses(line) {
  return String(line)
    .split(/[；;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseDefinitionLines(lines) {
  const entries = [];
  for (const raw of lines) {
    const line = stripTags(raw);
    if (!line) continue;
    const m = line.match(/^((?:[a-z]+\.|【[^】]+】|［[^］]+］)\s*)/i);
    if (m) {
      const pos = posLabel(m[1]);
      const body = line.slice(m[1].length).trim();
      const defs = splitSenses(body);
      if (defs.length) entries.push({ pos, defs });
    } else {
      entries.push({ pos: '', defs: splitSenses(line) });
    }
  }
  return entries;
}

function cleanExamples(pairs, limit = 2) {
  const out = [];
  for (const pair of pairs || []) {
    const en = stripTags(pair.sentence || pair['sentence-eng'] || '');
    const zh = stripTags(pair['sentence-translation'] || '');
    if (!en || !zh) continue;
    if (en.length > 240) continue;
    if (out.some((x) => x.en === en)) continue;
    out.push({ en, zh });
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchJson(url, options = {}, timeoutMs = TIMEOUT_MS) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'User-Agent': UA,
      Accept: 'application/json,text/plain,*/*',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ---------------------------------------------------------------- Youdao
async function youdaoLookup(term) {
  const url = `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(term)}&le=en`;
  const data = await fetchJson(url, { headers: { Referer: 'https://dict.youdao.com/' } });

  const word = data.ec && Array.isArray(data.ec.word) ? data.ec.word[0] : null;
  const simpleWord =
    data.simple && Array.isArray(data.simple.word) ? data.simple.word[0] : null;

  const lines = [];
  if (word && Array.isArray(word.trs)) {
    for (const tr of word.trs) {
      for (const item of tr.tr || []) {
        for (const line of (item.l && item.l.i) || []) lines.push(line);
      }
    }
  }

  const entries = parseDefinitionLines(lines);
  if (!entries.length) return null;

  const phonetic = {};
  const us = (simpleWord && simpleWord.usphone) || (word && word.usphone);
  const uk = (simpleWord && simpleWord.ukphone) || (word && word.ukphone);
  if (us) phonetic.us = us;
  if (uk) phonetic.uk = uk;

  const forms = [];
  if (word && Array.isArray(word.wfs)) {
    for (const wf of word.wfs) {
      if (wf.wf && wf.wf.name && wf.wf.value) forms.push({ name: wf.wf.name, value: wf.wf.value });
    }
  }

  const pairs =
    (data.blng_sents_part && data.blng_sents_part['sentence-pair']) || [];
  const examples = cleanExamples(pairs, 2);

  return { entries, phonetic, forms, examples };
}

// ---------------------------------------------------------------- Google
async function googleTranslate(text, { withDict = false, timeout = GOOGLE_TIMEOUT_MS } = {}) {
  const params = [
    'client=gtx',
    'sl=en',
    'tl=zh-CN',
    'dt=t',
    withDict ? 'dt=bd' : '',
    `q=${encodeURIComponent(text)}`,
  ]
    .filter(Boolean)
    .join('&');
  const data = await fetchJson(
    `https://translate.googleapis.com/translate_a/single?${params}`,
    { headers: { Referer: 'https://translate.google.com/' } },
    timeout
  );

  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('bad google payload');
  const translation = data[0]
    .filter((chunk) => Array.isArray(chunk) && typeof chunk[0] === 'string')
    .map((chunk) => chunk[0])
    .join('')
    .trim();
  if (!translation) throw new Error('empty google translation');

  let dictEntries = [];
  if (withDict && Array.isArray(data[1])) {
    for (const group of data[1]) {
      if (!Array.isArray(group)) continue;
      const pos = typeof group[0] === 'string' ? posLabel(group[0]) : '';
      const defs = Array.isArray(group[1]) ? group[1].filter(Boolean) : [];
      if (defs.length) dictEntries.push({ pos, defs });
    }
  }
  return { translation, dictEntries };
}

/** Keep the hover card short: "视为理所当然：假定…" -> "视为理所当然". */
function shortenDef(def) {
  const head = String(def).split(/[：:]/)[0].trim();
  return head && head.length >= 2 && head.length < String(def).length ? head : String(def);
}

// ---------------------------------------------------------------- Youdao phrase
// The dictionary endpoint covers single words well; idioms are covered by the
// suggest endpoint, which returns short Chinese explanations per phrase.
async function youdaoPhrase(term) {
  const url = `https://dict.youdao.com/suggest?num=5&ver=3.0&doctype=json&cache=false&le=en&q=${encodeURIComponent(
    term
  )}`;
  const data = await fetchJson(url, { headers: { Referer: 'https://dict.youdao.com/' } }, 2600);
  const entries = (data && data.data && data.data.entries) || [];
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/\.\.\./g, ' ')
      .replace(/[^a-z' -]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const target = norm(term);
  const hit =
    entries.find((e) => norm(e.entry) === target) ||
    entries.find((e) => {
      const key = norm(e.entry);
      return key && (target.startsWith(key) || key.startsWith(target));
    });
  if (!hit || !hit.explain) return null;

  const defs = String(hit.explain)
    .split(/[；;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!defs.length) return null;
  const head = defs[0].split(/[：:]/)[0].trim();
  return { head: head || defs[0], defs, entry: hit.entry };
}

// ---------------------------------------------------------------- MyMemory
const MM_LIMIT = 360;

function chunkForMyMemory(text, limit = MM_LIMIT) {
  if (text.length <= limit) return [text];
  const parts = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('. ', limit);
    if (cut < 40) cut = rest.lastIndexOf('; ', limit);
    if (cut < 40) cut = rest.lastIndexOf(' ', limit);
    if (cut < 40) cut = limit;
    parts.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter(Boolean);
}

async function myMemoryTranslate(text) {
  const chunks = chunkForMyMemory(text);
  const out = [];
  for (const chunk of chunks) {
    const data = await fetchJson(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=en|zh-CN`,
      { headers: { Referer: 'https://mymemory.translated.net/' } }
    );
    const value = data && data.responseData && data.responseData.translatedText;
    if (!value || /MYMEMORY WARNING/i.test(value)) throw new Error('mymemory failed');
    out.push(stripTags(value));
  }
  if (!out.length) throw new Error('mymemory failed');
  return out.join(' ');
}

// ---------------------------------------------------------------- Bing
// The public Bing translator endpoint is free, needs no key and is reachable
// from mainland China, where translate.googleapis.com is blocked and MyMemory
// runs out of its daily quota quickly. One page load gives us the IG id plus a
// short lived abuse-prevention token; no token means we simply ask for a new
// page.
const BING_HOSTS = ['cn.bing.com', 'www.bing.com'];
const BING_TTL = 8 * 60 * 1000;
let bingSession = null;
let bingOpening = null;

function resetBingSession() {
  bingSession = null;
  bingOpening = null;
}

async function getBingSession(host, force = false) {
  if (!force && bingSession && bingSession.host === host && Date.now() - bingSession.at < BING_TTL) {
    return bingSession;
  }
  if (bingOpening) return bingOpening;
  bingOpening = openBingSession(host)
    .then((session) => {
      bingSession = session;
      return session;
    })
    .finally(() => {
      bingOpening = null;
    });
  return bingOpening;
}

async function openBingSession(host) {
  const res = await fetch(`https://${host}/translator`, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok && res.status >= 400) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const ig = /IG:"([^"]+)"/.exec(html)?.[1];
  const helper = /params_AbusePreventionHelper\s*=\s*\[([^\]]+)\]/.exec(html)?.[1];
  if (!ig || !helper) throw new Error('bing page changed');
  const parts = helper.split(',').map((part) => part.trim().replace(/^"|"$/g, ''));
  const iid = /data-iid="([^"]+)"/.exec(html)?.[1] || 'translator.5023';
  const cookies = (res.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  return { host, ig, iid, key: parts[0], token: parts[1], cookies, at: Date.now() };
}

async function bingTranslateOnce(text) {
  let lastError = null;
  for (const host of BING_HOSTS) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const session = await getBingSession(host, attempt > 0);
        const body = new URLSearchParams({
          fromLang: 'en',
          to: 'zh-Hans',
          text,
          token: session.token,
          key: session.key,
        });
        const res = await fetch(
          `https://${host}/ttranslatev3?isVertical=1&IG=${encodeURIComponent(session.ig)}&IID=${encodeURIComponent(session.iid)}.1`,
          {
            method: 'POST',
            headers: {
              'User-Agent': UA,
              'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
              'Content-Type': 'application/x-www-form-urlencoded',
              Referer: `https://${host}/translator`,
              Origin: `https://${host}`,
              ...(session.cookies ? { Cookie: session.cookies } : {}),
            },
            body,
            signal: AbortSignal.timeout(7000),
          }
        );
        if (res.status === 429) {
          lastError = new Error('HTTP 429');
          await delay(900);
          continue;
        }
        if (!res.ok) {
          lastError = new Error(`HTTP ${res.status}`);
          continue;
        }
        const raw = await res.text();
        if (!raw) {
          lastError = new Error('empty payload');
          resetBingSession();
          continue;
        }
        const data = JSON.parse(raw);
        const value = data?.[0]?.translations?.[0]?.text;
        if (!value) {
          lastError = new Error('bad payload');
          resetBingSession();
          continue;
        }
        return stripTags(String(value)).trim();
      } catch (err) {
        lastError = err;
        resetBingSession();
      }
    }
  }
  throw lastError || new Error('bing failed');
}

// ---------------------------------------------------------------- pipeline
async function translate(text, { force = false } = {}) {
  const query = normalizeQuery(text);
  if (!query) return { ok: false, error: '没有选中任何内容' };
  if (query.length > 1200) return { ok: false, error: '选中的内容太长了（上限 1200 字符）' };

  const kind = detectKind(query);
  const key = `${kind}:${query.toLowerCase()}`;
  const cached = store.getCachedTranslation(key);
  if (cached && !force) {
    return { ok: true, result: { ...cached.result, cached: true, provider: cached.result.provider } };
  }

  const started = Date.now();
  const errors = [];
  let result = null;

  if (kind !== 'sentence') {
    try {
      const yd = await youdaoLookup(query);
      if (yd) {
        const translation = yd.entries
          .flatMap((e) => e.defs)
          .slice(0, 4)
          .join('；');
        const first = yd.entries[0];
        const brief = first
          ? `${first.pos ? `${first.pos} ` : ''}${first.defs.slice(0, 3).map(shortenDef).join('；')}`
          : translation;
        result = {
          query,
          kind,
          translation,
          brief,
          entries: yd.entries,
          phonetic: yd.phonetic,
          forms: yd.forms,
          examples: yd.examples,
          provider: 'youdao',
          cached: false,
        };
      }
    } catch (err) {
      errors.push(`youdao: ${err.message}`);
    }
  }

  // Bing first for sentences: free, no key, and it answers where Google is
  // blocked and MyMemory has spent its daily quota.
  if (!result && kind === 'sentence') {
    try {
      const bing = await bingTranslateOnce(query);
      result = {
        query,
        kind,
        translation: bing,
        brief: bing,
        entries: [],
        phonetic: {},
        forms: [],
        examples: [],
        provider: 'bing',
        cached: false,
      };
    } catch (err) {
      errors.push(`bing: ${err.message}`);
    }
  }

  // Google usually gives the best phrasing, but it is unreachable on some
  // networks. Run it alongside MyMemory and let whichever answers first win,
  // with a short head start for Google so quality wins when both are fast.
  if (!result) {
    const googleTask = (async () => {
      try {
        const g = await googleTranslate(query, { withDict: kind !== 'sentence' });
        return {
          query,
          kind,
          translation: g.translation,
          brief: g.translation,
          entries: g.dictEntries,
          phonetic: {},
          forms: [],
          examples: [],
          provider: 'google',
          cached: false,
        };
      } catch (err) {
        errors.push(`google: ${err.message}`);
        return null;
      }
    })();

    const myMemoryTask = (async () => {
      try {
        const mm = await myMemoryTranslate(query);
        return {
          query,
          kind,
          translation: mm,
          brief: mm,
          entries: [],
          phonetic: {},
          forms: [],
          examples: [],
          provider: 'mymemory',
          cached: false,
        };
      } catch (err) {
        errors.push(`mymemory: ${err.message}`);
        return null;
      }
    })();

    const generic = firstOk([googleTask, delay(GOOGLE_HEAD_START_MS).then(() => myMemoryTask)]);

    if (kind === 'phrase') {
      const phraseTask = youdaoPhrase(query).catch((err) => {
        errors.push(`youdao-phrase: ${err.message}`);
        return null;
      });
      const quick = await Promise.race([phraseTask, delay(1500).then(() => null)]);
      if (quick) {
        result = {
          query,
          kind,
          translation: quick.defs.join('；'),
          brief: quick.head,
          entries: [{ pos: '', defs: quick.defs }],
          phonetic: {},
          forms: [],
          examples: [],
          provider: 'youdao',
          cached: false,
        };
      }
    }

    if (!result) result = await generic;
  }

  // Last resort for words and phrases when Youdao, Google and MyMemory all fail.
  if (!result) {
    try {
      const bing = await bingTranslateOnce(query);
      result = {
        query,
        kind,
        translation: bing,
        brief: bing,
        entries: [],
        phonetic: {},
        forms: [],
        examples: [],
        provider: 'bing',
        cached: false,
      };
    } catch (err) {
      errors.push(`bing: ${err.message}`);
    }
  }

  if (!result) {
    return {
      ok: false,
      error: '翻译服务暂时不可用，请检查网络后重试。',
      detail: errors.join(' | '),
    };
  }

  result.latency = Date.now() - started;
  if (!force) store.putCachedTranslation(key, result);
  return { ok: true, result };
}

// ---------------------------------------------------------------- AI explain
function extractJson(text) {
  const raw = String(text || '').trim();
  try {
    return JSON.parse(raw);
  } catch {
    /* fall through */
  }
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1]);
    } catch {
      /* ignore */
    }
  }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch {
      /* ignore */
    }
  }
  return null;
}

async function aiExplain({ term, context, translation, settings }) {
  const ai = (settings && settings.ai) || {};
  if (!ai.apiKey) {
    return { ok: false, error: '还没有填写 API Key，请到「设置 → AI 精解」配置。' };
  }
  const baseUrl = String(ai.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const model = ai.model || 'deepseek-chat';

  const prompt = [
    `单词或短语：${term}`,
    translation ? `已有词典释义：${translation}` : '',
    context ? `它出现的上下文：${context}` : '',
    '',
    '请以英语精读老师的身份讲解，面向中文母语者，只输出 JSON，不要输出其他文字：',
    '{"meaning":"在该语境中的准确含义（一句话，中文）","nuance":"语感、搭配或易混点的精炼说明（一到两句）","example":{"en":"一个地道的英文例句","zh":"中文译文"}}',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ai.apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: 600,
      messages: [
        { role: 'system', content: '你是一位严谨、简洁的英语精读老师。' },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    return { ok: false, error: `AI 接口返回 ${res.status}${body ? `：${body.slice(0, 160)}` : ''}` };
  }

  const data = await res.json();
  const content =
    data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : '';
  const parsed = extractJson(content);
  if (!parsed) return { ok: false, error: 'AI 返回的内容无法解析，请稍后重试。' };

  return {
    ok: true,
    result: {
      meaning: String(parsed.meaning || ''),
      nuance: String(parsed.nuance || ''),
      example: {
        en: String((parsed.example && parsed.example.en) || ''),
        zh: String((parsed.example && parsed.example.zh) || ''),
      },
      model,
    },
  };
}

let store = null;
function attachStore(s) {
  store = s;
}

module.exports = { attachStore, translate, aiExplain, detectKind, normalizeQuery };
