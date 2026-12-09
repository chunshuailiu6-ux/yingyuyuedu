import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
pkg.version = '1.2.7';
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');

let readme = fs.readFileSync('README.md', 'utf8');
readme = readme.replace(/1\.2\.6\.exe/g, '1.2.7.exe');
fs.writeFileSync('README.md', readme);
console.log('version:', pkg.version);
