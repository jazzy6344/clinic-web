// ผังฟันและใบพิมพ์ A4 ตามแบบฟอร์ม DENTAL PATIENT RECORD
window.Sheet = (() => {
  'use strict';

  // สร้าง element โดยใส่ข้อความเป็น text เสมอ จึงไม่มีทางรันโค้ดที่ปนมากับข้อมูลคนไข้
  function build(el, props, kids) {
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.setAttribute('class', v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
    return el;
  }
  const h = (tag, props, ...kids) => build(document.createElement(tag), props, kids);
  const s = (tag, props, ...kids) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, kids);

  const shortDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
  const money = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-US'));

  function yearsBetween(from, to) {
    const [y, m, d] = from.split('-').map(Number);
    const [ty, tm, td] = to.split('-').map(Number);
    return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  }
  // อายุ ณ วันที่กำหนด จากวันเกิด หรือจากอายุที่กรอกไว้บวกเวลาที่ผ่านไป
  function ageAt(p, iso) {
    if (p.birth_date) return Math.max(0, yearsBetween(p.birth_date, iso));
    if (p.age_years === null || p.age_years === undefined) return null;
    return Math.max(0, p.age_years + (p.age_on ? yearsBetween(p.age_on, iso) : 0));
  }

  // ---------- ผังฟัน ----------

  const MARKS = {
    D: 'Caries', F: 'Filling', M: 'Missing', R: 'Root Canal', CR: 'Crown', E: 'Extraction', IMP: 'Implant', 0: 'Teeth',
    calculus: 'Calculus', gingivitis: 'Gingivitis', periodontitis: 'Periodontitis', other: 'Other',
  };
  const MARK_ORDER = ['D', 'F', 'M', 'R', 'CR', 'E', 'IMP', '0', 'calculus', 'gingivitis', 'periodontitis', 'other'];
  const isShape = (m) => m.length > 3;
  const markName = (m) => (isShape(m) ? MARKS[m] : `${m} = ${MARKS[m]}`);

  // x คือกึ่งกลางของฟันแต่ละซี่ในภาพ
  const CHARTS = {
    permanent: {
      img: 'img/teeth.png', w: 687, h: 190, mid: 98, crown: [60, 132], step: 16, size: 16, num: 14,
      upper: [[18, 23], [17, 66], [16, 107], [15, 149], [14, 192], [13, 232], [12, 270], [11, 312],
        [21, 372], [22, 416], [23, 455], [24, 496], [25, 538], [26, 580], [27, 620], [28, 662]],
      lower: [[48, 23], [47, 66], [46, 107], [45, 150], [44, 192], [43, 232], [42, 273], [41, 314],
        [31, 370], [32, 410], [33, 453], [34, 495], [35, 537], [36, 580], [37, 620], [38, 662]],
    },
    primary: {
      img: 'img/baby-teeth.png', w: 423, h: 102, mid: 46, crown: [29, 65], step: 12, size: 12, num: 11,
      upper: [[55, 23], [54, 67], [53, 107], [52, 148], [51, 189], [61, 245], [62, 287], [63, 327], [64, 367], [65, 408]],
      lower: [[85, 22], [84, 66], [83, 108], [82, 149], [81, 190], [71, 245], [72, 287], [73, 327], [74, 368], [75, 408]],
    },
  };

  function mark(m, x, y, size) {
    const r = size * 0.42;
    if (m === 'calculus') return s('path', { class: 'mk', d: `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z` });
    if (m === 'gingivitis') return s('path', { class: 'mk', d: `M${x - r} ${y + r}L${x + r} ${y - r}` });
    if (m === 'other') return s('circle', { class: 'mk', cx: x, cy: y, r });
    if (m === 'periodontitis') return s('path', { class: 'mk',
      d: `M${x - r} ${y - r}h${2 * r}v${2 * r}h${-2 * r}ZM${x - r} ${y}L${x} ${y - r}M${x - r} ${y + r}L${x + r} ${y - r}M${x} ${y + r}L${x + r} ${y}` });
    return s('text', { class: 'mt', x, y: y + size * 0.36, 'font-size': size }, m);
  }
  const markIcon = (m) => s('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, mark(m, 8, 8, 15));

  // teeth: { "16": ["D", "CR"] }  onPick: ถ้ามีจะกดเลือกซี่ฟันได้
  function chart(kind, teeth, { onPick, selected } = {}) {
    const c = CHARTS[kind];
    const top = c.num + 6;
    const total = top + c.h + c.num + 6;
    const nodes = [];
    const row = (list, upper) => list.forEach(([no, x]) => {
      const marks = teeth[no] || [];
      const half = c.w > 500 ? 20 : 19;
      const parts = [
        onPick && s('rect', { class: 'hit', x: x - half, width: half * 2, rx: 3,
          y: upper ? 0 : top + c.mid + 2, height: upper ? top + c.mid - 2 : total - top - c.mid - 2 }),
        s('text', { class: 'no', x, y: upper ? c.num : total - 3, 'font-size': c.num }, String(no)),
        marks.map((m, i) => mark(m, x, top + c.crown[upper ? 0 : 1] + (upper ? -1 : 1) * i * c.step, c.size)),
      ];
      nodes.push(s('g', onPick ? {
        class: `tooth${selected === no ? ' sel' : ''}`, role: 'button', tabindex: '0', 'data-no': no,
        'aria-label': `ແຂ້ວ ${no}${marks.length ? `: ${marks.map((m) => MARKS[m]).join(', ')}` : ''}`,
        onclick: () => onPick(no),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(no); } },
      } : {}, parts));
    });
    row(c.upper, true);
    row(c.lower, false);
    return s('svg', { class: `chart ${kind}`, viewBox: `0 0 ${c.w} ${total}`, role: 'group' },
      s('image', { href: c.img, x: 0, y: top, width: c.w, height: c.h }), nodes);
  }

  const teethText = (teeth) => Object.entries(teeth || {})
    .map(([no, marks]) => `${no}: ${marks.map((m) => (isShape(m) ? MARKS[m] : m)).join(', ')}`).join(' · ');

  // ---------- ใบพิมพ์ ----------

  const box = (on) => h('span', { class: on ? 'box on' : 'box' });
  const tick = (on, label) => h('span', { class: 'tick' }, box(on), label);
  // มีค่าก็แสดงค่า ไม่มีก็เว้นเส้นประไว้เขียนด้วยปากกา
  const val = (v, width = 'm') => (v || v === 0
    ? h('span', { class: 'v' }, String(v)) : h('span', { class: `dots ${width}` }));
  const cell = (label, v, cls = '') => h('div', { class: `cell ${cls}` }, h('b', null, label), ' ', (v || v === 0) && h('span', { class: 'v' }, String(v)));
  const footerBar = (cfg) => h('div', { class: 'bar foot' },
    h('b', null, '⌖ DENTAL 32 COMPREHENSIVE DENTAL SERVICE'), h('span', null, `☎ ${cfg.phone}`),
    h('span', null, '● Dental 32 Clinic'), h('span', null, '● @dental32'));

  function examPaper(cfg, p, v) {
    const f = v.form || {};
    const yn = (label, key, yes = 'ມີ / Yes', no = 'ບໍ່ມີ / No') => h('div', { class: 'hist' }, h('b', null, label),
      h('p', null, tick(f[key] === 'no', no), ' ', tick(f[key] === 'yes', yes), ' ', val(f[`${key}_text`], 's')));
    const pick = (key, value, label) => tick([].concat(f[key] || []).includes(value), label);
    const classes = (key) => [['1', 'Class I'], ['2', 'Class II'], ['3', 'Class III']].map(([k, t]) => pick(key, k, t));
    const levels = (key) => [['mild', 'Mild'], ['moderate', 'Moderate'], ['severe', 'Severe']].map(([k, t]) => pick(key, k, t));
    const block = (label, value) => h('div', { class: 'dx' }, h('b', null, label), h('div', { class: 'v' }, value || ''));
    const [y, m, d] = v.visit_date.split('-');

    return h('section', { class: 'paper exam' },
      h('header', { class: 'phead' },
        h('img', { src: 'img/logo.jpg', alt: 'Dental 32' }),
        h('div', null,
          h('h1', null, 'ໃບກວດຄົນເຈັບທັນຕະກຳ'), h('h2', null, 'DENTAL PATIENT RECORD'),
          h('p', null, `ສະຖານທີ່: ບ້ານຫົວຂົວ ເມືອງໄຊເສດຖາ ນະຄອນຫຼວງວຽງຈັນ  ☎  ${cfg.phone}`)),
        h('div', { class: 'hn' }, h('b', null, 'ເລກທີຄົນເຈັບ (HN)'), h('b', null, 'Patient No. (HN)'), h('span', { class: 'v' }, p.code))),

      h('div', { class: 'info' },
        h('div', { class: 'row1' },
          h('div', { class: 'bar' }, '1. ຂໍ້ມູນຄົນເຈັບ / Patient Information'),
          h('div', null, h('b', null, 'ວັນທີກວດ / Examination date '), h('span', { class: 'v' }, `${d} / ${m} / ${y}`))),
        h('div', { class: 'cells' },
          cell('ຊື່-ນາມສະກຸນ / Name :', p.full_name), cell('ອາຍຸ / Age', ageAt(p, v.visit_date)),
          h('div', { class: 'cell' }, h('b', null, 'ເພດ / Sex '), tick(p.sex === 'male', 'ຊາຍ / Male'), ' ', tick(p.sex === 'female', 'ຍິງ / Female')),
          cell('ບ້ານ/ທີ່ຢູ່ / Address :', p.address), cell('ເມືອງ / District', p.district), cell('ແຂວງ / Province:', p.province),
          cell('ໂທລະສັບ / Phone :', p.phone), cell('ອາຊີບ / Occupation:', p.occupation, 'span2'),
          cell('ຜູ້ຕິດຕໍ່ສຸກເສີນ / Emergency contact :', p.emergency_name), cell('ເບີໂທຜູ້ຕິດຕໍ່ສຸກເສິນ / Emergency Tel', p.emergency_phone, 'whole'), cell('ເລກ HN / HN :', p.code))),

      h('div', { class: 'mid' },
        h('div', { class: 'left' },
          h('div', { class: 'bar' }, 'ປະຫວັດ  Medical History'),
          yn('ພະຍາດປະຈຳຕົວ/Medical condition', 'condition'),
          yn('ປະຫວັດແພ້ / Allergy history', 'allergy'),
          yn('ຢາທີ່ໃຊ້ປະຈຳ / Regular medication', 'regular_med'),
          yn('ພະຍາດຕິດຕໍ່/Communicable disease', 'communicable'),
          h('div', { class: 'hist' }, h('b', null, 'ການຖືພາ / Pregnancy'),
            h('p', null, tick(f.pregnant === 'no', 'ບໍ່ / No'), ' ', tick(f.pregnant === 'yes', 'ແມ່ນ / Yes')),
            h('p', null, 'ອາທິດ / weeks : ', val(f.pregnant_weeks, 's'))),
          h('div', { class: 'hist last' }, h('b', null, 'ອື່ນໆ / Other'), h('p', null, h('span', { class: 'v' }, f.history_other || '')))),
        h('div', { class: 'right' },
          h('div', { class: 'row1' }, h('div', { class: 'bar' }, '2. ຜັງແຂ້ວ / Dental Chart'), h('b', null, 'ແຂ້ວແທ້ / Permanent Dentition')),
          chart('permanent', f.teeth || {}),
          h('div', { class: 'legend' }, h('b', null, 'ສັນຍາລັກ/Symbols: '),
            MARK_ORDER.map((k) => h('span', null, isShape(k) ? [markIcon(k), ' ', MARKS[k]] : markName(k), k === 'other' && [' ', val(f.chart_other, 's')]))),
          h('div', { class: 'baby' },
            h('div', null, h('b', null, 'ແຂ້ວນ້ຳນົມ / Primary Dentition'), chart('primary', f.teeth || {})),
            h('div', { class: 'notes' }, h('b', null, 'ໝາຍເຫດ/Notes'),
              f.chart_notes ? h('div', { class: 'v' }, f.chart_notes) : [val('', 'full'), val('', 'full')])))),

      h('div', { class: 'low' },
        h('div', { class: 'left' },
          h('div', { class: 'bar' }, '3. ການບົ່ງມະຕິ / Diagnosis'),
          block('ອາການສຳຄັນ / Chief Complaint (CC)', v.symptoms),
          block('ອາການປະຈຸບັນ / History of Present Illness', f.hpi),
          block('ສິ່ງທີ່ກວດພົບ / Clinical Findings', f.findings),
          block('ການບົ່ງມະຕິ / Diagnosis', v.diagnosis),
          block('ແຜນການປິ່ນປົວ / Treatment Plan', v.treatment_plan)),
        h('div', { class: 'right' },
          h('div', { class: 'bar' }, '4. ການກວດເພື່ອການຈັດແຂ້ວ / Orthodontic Examination'),
          h('div', { class: 'ortho' },
            h('div', null, h('b', null, 'Skeletal '), classes('skeletal')),
            h('div', null, h('b', null, 'Dental '), classes('dental')),
            h('div', null, h('b', null, 'Overjet '), val(f.overjet, 'xs'), ' mm   ', h('b', null, 'Overbite '), val(f.overbite, 'xs'), ' %'),
            h('div', null, h('b', null, 'Midline '), pick('midline', 'normal', 'ກົງ / Normal'), h('br'),
              pick('midline', 'left', 'ບ່ຽງຊ້າຍ / Left'), ' ', val(f.midline_left, 'xs'), ' mm', h('br'),
              pick('midline', 'right', 'ບ່ຽງຂວາ / Right'), ' ', val(f.midline_right, 'xs'), ' mm'),
            h('div', null, h('b', null, 'Crossbite '), pick('crossbite', 'no', 'ບໍ່ມີ / No'), pick('crossbite', 'anterior', 'Anterior'), pick('crossbite', 'posterior', 'Posterior')),
            h('div', null, h('b', null, 'Open Bite '), pick('openbite', 'no', 'ບໍ່ມີ / No'), pick('openbite', 'yes', 'ມີ / Yes')),
            h('div', null, h('b', null, 'Crowding '), levels('crowding')),
            h('div', null, h('b', null, 'Spacing '), levels('spacing')),
            h('div', null, h('b', null, 'Canine Relationship'), h('br'), 'Right ', val(f.canine_right, 's'), ' Left ', val(f.canine_left, 's')),
            h('div', null, h('b', null, 'Molar Relationship'), h('br'), 'Right ', val(f.molar_right, 's'), ' Left ', val(f.molar_left, 's')),
            h('div', null, h('b', null, 'Facial Profile '), pick('profile', 'straight', 'Straight'), pick('profile', 'convex', 'Convex'), pick('profile', 'concave', 'Concave')),
            h('div', null, h('b', null, 'TMJ '), pick('tmj', 'normal', 'ປົກກະຕິ / Normal'), pick('tmj', 'symptoms', 'ມີອາການ / Symptoms:'), ' ', val(f.tmj_text, 's'))),
          h('p', { class: 'line' }, h('b', null, 'ການບົ່ງມະຕິຈັດແຂ້ວ / Orthodontic Diagnosis '), val(f.ortho_diagnosis)),
          h('p', { class: 'line' }, h('b', null, 'ແຜນການປິ່ນປົວຈັດແຂ້ວ / Orthodontic Treatment Plan '), val(f.ortho_plan)))),

      h('div', { class: 'sign' },
        h('div', null, h('b', null, 'ທັນຕະແພດຜູ້ກວດ :'), h('b', null, 'Dentist: '), h('span', { class: 'v' }, f.dentist || '')),
        h('div', null, h('b', null, 'ຜູ້ຊ່ວຍທັນຕະແພດ:'), h('b', null, 'Dental Assistant '), h('span', { class: 'v' }, f.assistant || '')),
        h('div', null, h('b', null, 'ໝາຍເຫດເພີ່ມເຕີມ:'), h('b', null, 'Additional Notes '), h('span', { class: 'v' }, f.notes || ''))),
      footerBar(cfg));
  }

  const ROWS = 13;
  function appointmentPapers(cfg, p) {
    const rows = p.appointments || [];
    const pages = Math.max(1, Math.ceil(rows.length / ROWS));
    return Array.from({ length: pages }, (_, i) => h('section', { class: 'paper appts' },
      footerBar(cfg),
      h('h1', null, 'ຕາຕະລາງນັດລູກຄ້າ'),
      h('p', { class: 'owner' }, `${p.full_name}   HN ${p.code}`, pages > 1 && `   ${i + 1}/${pages}`),
      h('table', null,
        h('thead', null, h('tr', null, ['ວັນທີ / ເດືອນ / ປີ', 'ລາຍການ', 'ຈຳນວນເງິນ', 'ລາຍເຊັນຄົນເຈັບ', 'ລາຍເຊັນທັນຕະແພດ'].map((t) => h('th', null, t)))),
        h('tbody', null, Array.from({ length: ROWS }, (_x, r) => {
          const a = rows[i * ROWS + r];
          return h('tr', null, h('td', null, shortDate(a?.appt_date)), h('td', null, a?.item), h('td', { class: 'amount' }, money(a?.amount)), h('td'), h('td'));
        })))));
  }

  // ถ้าข้อความยาวจนเกินหน้า ให้ย่อเฉพาะข้อความที่กรอกจนพอดี A4 หนึ่งหน้า
  function fit(paper) {
    const limit = paper.offsetWidth * (297 / 210) + 1;
    for (let k = 1; k >= 0.6; k -= 0.05) {
      paper.style.setProperty('--k', k.toFixed(2));
      if (paper.offsetHeight <= limit) return true;
    }
    return false;
  }

  return { h, chart, markIcon, MARKS, MARK_ORDER, isShape, markName, teethText, shortDate, money, yearsBetween, ageAt, examPaper, appointmentPapers, fit };
})();
