#!/usr/bin/env node
// The user guide (docs/user/*.md) for the in-app help: one source for GitHub and for "?" in the plugin.
// Writes src/generated/userDocs.ts (committed, so a plain build needs nothing else) and checks the links
// between pages with the app's own heading rule (src/domain/helpLinks.ts).
//
//   node scripts/gen-user-docs.mjs           write src/generated/userDocs.ts
//   node scripts/gen-user-docs.mjs --check   exit 1 if it is out of date or a link is broken (npm run check)

import {existsSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildUserDocs, checkLinks, renderUserDocsTs} from './lib/userDocs.mjs';
import {importTs} from './lib/tsModule.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = join(ROOT, 'docs', 'user');
const OUT = join(ROOT, 'src', 'generated', 'userDocs.ts');
const check = process.argv.includes('--check');

const read = path => readFileSync(path, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
const files = readdirSync(DOCS)
  .filter(f => f.endsWith('.md'))
  .sort()
  .map(f => ({id: f.slice(0, -3), markdown: read(join(DOCS, f))}));

const {pageAnchors} = await importTs(join(ROOT, 'src', 'domain', 'helpLinks.ts'));
const broken = checkLinks(files, pageAnchors);
if (broken.length) {
  console.error(`Broken help links:\n  ${broken.join('\n  ')}`);
  process.exit(1);
}

const ts = renderUserDocsTs(buildUserDocs(files));
const current = existsSync(OUT) ? read(OUT) : null;
if (check) {
  if (current !== ts) {
    console.error('src/generated/userDocs.ts is out of date: run npm run gen-docs and commit it.');
    process.exit(1);
  }
  console.log(`help: ${files.length} pages, links ok`);
} else if (current !== ts) {
  writeFileSync(OUT, ts, 'utf8');
  console.log(`wrote src/generated/userDocs.ts (${files.length} pages)`);
} else {
  console.log('src/generated/userDocs.ts is current');
}
