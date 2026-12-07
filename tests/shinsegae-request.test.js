const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchShinsegaeText, requestError } = require('../crawler');
const url = 'https://www.shinsegae.com/store/floor.do?storeCd=SC00002';

test('신세계 기본 요청 성공 시 대체 요청을 하지 않는다', async () => {
  const result = await fetchShinsegaeText(url, async () => ({ text: async () => 'var arrFloor = {};' }), async () => { throw new Error('unexpected'); });
  assert.equal(result, 'var arrFloor = {};');
});

test('신세계 연결 실패 시 인증서 검증을 유지한 IPv4 요청으로 복구한다', async () => {
  const result = await fetchShinsegaeText(url, async () => { throw new Error('fetch failed', { cause: { code: 'ETIMEDOUT' } }); }, async (command, args) => {
    assert.equal(command, 'curl');
    assert.ok(args.includes('--ipv4'));
    assert.ok(args.includes('--fail'));
    assert.ok(!args.includes('--insecure'));
    assert.equal(args.at(-1), url);
    return { stdout: 'var arrFloor = {};' };
  });
  assert.equal(result, 'var arrFloor = {};');
});

test('대체 요청의 차단 페이지를 정상 데이터로 처리하지 않는다', async () => {
  await assert.rejects(fetchShinsegaeText(url, async () => { throw new Error('fetch failed'); }, async () => ({ stdout: '<html>blocked</html>' })), /층별 브랜드 데이터 없는 응답/);
  assert.match(requestError(new Error('fetch failed', { cause: { code: 'CERT_HAS_EXPIRED' } })), /CERT_HAS_EXPIRED/);
});
