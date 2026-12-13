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

let worker = null;
let workerLang = '';
let queue = Promise.resolve();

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

async function getWorker(lang) {
  const wanted = lang || 'eng';
  if (worker && workerLang === wanted) return worker;
  if (worker) {
    const old = worker;
    worker = null;
    await old.terminate().catch(() => {});
  }
  const { createWorker } = require('tesseract.js');
  const langs = wanted.split('+').filter((code) => LANG_FILES[code]);
  for (const code of langs) ensureLangFile(code);
  worker = await createWorker(langs.length ? langs.join('+') : 'eng', 1, {
    langPath: tessdataDir(),
    cachePath: path.join(tessdataDir(), 'cache'),
    gzip: true,
    logger: () => {},
  });
  workerLang = wanted;
  return worker;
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

/** 识别一张位图，返回词和它们的像素框。串行执行，避免同一个 worker 被并发调用。 */
function recognize(buffer, lang) {
  const task = async () => {
    const started = Date.now();
    const engine = await getWorker(lang);
    const { data } = await engine.recognize(buffer, {}, { blocks: true, text: false });
    return { words: collectWords(data), ms: Date.now() - started };
  };
  const run = queue.then(task, task);
  queue = run.then(
    () => {},
    () => {}
  );
  return run;
}

async function shutdown() {
  if (!worker) return;
  const old = worker;
  worker = null;
  workerLang = '';
  await old.terminate().catch(() => {});
}

module.exports = { recognize, shutdown, tessdataDir };
