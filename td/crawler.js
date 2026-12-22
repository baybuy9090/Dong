/**
 * 남성 TD·캐주얼 브랜드 — 롯데·현대·신세계 백화점 전 점포 입점 현황 크롤러 (Node.js판)
 * 컨템 대시보드(../crawler.js)의 수집·월간 변화·검토 반영 흐름을 그대로 쓰고,
 * 브랜드 판정만 공식 층별 안내의 남성 카테고리 매장 단위로 한다.
 */

const fs = require('fs');
const path = require('path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const CONFIG = require('./config');
const { writeMonthlyArchive, isReliable, previousMonthKey } = require('./monthly-archive');

// TD·캐주얼 브랜드는 같은 브랜드의 여성·아동·골프·잡화 라인이 다른 층에 함께
// 있어서(빈폴레이디스, 헤지스 핸드백, 폴로 랄프로렌 여성 등) 컨템처럼 페이지 전체
// 텍스트에서 이름을 찾으면 오탐이 많다. 3사 공식 층별 안내를 매장 단위
// (층 → 카테고리 → 매장명)로 해석하고, 남성 카테고리의 매장명만 브랜드로 판정한다.

// 정규화(공백 제거·대문자)한 매장명의 "앞부분"과 비교한다. 긴 패턴이 우선.
const BRAND_PATTERNS = {
  '폴로': ['폴로랄프로렌', '폴로', 'POLORALPHLAUREN'],
  '빈폴': ['빈폴', 'BEANPOLE'],
  '라코스테': ['라코스테', '라코스떼', 'LACOSTE'],
  '헤지스': ['헤지스', 'HAZZYS'],
  '타미힐피거': ['타미힐피거', 'TOMMYHILFIGER'],
  '헨리코튼': ['헨리코튼', 'HENRYCOTTONS', 'HENRYCOTTON'],
  '올젠': ['올젠', 'OLZEN'],
  '브룩스브라더스': ['브룩스브라더스', 'BROOKSBROTHERS'],
  // 매장 안내에는 노매뉴얼·노메뉴얼 두 표기가 섞여 있다.
  '노매뉴얼': ['노매뉴얼비헤비어', '노메뉴얼비헤비어', '노매뉴얼', '노메뉴얼', 'NOMANUAL'],
  '에스피오나지': ['에스피오나지', 'ESPIONAGE'],
  '갤럭시라이프스타일': ['갤럭시라이프스타일', '갤럭시라이프', '갤럭시캐주얼', 'GLXY'],
  // 일부 점포는 같은 매장을 옛 표기인 프랑코페라로로 안내한다.
  '페라로밀라노': ['페라로밀라노', '프랑코페라로', 'FERRAROMILANO'],
  '에디션': ['에디션센서빌리티', '에디션', 'EDITIONSENSIBILITY'],
  // 웰메이드 매장은 웰메이드리에이블·브루노바피·인디안 이름으로도 안내된다.
  '웰메이드': ['웰메이드리에이블', '웰메이드', 'WELLMADE', '브루노바피', '브루노바비', '부루노바피', 'BRUNOBAFFI', '인디안', 'INDIAN'],
  'PAT': ['피에이티', 'PAT'],
};

// 남성 정장·캐주얼 층이 아니라 스트리트·영캐주얼 층에 들어가는 남녀공용 브랜드.
// 여성·아동·면세 구역만 아니면 인정한다.
const UNISEX_BRANDS = new Set(['노매뉴얼', '에스피오나지']);

// 복합 매장("에디션앤드지")에서 관리 대상이 아닌 쪽 브랜드명. 꼬리말로 와도 허용한다.
const COMPANION_NAMES = /^(앤드지|ANDZ|지이크|SIEG|지오지아|파렌|웰메이드스토리)$/i;
// 괄호 꼬리말 중 다른 라인을 뜻하는 표기
const OTHER_LINE = /(레이디|우먼|여성|WOMEN|LADIES|키즈|아동|KIDS|골프|GOLF|핸드백|ACC|슈즈|SHOES)/i;

// 브랜드명 뒤에 붙어도 남성 매장으로 보는 표기. 그 외 꼬리말(레이디스·우먼·골프·
// 키즈·핸드백·ACC·데님·스포츠·홈 등)이 붙으면 다른 라인으로 보고 제외한다.
const MEN_SUFFIX = /^(남성|남|멘즈|맨즈|맨|MEN'?S?|옴므|HOMME|종합관|남성캐주얼|남성의류|BY.*)/i;

function normalizeName(value) {
  return String(value || '').normalize('NFKC').toUpperCase().replace(/\s+/g, '');
}

const PATTERN_LIST = Object.entries(BRAND_PATTERNS)
  .flatMap(([brand, patterns]) => patterns.map(pattern => ({ brand, pattern: normalizeName(pattern) })))
  .sort((a, b) => b.pattern.length - a.pattern.length);

// 매장명 하나 → 브랜드 목록. "에디션앤드지"처럼 두 브랜드 복합 매장은 둘 다 반환.
function matchBrandName(rawName, depth = 0) {
  const name = normalizeName(rawName)
    .replace(/^(\[[^\]]*\]|【[^】]*】)+/, '') // [팝업] 같은 머리표
    .replace(/^[()\/_·.,&\-]+/, '');
  if (!name || depth > 2) return [];
  for (const { brand, pattern } of PATTERN_LIST) {
    if (!name.startsWith(pattern)) continue;
    const rawRest = name.slice(pattern.length);
    const rest = rawRest.replace(/^[()\/_·.,&\-]+/, '').replace(/[()]+$/, '');
    if (!rest) return [brand];
    if (MEN_SUFFIX.test(rest)) return [brand];
    // "갤럭시라이프스타일(GLXY스튜디오)"처럼 괄호 안 부연 설명
    if (/^\(/.test(rawRest) && !OTHER_LINE.test(rest)) return [brand];
    if (COMPANION_NAMES.test(rest)) return [brand];
    const combined = matchBrandName(rest, depth + 1);
    if (combined.length) return [brand, ...combined];
    // 짧은 영문 패턴(RZ·SIEG 등)이 다른 단어의 앞부분인 경우는 매칭하지 않는다.
    return [];
  }
  return [];
}

// 층 도면 POI·OCR처럼 매장명 목록이 문자열로 오는 곳에서 쓰는 호환 함수.
function matchBrands(text) {
  const pieces = Array.isArray(text) ? text : String(text || '').split(/[\n|,]+/);
  return [...new Set(pieces.flatMap(piece => matchBrandName(piece)))];
}

const MEN_CONTEXT = /(남성|맨즈|멘즈|MEN|TD|남\/여)/i;
const NON_MEN_CONTEXT = /(여성|우먼|레이디|숙녀|아동|유아|키즈|칠드런|커리어|캐릭터|영캐|영패션|영컨템|영 ?캐주얼|핸드백|구두|슈즈|잡화|골프|스포츠|아웃도어|진|스트리트|디자이너|컨템포러리|면세|홈|리빙|침구|시즌|뉴컨텐츠)/;

// 남녀 구분 표기가 없는 매장이지만 남성 TD 상품을 함께 운영하는 층 (공식 안내 확인)
// 더현대 서울 4F Life & Balance: 라코스테·빈폴·타미힐피거·헤지스 복합 매장
const MEN_INCLUSIVE_FLOORS = new Set(['현대-B00140000|4F']);

function hasMenWord(value) { return /(남성|맨즈|멘즈|MEN'?S|MENSWEAR)/i.test(String(value || '')); }

// 하나의 매장이 남성 TD·캐주얼 매장인지 공식 층/카테고리 정보로 판정한다.
function isMensEntry(entry) {
  const company = entry.company;
  const category = String(entry.category || '').trim();
  const floorTitle = String(entry.floorTitle || '').trim();
  // 면세점과 같은 층을 쓰는 백화점 구역(롯데 본점 9F K-패션 전문관 등)은 카테고리로 구분한다.
  if (/면세/.test(category)) return false;
  if (/면세/.test(floorTitle) && !MEN_CONTEXT.test(category)) return false;
  if (company === '신세계') return entry.gender === '남성';
  if (company === '롯데') return MEN_CONTEXT.test(category) && !/(여성|우먼|레이디|WOMEN)/i.test(category);
  // 현대
  if (MEN_INCLUSIVE_FLOORS.has(`${entry.storeId}|${entry.floor}`)) return true;
  if (/종합관/.test(entry.name || '') && !/(아동|유아|키즈|칠드런)/.test(category)) return true;
  if (MEN_CONTEXT.test(category)) return !/(여성|우먼|레이디|WOMEN)/i.test(category);
  if (NON_MEN_CONTEXT.test(category)) return false;
  // "트래디셔널"·"캐주얼"처럼 성별이 없는 카테고리는 층 이름으로 판단한다.
  if (hasMenWord(floorTitle)) return true;
  return /트래디셔널/.test(floorTitle) && !/(여성|우먼|레이디|영캐릭터|영패션|커리어)/.test(floorTitle);
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#183;/g, '·')
    .replace(/\s+/g, ' ').trim();
}

// 롯데 floorDetailAjax: .__floor-title(층/층 이름) → .__item-title(카테고리) → .__brand(매장)
function parseLotteEntries(html) {
  const entries = [];
  const source = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/gi, '');
  const floor = decodeHtml((source.match(/class="[^"]*__floor-title[^"]*"[^>]*>\s*<b[^>]*>([\s\S]*?)<\/b>/) || [])[1]);
  const floorTitle = decodeHtml((source.match(/<span[^>]*class="[^"]*\b__floor\b[^"]*"[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
  let category = '';
  const token = /<div[^>]*class="[^"]*__item-title[^"]*"[^>]*>([\s\S]*?)<\/div>|<div[^>]*class="[^"]*__brand\b[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
  let m;
  while ((m = token.exec(source)) !== null) {
    if (m[1] !== undefined) category = decodeHtml(m[1]);
    else entries.push({ floor, floorTitle, category, name: decodeHtml(m[2]) });
  }
  return entries;
}

// 현대 층별 안내: h4.guide_cont_tit(층 이름) → h5(카테고리) → strong.brand(매장)
function parseHyundaiEntries(html) {
  const entries = [];
  const source = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/gi, '');
  let floorTitle = '';
  let floor = '';
  let category = '';
  const token = /<h4[^>]*class="[^"]*guide_cont_tit[^"]*"[^>]*>([\s\S]*?)<\/h4>|<h5[^>]*>([\s\S]*?)<\/h5>|<strong[^>]*class="[^"]*\bbrand\b[^"]*"[^>]*>([\s\S]*?)<\/strong>/g;
  let m;
  while ((m = token.exec(source)) !== null) {
    if (m[1] !== undefined) {
      const heading = decodeHtml(m[1]);
      floor = (heading.match(/^(B\d+F?|\d+F)(?=\s|$)/i) || [])[1] || '';
      floorTitle = heading.slice(floor.length).trim() || heading;
      category = '';
    } else if (m[2] !== undefined) category = decodeHtml(m[2]);
    else if (floorTitle) entries.push({ floor: floor.toUpperCase(), floorTitle, category, name: decodeHtml(m[3]) });
  }
  return entries;
}

// 신세계 floor.do: var arrFloor = {floor:[{category:[{brand:[{ub00007(대분류)…}]}]}]}
function parseShinsegaeEntries(html) {
  const marker = 'var arrFloor = ';
  const start = String(html || '').indexOf(marker);
  if (start < 0) throw new Error('층별 브랜드 데이터 없음');
  const valueStart = start + marker.length;
  const payload = JSON.parse(html.slice(valueStart, html.indexOf(';', valueStart)));
  const entries = [];
  (payload.floor || []).forEach(floorItem => {
    (floorItem.category || []).forEach(category => {
      (category.brand || []).forEach(brand => {
        const base = {
          floor: brand.flor_nm || floorItem.flor_nm || '', floorTitle: '',
          category: brand.ub00008 || '', gender: brand.ub00007 || '',
        };
        [...new Set([brand.intg_bran_nm, brand.shop_nm].filter(Boolean))]
          .forEach(name => entries.push({ ...base, name }));
      });
    });
  });
  return entries;
}

function isUnisexEntry(entry) {
  const text = `${entry.category || ''} ${entry.floorTitle || ''} ${entry.gender || ''}`;
  if (/면세/.test(entry.category || '')) return false;
  return !/(여성|우먼|레이디|숙녀|WOMEN|아동|유아|키즈|칠드런|KIDS)/i.test(text);
}

// 매장 하나 → 인정되는 관리 브랜드 목록
function brandsForEntry(entry) {
  const brands = matchBrandName(entry.name);
  if (!brands.length) return [];
  const mens = isMensEntry(entry);
  return brands.filter(brand => mens || (UNISEX_BRANDS.has(brand) && isUnisexEntry(entry)));
}

function brandsFromEntries(entries, context) {
  const found = new Set();
  entries.forEach(entry => brandsForEntry({ ...context, ...entry }).forEach(brand => found.add(brand)));
  return [...found];
}

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function fetchWithRetry(url, maxRetries) {
  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(30000),
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      lastError = e;
      console.log(`  재시도 ${attempt}/${maxRetries} (${url}): ${requestError(e)}`);
      if (attempt < maxRetries) await sleep(1500 * attempt);
    }
  }
  throw new Error(requestError(lastError), { cause: lastError });
}

function requestError(error) {
  return [error.message, error.cause?.code, error.cause?.message].filter(Boolean).join(' · ');
}

async function fetchShinsegaeText(url, request = fetchWithRetry, run = execFileAsync) {
  try {
    const response = await request(url, 3);
    return await response.text();
  } catch (error) {
    console.log(`  신세계 IPv4 대체 요청: ${requestError(error)}`);
    try {
      const { stdout } = await run('curl', [
        '--ipv4', '--fail', '--silent', '--show-error', '--location',
        '--proto', '=https', '--proto-redir', '=https',
        '--connect-timeout', '15', '--max-time', '45', '--retry', '2', '--retry-delay', '2',
        '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', url,
      ], { timeout: 150000, maxBuffer: 32 * 1024 * 1024 });
      if (!stdout.includes('arrFloor')) throw new Error('층별 브랜드 데이터 없는 응답');
      return stdout;
    } catch (fallbackError) {
      throw new Error(`신세계 요청 실패: ${requestError(error)} / IPv4 대체 요청 실패: ${requestError(fallbackError)}`);
    }
  }
}

async function fetchLotteBrands(cstrCd, storeName) {
  const found = new Set();
  const candidateFlrCds = ['08', '07', '06', '05', '04', '03', '02', '01', 'B1', 'B2'];
  let successfulPages = 0;
  let failedPages = 0;
  const areas = CONFIG.lotteAreas(storeName, cstrCd, candidateFlrCds);
  for (const area of areas) {
    for (const flrCd of area.floors || candidateFlrCds) {
      try {
        const url = `https://www.lotteshopping.com/store/floorDetailAjax?cstrCd=${area.code}&cstrTownCd=${area.townCode}&flrCd=${flrCd}`;
        const res = await fetchWithRetry(url, 2);
        const text = await res.text();
        successfulPages++;
        brandsFromEntries(parseLotteEntries(text), { company:'롯데', storeId:CONFIG.storeId('롯데', storeName) }).forEach(b => found.add(b));
        await sleep(300);
      } catch (e) {
        failedPages++;
        console.log(`롯데 ${area.code} ${area.townCode} ${flrCd}층 오류: ${e.message}`);
      }
    }
  }

  const expectedPages = areas.reduce((sum, area) => sum + (area.floors || candidateFlrCds).length, 0);
  if (successfulPages === 0) throw new Error(`모든 층 호출 실패 (${failedPages}/${expectedPages})`);
  return { found: Array.from(found), successfulPages, failedPages, expectedPages };
}

let lastHyundaiText = null;
let lastHyundaiStore = null;

async function fetchHyundaiBrands(storeName, branchCd) {
  const found = new Set();
  const texts = [];
  let successfulPages = 0;
  let failedPages = 0;
  const branches = CONFIG.hyundaiBranches(storeName, branchCd);
  for (const branch of branches) {
    try {
      const url = `https://www.ehyundai.com/newPortal/DP/FG/FG000000_V.do?branchCd=${branch.code}`;
      const res = await fetchWithRetry(url, 2);
      const text = await res.text();
      texts.push(text);
      const entries = parseHyundaiEntries(text);
      if (entries.length === 0) throw new Error('층별 매장 목록 없음');
      brandsFromEntries(entries, { company:'현대', storeId:CONFIG.storeId('현대', storeName) }).forEach(brand => found.add(brand));
      successfulPages++;
    } catch (e) {
      failedPages++;
      console.log(`현대 ${storeName} ${branch.label || '본관'} 오류: ${e.message}`);
    }
  }
  if (successfulPages === 0) throw new Error(`모든 건물 호출 실패 (${failedPages}/${branches.length})`);
  const text = texts.join('\n');
  let suspiciousDuplicate = false;
  if (lastHyundaiText !== null && text.substring(0, 3000) === lastHyundaiText.substring(0, 3000)) {
    suspiciousDuplicate = true;
    console.log(`⚠ 현대 ${storeName}: 이전 지점(${lastHyundaiStore})과 내용이 의심스럽게 동일`);
  }
  lastHyundaiText = text;
  lastHyundaiStore = storeName;
  return {
    found: Array.from(found), suspiciousDuplicate,
    successfulPages, failedPages, expectedPages: branches.length,
  };
}

async function fetchShinsegaeBrands(storeCd) {
  const url = `https://www.shinsegae.com/store/floor.do?storeCd=${storeCd}`;
  const text = await fetchShinsegaeText(url);
  const entries = parseShinsegaeEntries(text);
  return { found: brandsFromEntries(entries, { company:'신세계' }), successfulPages: 1, failedPages: 0, expectedPages: 1 };
}

function buildJobList() {
  return CONFIG.storeRows.map(store => ({
    type: store.company === '롯데' ? 'lotte' : store.company === '현대' ? 'hyundai' : 'shinsegae',
    company: store.company, store: store.name, storeId: store.id, code: store.code,
  }));
}

function readJson(filePath, fallback) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch (e) { return fallback; }
}

function normalizeRow(row) {
  const store = CONFIG.normalizeStoreName(row.company, row.store);
  return { ...row, store, storeId: row.storeId || CONFIG.storeId(row.company, store) };
}

function isObserved(row) {
  return !['(확인된 브랜드 없음)', '(오류)'].includes(row.brand) &&
    !/(퇴점|누락)/.test(row.note || '') && row.dataQuality !== 'stale';
}

function observedSet(rows) {
  return new Set(rows.filter(isObserved).map(CONFIG.rowKey));
}

function isPresent(row) {
  return !['(확인된 브랜드 없음)', '(오류)'].includes(row.brand) && !/(퇴점|누락)/.test(row.note || '');
}

function presenceSet(rows) {
  return new Set(rows.filter(isPresent).map(CONFIG.rowKey));
}

function additionNote(key, monthStartSet, previousObserved) {
  if (monthStartSet.has(key)) return '확인';
  return previousObserved.has(key) ? '이번 달 신규 입점' : '신규 입점 재확인 중';
}

function exitNote(key, previousObserved) {
  return previousObserved.has(key) ? '퇴점 재확인 중' : '이번 달 퇴점';
}

function companyQualityIssue(company, prevCount, freshCount, staleStores, companyStores) {
  if (prevCount > 0 && freshCount < prevCount * 0.7 && staleStores >= 2) {
    return `${company} 수집 품질 게이트 실패: 정상 ${freshCount}/${prevCount}, 이상 지점 ${staleStores}/${companyStores}`;
  }
  return '';
}

function koreaDateKey(date) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function loadMonthStartRows(now, fallbackRows) {
  const monthKey = koreaDateKey(now).slice(0, 7);
  const comparisonMonth = previousMonthKey(monthKey);
  const historyDir = path.join(__dirname, 'history');
  const snapshots = readJson(path.join(historyDir, 'index.json'), [])
    .filter(key => key.slice(0, 7) === comparisonMonth && /^\d{4}-\d{2}(-\d{2})?$/.test(key))
    .sort()
    .reverse();
  for (const snapshot of snapshots) {
    const payload = readJson(path.join(historyDir, `${snapshot}.json`), null);
    if (isReliable(payload)) return { source: snapshot, rows: (payload.data || []).map(normalizeRow) };
  }
  // TD·캐주얼은 2026-12에 수집을 시작해 직전 월 기록이 없다. 그 달에는 최초 정상
  // 스냅샷을 비교 기준으로 써서 이후 신규·퇴점이 하루 만에 사라지지 않게 한다.
  const firstSnapshots = readJson(path.join(historyDir, 'index.json'), [])
    .filter(key => key.slice(0, 7) === monthKey && /^\d{4}-\d{2}-\d{2}$/.test(key))
    .sort();
  for (const snapshot of firstSnapshots) {
    const payload = readJson(path.join(historyDir, `${snapshot}.json`), null);
    if (isReliable(payload)) return { source: `${snapshot} 최초 수집`, rows: (payload.data || []).map(normalizeRow) };
  }
  return { source: `${comparisonMonth} 비교자료 없음`, rows: fallbackRows };
}

function loadReviewDecisions() {
  const payload = readJson(path.join(__dirname, 'review-decisions.json'), { decisions: [] });
  const decisions = new Map();
  (payload.decisions || []).forEach(item => {
    const normalized = normalizeRow(item);
    decisions.set(item.key || CONFIG.rowKey(normalized), { ...item, ...normalized });
  });
  return decisions;
}

async function main() {
  const jobs = buildJobList();
  const now = new Date();
  const monthKey = koreaDateKey(now).slice(0, 7);
  const dataPath = path.join(__dirname, 'data.json');
  const previousPayload = readJson(dataPath, { data: [] });
  const previousRows = (previousPayload.data || []).map(normalizeRow);
  const previousObserved = observedSet(previousRows);
  const reviews = loadReviewDecisions();
  const diagnostics = [];
  let results = [];
  // 롯데가 수집 서버 요청을 차단할 때, 실제 브라우저에서 같은 해석기로 수집한 결과를
  // 넣을 수 있다: node td/crawler.js --lotte-results 파일.json
  // 형식 { "0001": { "brands": ["폴로", ...], "successfulPages": 10, "expectedPages": 10 }, ... }
  const lotteArg = process.argv.indexOf('--lotte-results');
  const lotteResults = lotteArg >= 0 ? JSON.parse(fs.readFileSync(path.resolve(process.argv[lotteArg + 1]), 'utf8')) : null;

  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    const previousStoreRows = previousRows.filter(r => r.storeId === job.storeId && isPresent(r));
    try {
      let crawlResult;
      if (job.type === 'lotte' && lotteResults) {
        const provided = lotteResults[job.code];
        if (!provided) throw new Error('브라우저 수집 결과에 없는 점포');
        crawlResult = {
          found: provided.brands.filter(brand => CONFIG.brands.includes(brand)),
          successfulPages: provided.successfulPages, failedPages: provided.failedPages || 0,
          expectedPages: provided.expectedPages, source: 'browser',
        };
      } else if (job.type === 'lotte') crawlResult = await fetchLotteBrands(job.code, job.store);
      else if (job.type === 'hyundai') crawlResult = await fetchHyundaiBrands(job.store, job.code);
      else crawlResult = await fetchShinsegaeBrands(job.code);

      const note = crawlResult.suspiciousDuplicate ? '캐시 의심 - 수동 재확인 필요' : '확인';
      const suspiciousEmpty = crawlResult.found.length === 0 && previousStoreRows.length > 0;
      const partialFailure = crawlResult.failedPages > 0;
      const preservePrevious = previousStoreRows.length > 0 && (suspiciousEmpty || partialFailure || crawlResult.suspiciousDuplicate);
      diagnostics.push({
        storeId: job.storeId, company: job.company, store: job.store,
        status: preservePrevious ? 'stale' : partialFailure ? 'partial' : 'ok', brands: crawlResult.found.length,
        successfulPages: crawlResult.successfulPages, failedPages: crawlResult.failedPages,
        expectedPages: crawlResult.expectedPages,
        ...(crawlResult.source ? { source: crawlResult.source } : {}),
      });

      if (preservePrevious) {
        previousStoreRows.forEach(r => results.push({
          ...r, store: job.store, storeId: job.storeId,
          note: '수집 지연 - 직전 정상값 유지', dataQuality: 'stale',
        }));
      } else if (crawlResult.found.length === 0) {
        results.push({ company: job.company, store: job.store, storeId: job.storeId, brand: '(확인된 브랜드 없음)', sales: '', note });
      } else {
        crawlResult.found.forEach(brand => results.push({ company: job.company, store: job.store, storeId: job.storeId, brand, sales: '', note }));
      }
      console.log(`[${i + 1}/${jobs.length}] ${job.company} ${job.store}: ${crawlResult.found.length}개 브랜드 확인`);
    } catch (e) {
      diagnostics.push({ storeId: job.storeId, company: job.company, store: job.store, status: 'error', error: String(e.message) });
      if (previousStoreRows.length) {
        previousStoreRows.forEach(r => results.push({ ...r, store: job.store, storeId: job.storeId, note: '수집 오류 - 직전 정상값 유지', dataQuality: 'stale' }));
      } else {
        results.push({ company: job.company, store: job.store, storeId: job.storeId, brand: '(오류)', sales: '', note: String(e.message) });
      }
      console.log(`[${i + 1}/${jobs.length}] ${job.company} ${job.store} 오류: ${e.message}`);
    }
    await sleep(500);
  }

  // 사이트 구조상 자동 매칭이 어려운, 사람이 직접 확인한 상시 예외.
  const MANUAL_CONFIRMED = [].map(normalizeRow);
  MANUAL_CONFIRMED.forEach(row => {
    if (!results.some(r => CONFIG.rowKey(r) === CONFIG.rowKey(row))) results.push({ ...row, sales: '', note: '확인' });
  });

  // 공식 층별안내 반영이 늦어도 사람이 실제 입점을 확인한 브랜드는 유지한다.
  // review-decisions.json을 단일 출처로 사용해 점포별 하드코딩이 늘어나지 않게 한다.
  reviews.forEach((review, key) => {
    if (review.decision !== 'confirm' || results.some(row => CONFIG.rowKey(row) === key)) return;
    results.push({
      company: review.company, store: review.store, storeId: review.storeId,
      brand: review.brand, sales: '', note: '확인',
    });
  });

  const legacyRejected = [];
  const rejected = new Set(legacyRejected);
  reviews.forEach((decision, key) => {
    if (decision.decision === 'reject') rejected.add(key);
    else if (decision.decision === 'confirm') rejected.delete(key);
  });
  results = results.map(normalizeRow).filter(row => !rejected.has(CONFIG.rowKey(row)));

  // 한 회사가 통째로 비거나 급락한 날은 직전 정상값을 유지하고 저하 상태로 게시한다.
  const qualityIssues = [];
  for (const company of ['롯데', '현대', '신세계']) {
    const prevCount = previousRows.filter(r => r.company === company && isObserved(r)).length;
    const freshCount = results.filter(r => r.company === company && isObserved(r)).length;
    const staleStores = diagnostics.filter(d => d.company === company && d.status !== 'ok').length;
    const companyStores = jobs.filter(j => j.company === company).length;
    const issue = companyQualityIssue(company, prevCount, freshCount, staleStores, companyStores);
    if (issue) qualityIssues.push(issue);
  }

  let monthStart = loadMonthStartRows(now, previousRows);
  // 최초 수집(이전 데이터·비교 스냅샷 모두 없음)은 전 점포가 신규로 잡히지 않도록
  // 이번 수집 결과 자체를 비교 기준으로 삼는다. 다음 날부터는 이 결과와 비교한다.
  if (previousRows.length === 0 && monthStart.rows.length === 0) {
    monthStart = { source: `${koreaDateKey(now)} 최초 수집`, rows: results.filter(isObserved) };
  }
  const monthStartRows = monthStart.rows.map(normalizeRow);
  const monthStartSet = observedSet(monthStartRows);
  const currentSet = presenceSet(results);
  // 비교 기준에서 한 번도 정상 수집되지 않은 점포(수집 차단·신규 추가 점포)는
  // 처음 정상 수집된 결과가 그 점포의 기준이 된다. 전 브랜드가 신규로 잡히지 않게 한다.
  const baselineStores = new Set(monthStartRows
    .filter(row => row.brand !== '(오류)' && row.dataQuality !== 'stale')
    .map(row => row.storeId));

  results = results.map(row => {
    const key = CONFIG.rowKey(row);
    const review = reviews.get(key);
    // 사용자가 실제 입점을 확인한 조합은 외부 사이트가 일시적으로 지연돼도
    // 다시 수집 지연/재확인 대상으로 되돌리지 않는다.
    if (review && review.decision === 'confirm' && isPresent(row)) {
      const isNewThisMonth = !monthStartSet.has(key);
      return {
        ...row,
        note: isNewThisMonth ? '이번 달 신규 입점' : '확인됨(검토)',
        ...(isNewThisMonth ? { changeMonth:monthKey } : {}),
        dataQuality: 'manual', reviewedAt: review.reviewedAt || '',
      };
    }
    if (!isObserved(row)) return row;
    if (!baselineStores.has(row.storeId)) return row;
    if (!monthStartSet.has(key)) {
      return { ...row, note: additionNote(key, monthStartSet, previousObserved), changeMonth: monthKey };
    }
    return row;
  });

  monthStartSet.forEach(key => {
    if (currentSet.has(key) || rejected.has(key)) return;
    const source = monthStartRows.find(row => CONFIG.rowKey(row) === key);
    if (!source) return;
    const review = reviews.get(key);
    if (review && review.decision === 'confirm') {
      results.push({ ...source, sales: '', note: '확인됨(검토)', dataQuality: 'manual', reviewedAt: review.reviewedAt || '' });
      return;
    }
    results.push({
      company: source.company, store: source.store, storeId: source.storeId, brand: source.brand, sales: '',
      note: exitNote(key, previousObserved), changeMonth: monthKey,
    });
  });

  const finalResults = results.map(r => {
    if (['(확인된 브랜드 없음)', '(오류)'].includes(r.brand)) return r;
    const comparisonCheck = monthStartSet.has(CONFIG.rowKey(r))
      ? `${monthStart.source} 입점`
      : `${monthStart.source} 미입점`;
    const { baselineCheck, ...clean } = r;
    return { ...clean, comparisonCheck };
  });

  const output = {
    lastUpdated: now.toISOString(),
    comparisonAsOf: monthStart.source,
    monthKey,
    monthStartSnapshot: monthStart.source,
    monthlySummary: {
      new: finalResults.filter(r => r.note === '이번 달 신규 입점').length,
      exit: finalResults.filter(r => r.note === '이번 달 퇴점').length,
      pending: finalResults.filter(r => (r.note || '').includes('재확인 중')).length,
      stale: finalResults.filter(r => r.dataQuality === 'stale').length,
    },
    health: { status: qualityIssues.length ? 'degraded' : 'ok', issues: qualityIssues },
    diagnostics,
    supplementarySources: {},
    data: finalResults,
  };

  fs.writeFileSync(path.join(__dirname, 'data.json'), JSON.stringify(output, null, 2), 'utf8');

  // 일별 스냅샷 저장 (history/YYYY-MM-DD.json + 목록 파일).
  // 예전엔 월별(YYYY-MM) 키였지만 크롤러가 매일 도는데 같은 달엔 계속 같은
  // 파일에 덮어써져 일별 변화가 히스토리에 안 남는 문제가 있어 일별로 변경.
  // 기존 월별 스냅샷 파일은 그대로 두고(과거 기록 보존), 새로 쌓이는 것부터 일별로 저장.
  const historyDir = path.join(__dirname, 'history');
  if (!fs.existsSync(historyDir)) fs.mkdirSync(historyDir);
  const dayKey = koreaDateKey(now);
  fs.writeFileSync(path.join(historyDir, `${dayKey}.json`), JSON.stringify(output, null, 2), 'utf8');

  const indexPath = path.join(historyDir, 'index.json');
  let snapshots = [];
  if (fs.existsSync(indexPath)) {
    try { snapshots = JSON.parse(fs.readFileSync(indexPath, 'utf8')); } catch (e) { snapshots = []; }
  }
  if (!snapshots.includes(dayKey)) snapshots.push(dayKey);
  snapshots.sort();
  fs.writeFileSync(indexPath, JSON.stringify(snapshots, null, 2), 'utf8');
  writeMonthlyArchive(historyDir, path.join(__dirname, 'monthly-archive.json'));

  console.log(`\n완료: ${finalResults.length}건 저장 (data.json, history/${dayKey}.json, monthly-archive.json)`);
}

if (require.main === module) {
  main().catch(e => {
    console.error('크롤러 실행 중 오류:', e);
    process.exit(1);
  });
}

module.exports = { BRAND_PATTERNS, fetchShinsegaeText, requestError, matchBrands, matchBrandName, isMensEntry, isUnisexEntry, brandsForEntry, UNISEX_BRANDS, parseLotteEntries, parseHyundaiEntries, parseShinsegaeEntries, brandsFromEntries, normalizeRow, isObserved, isPresent, observedSet, presenceSet, additionNote, exitNote, companyQualityIssue, koreaDateKey, loadMonthStartRows, buildJobList };
