// 单元测试：行 → 段落 / 译文配对
import { linesToDocument, wordsToLines } from '../src/lib/ocrText.ts';

const word = (text, x, y, x1, y1) => ({ text, x0: x, y0: y, x1, y1, confidence: 90 });

// 1) 英文段 + 中文译文行
const words = [
  word('Every', 100, 100, 150, 118), word('reader', 160, 100, 220, 118), word('keeps', 230, 100, 285, 118),
  word('每', 100, 130, 118, 148), word('个', 120, 130, 138, 148), word('读', 140, 130, 158, 148), word('书', 160, 130, 178, 148), word('人', 180, 130, 198, 148),
  word('Reading', 100, 170, 170, 188), word('is', 180, 170, 195, 188), word('slow.', 200, 170, 250, 188),
  word('阅', 100, 200, 118, 218), word('读', 120, 200, 138, 218), word('很', 140, 200, 158, 218), word('慢', 160, 200, 178, 218), word('。', 180, 200, 198, 218),
];
const doc = linesToDocument([wordsToLines(words)]);
console.log(JSON.stringify(doc, null, 1));
