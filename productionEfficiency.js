const text = v => String(v ?? '').trim();
const key = v => String(v ?? '');

export function suggestedProductionQty(item, quotes = []) {
  const q = (quotes || []).find(x => key(x?.id) === key(item?.quote_id))
    || (quotes || []).find(x => key(x?.item_id) === key(item?.id));
  const qtys = (q?.items || []).map(line => Math.max(0, Number(line?.qty) || 0)).filter(Boolean).map(Math.round);
  // 견적의 여러 줄은 색상별 수량이 아니라 봉제·나염처럼 같은 생산수량을 반복하는 경우가 많다.
  // 한 값으로 확정되는 경우만 자동 제안하고, 서로 다르면 사람이 이 창에서 한 번 확인한다.
  const uniq = [...new Set(qtys)];
  return uniq.length === 1 ? uniq[0] : null;
}

export function productionEligibility(items = [], ids = [], jobs = []) {
  const byId = new Map((items || []).map(x => [key(x?.id), x]));
  const active = new Set((jobs || []).filter(x => x && x.status !== 'done').map(x => key(x.item_id)));
  const ready = [], skipped = [];
  for (const id of [...new Set((ids || []).map(key))]) {
    const item = byId.get(id);
    let reason = '';
    if (!item) reason = '제품을 찾을 수 없음';
    else if (!text(item.vendor_id)) reason = '공장 미지정';
    else if (!text(item.tech_pack_id)) reason = '작업지시서 없음';
    else if (active.has(id)) reason = '이미 생산 진행 중';
    if (reason) skipped.push({ id, item, reason }); else ready.push(item);
  }
  return { ready, skipped };
}

export function productionRows(items = [], quantities = {}) {
  return (items || []).map(item => {
    const qty = Number(quantities[key(item.id)]);
    if (!Number.isInteger(qty) || qty <= 0) throw new Error(`${text(item.name) || '제품'}의 발주수량을 1개 이상 입력하세요`);
    return {
      vendor_id: item.vendor_id,
      title: text(item.name) || '무제',
      stage: '진행중',
      qty,
      due_date: null,
      tech_pack_id: item.tech_pack_id,
      item_id: item.id,
      job_type: /샘플/.test(text(item.status)) ? '샘플' : '본생산',
    };
  });
}

export function progressPatches(jobs = [], values = {}, checkedDay, actor) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(checkedDay))) throw new Error('확인일을 입력하세요');
  const at = `${checkedDay}T12:00:00+09:00`;
  return (jobs || []).map(job => {
    if (text(values[key(job.id)]) === '') throw new Error(`${text(job.title) || '작업'}의 완료수량을 입력하세요`);
    const done = Number(values[key(job.id)]);
    const hasOrdered = text(job.qty) !== '';
    const ordered = Number(job.qty);
    if (!Number.isInteger(done) || done < 0) throw new Error(`${text(job.title) || '작업'}의 완료수량을 0 이상 입력하세요`);
    if (hasOrdered && Number.isFinite(ordered) && ordered >= 0 && done > ordered) throw new Error(`${text(job.title) || '작업'} 완료수량은 발주수량 ${ordered}보다 클 수 없습니다`);
    return { id: job.id, patch: { done_qty: done, checked_at: at, checked_by: actor || null } };
  });
}

export function clonedTechPack(pack) {
  if (!pack?.config || typeof pack.config !== 'object') throw new Error('제작형 작업지시서만 복제할 수 있습니다');
  const config = JSON.parse(JSON.stringify(pack.config));
  config.styleName = `${text(pack.style_name || config.styleName) || '무제'} 복사본`;
  config.styleNo = '';
  return { config, sourceId: pack.id, brand_id: pack.brand_id || null };
}
