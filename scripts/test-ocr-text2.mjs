// 纯中文 / 纯英文 / 中英混排 三种情况
import { linesToDocument, wordsToLines } from '../src/lib/ocrText.ts';
const w = (text, x, y, x1, y1) => ({ text, x0: x, y0: y, x1, y1, confidence: 90 });
const rows = [];
const cn = ['2020', '年', '全', '国', '硕', '士', '研', '究', '生', '招', '生', '考', '试'];
let x = 100;
for (const ch of cn) { rows.push(w(ch, x, 100, x + 18, 120)); x += 18; }
for (let i = 0; i < 10; i += 1) rows.push(w('第' + i, 100, 140, 118, 160));
console.log('纯中文', JSON.stringify(linesToDocument([wordsToLines(rows)])));
const en = [];
const words = 'Every reader keeps a private library even when the shelves are empty'.split(' ');
let ex = 100;
for (const word of words) { en.push(w(word, ex, 100, ex + word.length * 8, 118)); ex += word.length * 8 + 6; }
en.push(w('每', 100, 130, 118, 148)); en.push(w('个', 120, 130, 138, 148)); en.push(w('读', 140, 130, 158, 148)); en.push(w('者', 160, 130, 178, 148));
console.log('中英', JSON.stringify(linesToDocument([wordsToLines(en)])));
