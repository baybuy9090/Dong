const test = require('node:test');
const assert = require('node:assert/strict');
const { matchLabel, regionsFromPixels, regionPath, renderHighlightSvg } = require('../shinsegae-highlights');

test('공식 해당 층의 허용 브랜드만 인식하고 줄바꿈을 정규화한다', () => {
  assert.deepEqual(matchLabel('스톤\n아일랜드', ['스톤아일랜드'], 95), ['스톤아일랜드']);
  assert.deepEqual(matchLabel('타임옴므', ['띠어리맨'], 95), []);
  assert.deepEqual(matchLabel('A.P.C. 남성', ['아페쎄맨'], 90), ['아페쎄맨']);
  assert.deepEqual(matchLabel('포스트\n아카이브\n팩션\n(파프)', ['PAF'], 96), ['PAF']);
  assert.deepEqual(matchLabel('타임옴므 클럽모나코', ['타임옴므', '클럽모나코'], 95), []);
  assert.deepEqual(matchLabel('포터리하우스', ['POTTERY'], 99), []);
  assert.deepEqual(matchLabel('A.P.C. 골프', ['아페쎄맨'], 99), []);
  assert.deepEqual(matchLabel('DKNY 여성', ['DKNY맨'], 99), []);
  assert.deepEqual(matchLabel('바버', ['바버'], 20), []);
});

test('회색 구획만 분리하고 흰 배경과 글자 영역은 강조하지 않는다', () => {
  const width = 100, height = 100;
  const pixels = Buffer.alloc(width * height * 3, 255);
  for (let row = 10; row < 40; row++) for (let column = 20; column < 50; column++) pixels.fill(221, (row * width + column) * 3, (row * width + column) * 3 + 3);
  pixels.fill(0, (20 * width + 30) * 3, (20 * width + 30) * 3 + 3);
  const { labels, regions } = regionsFromPixels(pixels, width, height);
  assert.equal(regions.length, 1);
  assert.equal(regions[0].area, 899);
  assert.equal(labels[20 * width + 30], 0);
  assert.match(regionPath(labels, width, regions[0]), /M20 10h30/);
  const svg = renderHighlightSvg(Buffer.from('example'), 'image/png', width, height, [{ brand: '바버', region: regions[0] }], labels);
  assert.ok(svg.includes('data-brand="바버"'));
  assert.ok(svg.includes('data:image/png;base64,'));
  assert.ok(!svg.includes('https://'));
});

test('전체 도면과 연결된 배경 덩어리는 매장 구획으로 사용하지 않는다', () => {
  const result = regionsFromPixels(Buffer.alloc(100 * 100 * 3, 221), 100, 100);
  assert.equal(result.regions.length, 0);
});
