(function () {
  function rectangle(start, end) {
    const clamp = value => Math.max(0, Math.min(1, value));
    return { left: Math.min(clamp(start.x), clamp(end.x)), top: Math.min(clamp(start.y), clamp(end.y)), width: Math.abs(clamp(end.x) - clamp(start.x)), height: Math.abs(clamp(end.y) - clamp(start.y)) };
  }
  if (typeof module === 'object' && module.exports) { module.exports = { rectangle }; return; }
  const storageKey = 'dongShinsegaeAnnotationsV1';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch {}
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
  function attach(image) {
    if (image.dataset.annotationReady || !image.dataset.normalUrl.startsWith('https://www.shinsegae.com/')) return;
    image.dataset.annotationReady = 'true';
    const key = image.dataset.normalUrl;
    let entries = Array.isArray(saved[key]) ? saved[key] : [];
    let editing = false, visible = true, start = null;
    const controls = document.createElement('div');
    controls.className = 'floor-annotation-controls';
    const label = document.createElement('input');
    label.placeholder = '강조할 브랜드명';
    label.setAttribute('aria-label', '사용자 지정 강조 브랜드명');
    label.maxLength = 50;
    const stage = document.createElement('div');
    stage.className = 'floor-annotation-stage';
    image.before(controls, stage);
    stage.append(image);
    const layer = document.createElement('div');
    layer.className = 'floor-annotation-layer';
    stage.append(layer);
    function draw(preview) {
      layer.replaceChildren();
      for (const entry of [...entries, ...(preview ? [preview] : [])]) {
        if (![entry.left, entry.top, entry.width, entry.height].every(Number.isFinite)) continue;
        const box = document.createElement('div');
        box.className = 'floor-annotation-box';
        Object.assign(box.style, { left: entry.left * 100 + '%', top: entry.top * 100 + '%', width: entry.width * 100 + '%', height: entry.height * 100 + '%' });
        const caption = document.createElement('span');
        caption.textContent = entry.label;
        box.append(caption);
        layer.append(box);
      }
      layer.hidden = !visible;
    }
    function save() {
      saved[key] = entries;
      try { localStorage.setItem(storageKey, JSON.stringify(saved)); }
      catch { alert('브라우저에 저장하지 못했습니다. 표시 내보내기로 보관해주세요.'); }
      draw();
    }
    function button(text, action) {
      const element = document.createElement('button');
      element.type = 'button'; element.className = 'btn btn-secondary btn-sm';
      element.textContent = text; element.onclick = action; controls.append(element);
      return element;
    }
    controls.append(label);
    const edit = button('구획 강조 편집', () => {
      editing = !editing; start = null;
      edit.textContent = editing ? '편집 완료' : '구획 강조 편집';
      edit.setAttribute('aria-pressed', String(editing));
      stage.classList.toggle('editing', editing);
      if (editing) visible = true;
      draw();
    });
    edit.setAttribute('aria-pressed', 'false');
    button('마지막 표시 취소', () => { entries = entries.slice(0, -1); save(); });
    const toggle = button('표시 숨기기', () => { visible = !visible; toggle.textContent = visible ? '표시 숨기기' : '표시 보이기'; draw(); });
    button('표시 내보내기', () => {
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, imageUrl: key, annotations: entries }, null, 2)], { type: 'application/json' }));
      link.href = url; link.download = 'shinsegae-floor-annotations.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    const notice = document.createElement('small');
    notice.textContent = '사용자 지정 표시 · 브랜드명 입력 → 편집 → 구획 드래그. 이 브라우저에만 저장됩니다. 공식 좌표가 아니며 도면 주소가 바뀌면 적용되지 않습니다. 이미지 다운로드는 원본입니다.';
    controls.append(notice);
    const point = event => { const bounds = image.getBoundingClientRect(); return { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height }; };
    stage.addEventListener('pointerdown', event => {
      if (!editing || event.button !== 0 || !image.naturalWidth) return;
      if (!label.value.trim()) { label.focus(); return; }
      event.preventDefault(); start = point(event); stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener('pointermove', event => { if (start) draw({ ...rectangle(start, point(event)), label: label.value.trim() }); });
    stage.addEventListener('pointerup', event => {
      if (!start) return;
      const entry = { ...rectangle(start, point(event)), label: label.value.trim() };
      start = null;
      if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
      if (entry.width >= 0.005 && entry.height >= 0.005) entries.push(entry);
      save();
    });
    stage.addEventListener('pointercancel', () => { start = null; draw(); });
    draw();
  }
  const container = document.getElementById('floorList');
  if (container) {
    const scan = () => container.querySelectorAll('.floor-map-image[data-normal-url]').forEach(attach);
    new MutationObserver(scan).observe(container, { childList: true, subtree: true });
    scan();
  }
}());
