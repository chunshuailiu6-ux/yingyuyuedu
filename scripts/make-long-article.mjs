import fs from 'node:fs';

// Deterministic long English article for two-column / pagination tests.
const paragraphs = [
  'The Quiet Architecture of Attention',
  'Every morning, before the city has decided what kind of day it will be, there is a short window in which nothing is demanded of you. The light is flat, the street is still, and the mind, still unclaimed, drifts toward whatever it was already thinking about the night before.',
  'Reading is a slow technology. It asks for a chair, a lamp, and the willingness to be detained by a single paragraph long enough for the argument to arrive. Speed is not a virtue here; attention is.',
  'Languages are not learned from lists. They are learned in context, at the moment a word stops being a definition and becomes a gesture. A dictionary tells you what a word can mean; a sentence tells you what it is doing.',
  'So keep a pencil near. Mark the sentence that made you pause. The mark is not for the book; it is for the reader you will be in six months, who will have forgotten everything except that something here mattered.',
  'A reader who annotates is not decorating the page. The marks are a record of where the argument caught, where the prose resisted, where an idea arrived half-formed and needed a second visit.',
  'Attention is not a spotlight but a hand that keeps returning to the same sentence. The eye moves first; the mind arrives later. Between those two events there is a small, teachable silence.',
  'Two columns let a wide window breathe. The eye travels down one column and then begins again at the top of the next, and the pause at the end of a column is a natural place to think. A single wide line, by contrast, makes the eye travel so far that it forgets where it started.',
  'A library is not a shelf of finished books. It is a record of the hours you gave to them, and the hours are the only thing that cannot be bought back at a discount.',
  'Pagination is a promise. It tells the reader that nothing has been lost between one screen and the next, that the last line of a column is followed by the first line of the next column and not by silence. Break that promise once and the reader stops trusting the page.',
  'A wheel is a small mechanical contract too. One turn should move the text by exactly one measure; two turns should move it by two. If a turn is silently swallowed, the reader cannot tell whether the text ended or the application hesitated.',
  'The margin is not empty. It holds the reader: the questions that were not answered, the words that were looked up twice, the sentences that were copied into a notebook at midnight because they seemed, at that hour, to be addressed personally.',
  'Good typography is invisible until it fails. A dropped line, a column that ends mid-hyphen, a paragraph split across a page break in the wrong place: each one costs a small amount of comprehension, and the costs add up.',
  'What makes a reader return to a text is rarely the argument. It is the texture: the sentence that slows down exactly where the idea is difficult, the example that arrives before the abstraction, the paragraph that ends before it has finished explaining.',
  'So the page should be quiet. No ornaments, no gradients, no shadows pretending to be paper. Black on white, a comfortable measure, one line of Chinese under each English sentence for the difficult passages, and the rest left alone.',
];

const body = paragraphs.slice(1);
const text = [paragraphs[0], '', ...body.flatMap((p) => [p, '']), ...body.flatMap((p) => [p, '']), ...body.flatMap((p) => [p, ''])].join('\n');
fs.writeFileSync('test-pdfs/long-article.txt', text, 'utf8');
const words = text.trim().split(/\s+/).length;
console.log('long-article.txt:', words, 'words,', text.split(/\n{2,}/).filter((p) => p.trim()).length, 'paragraphs');
