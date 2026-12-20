const fs = require('node:fs');
const path = require('node:path');
const { createHighlighter } = require('../shinsegae-highlights');
const root = path.join(__dirname, '..');
async function main() {
  const payload = JSON.parse(fs.readFileSync(path.join(root, 'floor-images.json'), 'utf8'));
  const highlighter = createHighlighter(root);
  try {
    for (const code of Object.keys(payload.data).filter(code => code.startsWith('SC'))) {
      payload.data[code] = await highlighter.enrich(code, payload.data[code], payload.data[code]);
    }
  } finally { await highlighter.close(); }
  fs.writeFileSync(path.join(root, 'floor-images.json'), JSON.stringify(payload, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
