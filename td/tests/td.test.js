const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CONFIG = require('../config');
const {
  BRAND_PATTERNS, matchBrandName, matchBrands, isMensEntry,
  parseLotteEntries, parseHyundaiEntries, parseShinsegaeEntries, brandsFromEntries, buildJobList,
} = require('../crawler');
const { hyundaiManagedFloors, isManagedFloor } = require('../floor-crawler');

test('3사 백화점 전 점포(롯데 31·현대 13·신세계 13)를 고유 ID로 수집한다', () => {
  const count = company => CONFIG.storeRows.filter(store => store.company === company).length;
  assert.equal(count('롯데'), 31);
  assert.equal(count('현대'), 13);
  assert.equal(count('신세계'), 13);
  assert.equal(new Set(CONFIG.storeRows.map(store => store.id)).size, CONFIG.storeRows.length);
  assert.equal(buildJobList().length, 57);
  ['건대스타시티점', '관악점', '김포공항점', '미아점', '구리점', '안산점', '중동점', '대전점', '동래점', '상인점', '센텀시티점', '포항점']
    .forEach(name => assert.ok(CONFIG.getStore('롯데', name), name));
  assert.equal(CONFIG.storeId('롯데', '타임빌라스 수원'), '롯데-0349');
});

test('모든 관리 브랜드에 매칭 패턴이 있고 TD·캐주얼 두 구분으로 나뉜다', () => {
  assert.deepEqual(Object.keys(CONFIG.brandTiers), ['TD', '캐주얼']);
  assert.deepEqual([...CONFIG.brands].sort(), Object.keys(BRAND_PATTERNS).sort());
  assert.deepEqual(CONFIG.brandTiers.TD, ['폴로', '빈폴', '라코스테', '헤지스', '타미힐피거', '헨리코튼', '올젠', '브룩스브라더스', '노매뉴얼', '에스피오나지']);
  assert.deepEqual(CONFIG.brandTiers['캐주얼'], ['갤럭시라이프스타일', '페라로밀라노', '에디션', '웰메이드', 'PAT']);
});

test('공식 매장명 표기 변형을 같은 브랜드로 인식한다', () => {
  const cases = {
    '폴로(남성)': ['폴로'], '폴로 랄프 로렌': ['폴로'], '폴로 랄프로렌 맨': ['폴로'], '폴로 남성': ['폴로'],
    '라코스떼': ['라코스테'], '라코스테(남성)': ['라코스테'], '빈폴 남성': ['빈폴'], '헤지스 남성': ['헤지스'],
    '헨리코튼/남성캐주얼': ['헨리코튼'], '타미힐피거 종합관': ['타미힐피거'], '브룩스 브라더스': ['브룩스브라더스'],
    '에디션 센서빌리티': ['에디션'], '프랑코페라로': ['페라로밀라노'], '올젠/남성캐주얼': ['올젠'],
    '갤럭시캐주얼': ['갤럭시라이프스타일'], '갤럭시 라이프스타일': ['갤럭시라이프스타일'], '갤럭시라이프스타일(GLXY스튜디오)': ['갤럭시라이프스타일'],
    '웰메이드 리에이블': ['웰메이드'], '브루노바피(웰메이드스토리)': ['웰메이드'], '인디안': ['웰메이드'],
    '노메뉴얼': ['노매뉴얼'], '노매뉴얼': ['노매뉴얼'], '에스피오나지': ['에스피오나지'], 'PAT': ['PAT'], '피에이티(남성)': ['PAT'],
    '에디션앤드지': ['에디션'],
  };
  Object.entries(cases).forEach(([name, expected]) => assert.deepEqual(matchBrandName(name), expected, name));
});

test('여성·아동·골프·잡화 라인과 이름이 겹치는 다른 매장은 제외한다', () => {
  [
    '빈폴레이디스', '빈폴 골프', '빈폴_골프', '헤지스 레이디스', '헤지스_여성', '헤지스(여성)', '헤지스 핸드백', '헤지스ACC', '헤지스홈',
    '라코스테우먼', '라코스테 우먼', '라코스테스포츠', '폴로 우먼', '폴로 랄프로렌 여성', '폴로데님', '폴로키즈',
    '타미힐피거 칠드런', '타미힐피거(여성)', '타미진', '헨리코튼(ACC)', '마스터바니에디션', '라움에디션', '먼데이에디션',
    '랄프로렌 퍼플라벨', '마스타버니에디션', '아폴로', 'PATAGONIA', 'PATEK PHILIPPE', '갤럭시', '갤럭시 신사복',
  ].forEach(name => assert.deepEqual(matchBrandName(name), [], name));
  assert.deepEqual(matchBrands('폴로(남성)\n빈폴레이디스\n헤지스'), ['폴로', '헤지스']);
});

test('면세점과 층을 같이 쓰는 백화점 남성 매장은 인정하고 면세점 매장은 뺀다', () => {
  assert.equal(isMensEntry({ company: '롯데', floor: '9F', floorTitle: '면세점 l 키네틱 그라운드(K-패션 전문관)', category: '남성캐주얼', name: '노매뉴얼' }), true);
  assert.equal(isMensEntry({ company: '현대', storeId: '현대-B00120000', floor: '9F', floorTitle: '면세점 - Fashion', category: '면세점 - Fashion', name: '라코스테 (면세점)' }), false);
});

test('롯데는 남성 카테고리 매장만 집계하고 여성캐주얼의 폴로·타미힐피거는 제외한다', () => {
  const html = `<div class="__floor-title"><b class="s-title6-b">6F</b><span class="s-title7-m __floor">골프ㅣ남성컨템포러리ㅣ남성패션</span></div>
    <div class="__item-wrap"><div class="__item-title c-title2-m">골프</div><ul><li class="__item"><div class="__brand c-body2-m">헤지스골프</div></li></ul></div>
    <div class="__item-wrap"><div class="__item-title c-title2-m"> 남성캐주얼</div><ul>
      <li class="__item"><div class="__brand c-body2-m">폴로(남성)</div></li>
      <li class="__item"><div class="__brand c-body2-m">빈폴</div></li></ul></div>
    <div class="__item-wrap"><div class="__item-title c-title2-m">남성정장</div><ul><li class="__item"><div class="__brand c-body2-m">에디션</div></li></ul></div>`;
  const women = `<div class="__floor-title"><b>3F</b><span class="__floor">여성컨템포러리</span></div>
    <div class="__item-wrap"><div class="__item-title">여성캐주얼</div><ul>
      <li class="__item"><div class="__brand">폴로 랄프로렌</div></li><li class="__item"><div class="__brand">타미힐피거</div></li></ul></div>
    <div class="__item-wrap"><div class="__item-title">시즌/뉴컨텐츠</div><ul><li class="__item"><div class="__brand">헨리코튼</div></li></ul></div>`;
  const entries = parseLotteEntries(html);
  assert.equal(entries[0].floor, '6F');
  assert.equal(entries[1].category, '남성캐주얼');
  assert.deepEqual(brandsFromEntries(entries, { company: '롯데' }).sort(), ['빈폴', '에디션', '폴로'].sort());
  assert.deepEqual(brandsFromEntries(parseLotteEntries(women), { company: '롯데' }), []);
});

const hyundaiPage = `
  <h4 class="guide_cont_tit">7F 골프 · 트래디셔널</h4>
  <div class="section"><h5>트래디셔널</h5><strong class="brand">라코스떼</strong><strong class="brand">헤지스</strong></div>
  <h4 class="guide_cont_tit">6F 남성패션 · 골프</h4>
  <div class="section"><h5>남성캐주얼</h5><strong class="brand">에디션앤드지</strong><strong class="brand">프랑코페라로</strong></div>
  <div class="section"><h5>골프</h5><strong class="brand">마스터바니에디션</strong></div>
  <h4 class="guide_cont_tit">3F 영캐릭터 · 구두</h4>
  <div class="section"><h5>트레디셔널</h5><strong class="brand">빈폴레이디스</strong><strong class="brand">타미힐피거</strong></div>
  <h4 class="guide_cont_tit">9F 면세점 - Fashion</h4>
  <div class="section"><h5>면세점 - Fashion</h5><strong class="brand">라코스테 (면세점)</strong></div>
  <h4 class="guide_cont_tit">B1 남성패션·구두·핸드백</h4>
  <div class="section"><h5>남성캐주얼</h5><strong class="brand">올젠</strong></div>
  <h4 class="guide_cont_tit">B2 스트리트 캐주얼</h4>
  <div class="section"><h5>스트리트 캐주얼</h5><strong class="brand">노매뉴얼</strong></div>
  <h4 class="guide_cont_tit">2F 여성패션</h4>
  <div class="section"><h5>여성캐주얼</h5><strong class="brand">에스피오나지</strong></div>
  <div class="section"><h5>구두ㆍ핸드백</h5><strong class="brand">헤지스 ACC</strong></div>`;

test('현대는 남성 층·카테고리만 보고, 성별 없는 트래디셔널은 층 이름으로 판단한다', () => {
  const entries = parseHyundaiEntries(hyundaiPage);
  assert.equal(entries.find(entry => entry.name === '올젠').floor, 'B1');
  const found = brandsFromEntries(entries, { company: '현대', storeId: '현대-B00127000' }).sort();
  assert.deepEqual(found, ['노매뉴얼', '라코스테', '올젠', '에디션', '페라로밀라노', '헤지스'].sort());
  assert.deepEqual(hyundaiManagedFloors(hyundaiPage, '현대-B00127000').sort(), ['6', '7', 'B1', 'B2'].sort());
  assert.equal(isManagedFloor({ company: '현대', code: 'B00127000', id: '현대-B00127000' }, { floor: '7F' }), false,
    '지도 수집 전에는 관리 층을 추정하지 않는다');
});

test('더현대 서울 4F 복합 매장과 판교 타미힐피거 종합관은 남성 매장으로 포함한다', () => {
  assert.equal(isMensEntry({ company: '현대', storeId: '현대-B00140000', floor: '4F', floorTitle: 'Life & Balance', category: '스포츠 · 아웃도어', name: '빈폴' }), true);
  assert.equal(isMensEntry({ company: '현대', storeId: '현대-B00148000', floor: '3F', floorTitle: '우먼즈패션 · SPA · 슈즈', category: '트래디셔널 캐주얼', name: '타미힐피거 종합관' }), true);
  assert.equal(isMensEntry({ company: '현대', storeId: '현대-B00148000', floor: '3F', floorTitle: '우먼즈패션 · SPA · 슈즈', category: '트래디셔널 캐주얼', name: '타미힐피거' }), false);
});

test('신세계는 공식 대분류가 남성인 매장만 집계한다', () => {
  const payload = { floor: [{ category: [{ brand: [
    { flor_nm: '7층', ub00007: '남성', ub00008: '멘즈 캐주얼', intg_bran_nm: '폴로 남성', shop_nm: '폴로 남성' },
    { flor_nm: '7층', ub00007: '남성', ub00008: '멘즈 캐주얼', intg_bran_nm: '에디션 센서빌리티', shop_nm: '에디션 센서빌리티' },
    { flor_nm: '4층', ub00007: '여성클래식', ub00008: '트래디셔널', intg_bran_nm: '빈폴 레이디스', shop_nm: '빈폴' },
    { flor_nm: '4층', ub00007: '여성클래식', ub00008: '해외컨템포러리', intg_bran_nm: '폴로 랄프 로렌 여성', shop_nm: '폴로' },
  ] }] }] };
  const html = `<script>var arrFloor = ${JSON.stringify(payload)};</script>`;
  assert.deepEqual(brandsFromEntries(parseShinsegaeEntries(html), { company: '신세계' }).sort(), ['에디션', '폴로'].sort());
  assert.throws(() => parseShinsegaeEntries('<html></html>'), /층별 브랜드 데이터 없음/);
});

test('최초 수집은 전 점포를 신규로 잡지 않고, 첫 달은 첫 정상 스냅샷과 비교한다', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'crawler.js'), 'utf8');
  assert.match(source, /previousRows\.length === 0 && monthStart\.rows\.length === 0/);
  assert.match(source, /source: `\$\{snapshot\} 최초 수집`/);
});

test('TD 화면은 컨템과 별도 저장소 키·티어·문구를 사용하고 컨템으로 돌아가는 링크가 있다', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /<title>정재의 동업계 남성 TD·캐주얼 브랜드 현황<\/title>/);
  assert.match(html, /'dongTdBaselineOverrides'/);
  assert.match(html, /'dongTdFavBrands'/);
  assert.doesNotMatch(html, /'dongBaselineOverrides'|'dongDdaengFavBrands'/);
  assert.doesNotMatch(html, /SA급|POTTERY/);
  assert.match(html, /href="\.\.\/"/);
});

test('한 번도 정상 수집되지 않은 점포는 처음 수집된 결과를 기준으로 삼아 신규로 표시하지 않는다', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'crawler.js'), 'utf8');
  assert.match(source, /const baselineStores = new Set\(monthStartRows/);
  assert.match(source, /if \(!baselineStores\.has\(row\.storeId\)\) return row;/);
});

test('롯데 수집 차단 시 브라우저 수집 결과 파일을 입력으로 받을 수 있다', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'crawler.js'), 'utf8');
  assert.match(source, /--lotte-results/);
  assert.match(source, /source: 'browser'/);
});
