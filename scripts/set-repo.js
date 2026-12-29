#!/usr/bin/env node
/* node scripts/set-repo.js <owner>/<repo> [publisher]
 * Writes the repository, bugs and homepage fields of package.json (and the publisher, if given). */
const fs = require('fs'), path = require('path');
const [slug, publisher] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(slug || '')) { console.error('Использование: node scripts/set-repo.js <владелец>/<репозиторий> [publisher]'); process.exit(1); }
const file = path.join(__dirname, '..', 'package.json');
const pj = JSON.parse(fs.readFileSync(file, 'utf8'));
pj.repository = { type: 'git', url: `https://github.com/${slug}.git` };
pj.bugs = { url: `https://github.com/${slug}/issues` };
pj.homepage = `https://github.com/${slug}#readme`;
if (publisher) pj.publisher = publisher;
fs.writeFileSync(file, JSON.stringify(pj, null, 2) + '\n');
console.log('package.json обновлён:', pj.repository.url + (publisher ? ', publisher=' + publisher : ''));
