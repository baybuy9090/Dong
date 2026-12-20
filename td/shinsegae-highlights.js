const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { BRAND_PATTERNS } = require('./crawler');
const VERSION = 2;
const extraAliases = {
  '폴로': ['POLO', 'POLORALPHLAUREN', '폴로랄프로렌'], '라코스테': ['LACOSTE'], '빈폴': ['BEANPOLE'],
  '헤지스': ['HAZZYS'], '헨리코튼': ['HENRYCOTTONS'], '타미힐피거': ['TOMMYHILFIGER', 'TOMMY'],
  '브룩스브라더스': ['BROOKSBROTHERS'], '에디션': ['EDITION'], '페라로밀라노': ['FERRARO'],
  '지이크': ['SIEG'], '올젠': ['OLZEN'], '앤드지': ['ANDZ'], '지오지아': ['ZIOZIA'],
  '커스텀멜로우': ['CUSTOMELLOW'], '시리즈': ['SERIES'], '갤럭시라이프스타일': ['GALAXYLIFESTYLE'],
};
const normalize = value => String(value).normalize('NFKC').toUpperCase().replace(/[^A-Z0-9가-힣]/g, '');
function matchLabel(text, allowedBrands, confidence) {
  if (confidence < 40 || /골프|여성|우먼|레이디|키즈|칠드런|하우스|GOLF|WOMEN|LADIES|KIDS/i.test(text)) return [];
  const normalized = normalize(text);
  return allowedBrands.filter(brand => [brand, ...(BRAND_PATTERNS[brand] || []), ...(extraAliases[brand] || [])].some(alias => {
    const candidate = normalize(alias);
    return [candidate, candidate + '남성', candidate + '맨', candidate + '옴므'].includes(normalized);
  }));
}
function regionsFromPixels(pixels, width, height, channels = 3) {
  const labels = new Int32Array(width * height);
  for (let index = 0; index < labels.length; index++) {
    const offset = index * channels;
    const values = [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
    const low = Math.min(...values), high = Math.max(...values);
    if (low >= 145 && high <= 242 && high - low <= 14) labels[index] = -1;
  }
  const queue = new Int32Array(width * height);
  const regions = [];
  let identifier = 0;
  for (let seed = 0; seed < labels.length; seed++) {
    if (labels[seed] !== -1) continue;
    identifier++;
    let read = 0, written = 1, left = width, right = 0, top = height, bottom = 0;
    queue[0] = seed; labels[seed] = identifier;
    while (read < written) {
      const index = queue[read++], column = index % width, row = Math.floor(index / width);
      left = Math.min(left, column); right = Math.max(right, column);
      top = Math.min(top, row); bottom = Math.max(bottom, row);
      const neighbours = [];
      if (column > 0) neighbours.push(index - 1);
      if (column + 1 < width) neighbours.push(index + 1);
      if (row > 0) neighbours.push(index - width);
      if (row + 1 < height) neighbours.push(index + width);
      for (const neighbour of neighbours) if (labels[neighbour] === -1) { labels[neighbour] = identifier; queue[written++] = neighbour; }
    }
    const region = { id: identifier, left, top, width: right - left + 1, height: bottom - top + 1, area: written };
    if (written > 600 && region.width >= 25 && region.height >= 25 && region.width < width * 0.55 && region.height < height * 0.55 && written / (region.width * region.height) > 0.55) regions.push(region);
  }
  return { labels, regions };
}
function regionPath(labels, width, region) {
  const commands = [];
  for (let row = region.top; row < region.top + region.height; row++) {
    let column = region.left;
    while (column < region.left + region.width) {
      if (labels[row * width + column] !== region.id) { column++; continue; }
      const start = column;
      while (column < region.left + region.width && labels[row * width + column] === region.id) column++;
      commands.push(`M${start} ${row}h${column - start}v1h-${column - start}z`);
    }
  }
  return commands.join('');
}
const escapeXml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
function renderHighlightSvg(buffer, mime, width, height, matches, labels) {
  const overlays = matches.map(match => `<g data-brand="${escapeXml(match.brand)}"><title>${escapeXml(match.brand)} · 자동 인식</title><path d="${regionPath(labels, width, match.region)}" fill="#ffc400" fill-opacity="0.55"/></g>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="신세계 남성 TD·캐주얼 브랜드 자동 강조 도면"><image width="${width}" height="${height}" href="data:${mime};base64,${buffer.toString('base64')}"/>${overlays}</svg>`;
}
function createHighlighter(rootDir = __dirname) {
  let worker;
  async function enrich(code, floors, previous = []) {
    const sharp = require('sharp');
    const results = [];
    for (const floor of floors) {
      const { highlightUrl, autoHighlight, ...clean } = floor;
      const allowed = [...new Set(floor.brands || [])].sort();
      if (!allowed.length) { results.push(clean); continue; }
      try {
        const response = await fetch(floor.url, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error(`도면 HTTP ${response.status}`);
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length > 20 * 1024 * 1024) throw new Error('도면 용량 초과');
        const sourceHash = crypto.createHash('sha256').update(buffer).digest('hex');
        const cacheKey = crypto.createHash('sha256').update(JSON.stringify([VERSION, sourceHash, allowed])).digest('hex');
        const old = previous.find(item => item.url === floor.url && item.autoHighlight?.cacheKey === cacheKey);
        if (old && (!old.highlightUrl || fs.existsSync(path.join(rootDir, old.highlightUrl)))) {
          results.push({ ...clean, ...(old.highlightUrl ? { highlightUrl: old.highlightUrl } : {}), autoHighlight: old.autoHighlight });
          continue;
        }
        const { data: pixels, info } = await sharp(buffer, { limitInputPixels: 16000000 }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
        const { regions, labels } = regionsFromPixels(pixels, info.width, info.height, info.channels);
        if (!worker) {
          const { createWorker, PSM } = require('tesseract.js');
          const cachePath = path.join(rootDir, '.ocr-cache');
          fs.mkdirSync(cachePath, { recursive: true });
          worker = await createWorker(['kor', 'eng'], 1, { cachePath });
          await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        }
        const matches = [];
        for (const region of regions) {
          const crop = await sharp(buffer).extract({ left: region.left, top: region.top, width: region.width, height: region.height }).resize({ width: region.width * 2 }).png().toBuffer();
          let { data: recognized } = await worker.recognize(crop);
          let brands = matchLabel(recognized.text, allowed, recognized.confidence);
          if (!brands.length) {
            const enhanced = await sharp(buffer).extract({ left: region.left, top: region.top, width: region.width, height: region.height }).resize({ width: region.width * 3 }).threshold(110).extend({ top: 20, bottom: 20, left: 20, right: 20, background: 'white' }).png().toBuffer();
            ({ data: recognized } = await worker.recognize(enhanced));
            brands = matchLabel(recognized.text, allowed, recognized.confidence);
          }
          if (brands.length === 1) matches.push({ brand: brands[0], region, text: recognized.text.trim(), confidence: recognized.confidence });
        }
        const matchedBrands = [...new Set(matches.map(match => match.brand))].sort();
        const result = { ...clean, autoHighlight: { status: matches.length ? 'ok' : 'unmatched', version: VERSION, cacheKey, sourceHash, matchedBrands, unmatchedBrands: allowed.filter(brand => !matchedBrands.includes(brand)), regions: matches.map(({ brand, region, confidence }) => ({ brand, left: region.left, top: region.top, width: region.width, height: region.height, confidence })) } };
        if (matches.length) {
          const relative = `floor-maps/shinsegae/${code}/${cacheKey.slice(0, 20)}-managed.svg`;
          fs.mkdirSync(path.dirname(path.join(rootDir, relative)), { recursive: true });
          const mime = buffer[0] === 0x89 ? 'image/png' : 'image/jpeg';
          fs.writeFileSync(path.join(rootDir, relative), renderHighlightSvg(buffer, mime, info.width, info.height, matches, labels));
          result.highlightUrl = relative;
        }
        console.log(`  신세계 ${code} ${floor.floor}: 자동 강조 ${matchedBrands.length}/${allowed.length}`);
        results.push(result);
      } catch (error) {
        console.error(`  신세계 ${code} ${floor.floor} 자동 강조 실패: ${error.message}`);
        results.push({ ...clean, autoHighlight: { status: 'error', error: error.message, matchedBrands: [], unmatchedBrands: allowed } });
      }
    }
    return results;
  }
  return { enrich, async close() { if (worker) await worker.terminate(); } };
}
module.exports = { matchLabel, regionsFromPixels, regionPath, renderHighlightSvg, createHighlighter };
