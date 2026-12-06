const test = require('node:test');
const assert = require('node:assert/strict');
const { rectangle } = require('../floor-annotations');
test('구획은 상대 좌표로 저장하며 역방향 드래그도 지원한다', () => {
  const box = rectangle({ x: 0.8, y: 0.7 }, { x: 0.2, y: 0.1 });
  assert.equal(box.left, 0.2);
  assert.equal(box.top, 0.1);
  assert.ok(Math.abs(box.width - 0.6) < 1e-10);
});
test('이미지 밖으로 드래그해도 이미지 경계에 제한한다', () => {
  assert.deepEqual(rectangle({ x: -1, y: -2 }, { x: 2, y: 3 }), { left: 0, top: 0, width: 1, height: 1 });
});
