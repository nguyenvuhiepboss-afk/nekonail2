import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = dirnameSafe(fileURLToPath(import.meta.url));
const WEBSITE_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(WEBSITE_DIR, 'dist');
const HEADERS_PATH = path.join(WEBSITE_DIR, 'public/_headers');

function dirnameSafe(p) {
  return path.dirname(p);
}

function walkHtml(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkHtml(full));
    } else if (entry.name.endsWith('.html')) {
      results.push(full);
    }
  }
  return results;
}

describe('Cloudflare Pages CSP headers', () => {
  it('covers every inline executable script across built HTML files', () => {
    assert.ok(fs.existsSync(DIST_DIR), 'dist/ must exist before verifying CSP hashes');
    const headersText = fs.readFileSync(HEADERS_PATH, 'utf8');
    const cspLine = headersText.split('\n').find(line => line.trim().startsWith('Content-Security-Policy:')) ?? '';
    const scriptSrc = cspLine.match(/script-src\s+([^;]+)/)?.[1] ?? '';
    assert.ok(scriptSrc.length > 0, 'Missing script-src directive in public/_headers');
    assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'script-src must not allow unsafe-inline');

    const htmlFiles = walkHtml(DIST_DIR);
    assert.ok(htmlFiles.length > 0, 'No HTML files found in dist/');

    const missing = [];
    for (const file of htmlFiles) {
      const html = fs.readFileSync(file, 'utf8');
      for (const match of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
        const attrs = match[1];
        if (/\bsrc\s*=/.test(attrs)) continue;
        if (/type\s*=\s*["'](?:application\/ld\+json|application\/json)["']/.test(attrs)) continue;
        const hash = `'sha256-${createHash('sha256').update(match[2], 'utf8').digest('base64')}'`;
        if (!scriptSrc.includes(hash)) {
          missing.push(`${path.relative(DIST_DIR, file)}: missing ${hash}`);
        }
      }
    }

    assert.deepEqual(missing, []);
  });
});
