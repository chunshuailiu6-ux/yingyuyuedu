'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

// 扫描件没有文字层，只能靠离线 OCR（tesseract.js + 打包进安装包的语言包）。
// 语言包放在 userData\tessdata 里，第一次用时从 resources（打包后）或 node_modules（开发时）拷过去。
const LANG_FILES = {
  eng: 'eng.traineddata.gz',
  chi_sim: 'chi_sim.traineddata.gz',
};
const DATA_VERSIONS = { eng: '4.0.0_best_int', chi_sim: '4.0.0_best_int' };
// 两个引擎轮流干：整本扫描件几十页时，单引擎排队太慢
const POOL_SIZE = 2;

const slots = Array.from({ length: POOL_SIZE }, () => ({
  worker: null,
  lang: '',
  chain: Promise.resolve(),
  pending: 0,
}));

function tessdataDir() {
  const dir = path.join(app.getPath('userData'), 'tessdata');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sourceDir(lang) {
  if (app.isPackaged) return path.join(process.resourcesPath, 'tessdata');
  try {
    const pkg = path.dirname(require.resolve(`@tesseract.js-data/${lang}`));
    return path.join(pkg, DATA_VERSIONS[lang] || '4.0.0_best_int');
  } catch {
    return path.join(process.resourcesPath || '', 'tessdata');
  }
}

function ensureLangFile(lang) {
  const target = path.join(tessdataDir(), LANG_FILES[lang]);
  if (fs.existsSync(target)) return target;
  const from = path.join(sourceDir(lang), LANG_FILES[lang]);
  if (!fs.existsSync(from)) return '';
  fs.copyFileSync(from, target);
  return target;
}

async function workerFor(slot, lang) {
  const wanted = lang || 'eng';
  if (slot.worker && slot.lang === wanted) return slot.worker;
  if (slot.worker) {
    const old = slot.worker;
    slot.worker = null;
    slot.lang = '';
    await old.terminate().catch(() => {});
  }
  const { createWorker } = require('tesseract.js');
  const langs = wanted.split('+').filter((code) => LANG_FILES[code]);
  for (const code of langs) ensureLangFile(code);
  slot.worker = await createWorker(langs.length ? langs.join('+') : 'eng', 1, {
    langPath: tessdataDir(),
    cachePath: path.join(tessdataDir(), 'cache'),
    gzip: true,
    logger: () => {},
  });
  slot.lang = wanted;
  return slot.worker;
}

function collectWords(data) {
  const words = [];
  for (const block of data.blocks || []) {
    for (const paragraph of block.paragraphs || []) {
      for (const line of paragraph.lines || []) {
        for (const word of line.words || []) {
          const text = (word.text || '').trim();
          if (!text) continue;
          if (typeof word.confidence === 'number' && word.confidence < 30) continue;
          words.push({
            text,
            x0: word.bbox.x0,
            y0: word.bbox.y0,
            x1: word.bbox.x1,
            y1: word.bbox.y1,
          });
        }
      }
    }
  }
  return words;
}

/** 挑一个最合适的引擎：语言对得上、还空着的优先，其次排队最少的 */
function pickSlot(lang) {
  const wanted = lang || 'eng';
  const ready = slots.filter((slot) => slot.worker && slot.lang === wanted);
  if (ready.length) return ready.reduce((a, b) => (a.pending <= b.pending ? a : b));
  const idle = slots.find((slot) => !slot.worker && slot.pending === 0);
  if (idle) return idle;
  return slots.reduce((a, b) => (a.pending <= b.pending ? a : b));
}

/** 识别一张位图，返回词和它们的像素框。每个引擎串行，两个引擎并行。 */
function recognize(buffer, lang) {
  const wanted = lang || 'eng';
  const slot = pickSlot(wanted);
  slot.pending += 1;
  const task = async () => {
    const started = Date.now();
    const engine = await workerFor(slot, wanted);
    const { data } = await engine.recognize(buffer, {}, { blocks: true, text: false });
    return { words: collectWords(data), ms: Date.now() - started };
  };
  const run = slot.chain.then(task, task);
  slot.chain = run.then(
    () => {},
    () => {}
  );
  run.then(
    () => {
      slot.pending -= 1;
    },
    () => {
      slot.pending -= 1;
    }
  );
  return run;
}

async function shutdown() {
  await Promise.all(
    slots.map(async (slot) => {
      const old = slot.worker;
      slot.worker = null;
      slot.lang = '';
      if (old) await old.terminate().catch(() => {});
    })
  );
}

module.exports = { recognize, shutdown, tessdataDir };
