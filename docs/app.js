(() => {
  'use strict';

  const cfg = window.CLINIC_CONFIG;
  const app = document.getElementById('app');
  const toastBox = document.getElementById('toast');
  const SEX = { male: 'ชาย', female: 'หญิง', other: 'อื่น ๆ' };

  let sb;
  let doctorName = '';
  let shell = null;      // องค์ประกอบของหน้าหลักหลังล็อกอิน
  let current = null;    // คนไข้ที่เปิดอยู่
  let dirty = false;     // มีฟอร์มที่ยังไม่บันทึก
  let searchRun = 0;
  let openRun = 0;

  // ---------- เครื่องมือ ----------

  // สร้าง element โดยใส่ข้อความเป็น text เสมอ จึงไม่มีทางรันโค้ดที่ปนมากับข้อมูลคนไข้
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return el;
  }

  const pad = (n) => String(n).padStart(2, '0');
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // รับ วว/ดด/ปปปป ทั้ง ค.ศ. และ พ.ศ. คืนค่าเป็น yyyy-mm-dd หรือ null
  function parseBirth(text) {
    const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(text.trim());
    if (!m) return null;
    const day = +m[1];
    const month = +m[2];
    const year = +m[3] > 2400 ? +m[3] - 543 : +m[3];
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    return year >= 1900 && iso <= today() ? iso : null;
  }

  const shortDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
  function longDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat('th-TH-u-ca-gregory', { day: 'numeric', month: 'long', year: 'numeric' })
      .format(new Date(y, m - 1, d));
  }
  function age(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const [ty, tm, td] = today().split('-').map(Number);
    return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  }

  let toastTimer;
  function toast(msg) {
    toastBox.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastBox.textContent = ''; }, 4000);
  }

  function explain(err) {
    const msg = String(err?.message || err);
    if (/invalid login credentials/i.test(msg)) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
    if (/fetch|network/i.test(msg)) return 'เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
    if (/jwt|permission denied|row-level security/i.test(msg)) return 'ไม่มีสิทธิ์หรือหมดเวลาใช้งาน กรุณาออกจากระบบแล้วเข้าใหม่';
    return `ทำรายการไม่สำเร็จ: ${msg}`;
  }

  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }

  const canLeave = () => !dirty || confirm('ข้อมูลที่กรอกยังไม่ได้บันทึก ต้องการออกจากหน้านี้หรือไม่?');
  window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

  // ---------- ล็อกอิน ----------

  function showLogin(message = '') {
    shell = null;
    current = null;
    dirty = false;
    const email = h('input', { id: 'email', type: 'email', autocomplete: 'username', required: true });
    const password = h('input', { id: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const error = h('p', { class: 'error', role: 'alert' }, message);
    const submit = h('button', { class: 'primary' }, 'เข้าสู่ระบบ');
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        error.textContent = '';
        try {
          const res = await sb.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
          if (res.error) throw res.error;
          await enter();
        } catch (err) {
          error.textContent = explain(err);
          submit.disabled = false;
        }
      },
    },
    h('div', { class: 'field' }, h('label', { for: 'email' }, 'อีเมล'), email),
    h('div', { class: 'field' }, h('label', { for: 'password' }, 'รหัสผ่าน'), password),
    error, submit);
    app.replaceChildren(h('main', { class: 'login' },
      h('h1', null, cfg.clinicName),
      h('p', { class: 'muted' }, 'ระบบข้อมูลคนไข้ สำหรับหมอเท่านั้น'),
      form));
    email.focus();
  }

  async function enter() {
    doctorName = await rpc('my_doctor_name');
    if (!doctorName) {
      await sb.auth.signOut({ scope: 'local' });
      showLogin('บัญชีนี้ยังไม่ได้รับสิทธิ์หมอ กรุณาติดต่อผู้ดูแลระบบ');
      return;
    }
    showShell();
    await search();
  }

  async function logout() {
    if (!canLeave()) return;
    await sb.auth.signOut({ scope: 'local' });
    showLogin();
  }

  // ---------- หน้าหลักและค้นหา ----------

  function showShell() {
    let timer;
    const input = h('input', {
      id: 'q', type: 'search', autocomplete: 'off', 'aria-describedby': 'q-hint',
      oninput: () => { clearTimeout(timer); timer = setTimeout(search, 250); },
    });
    const status = h('p', { id: 'q-hint', class: 'muted small', 'aria-live': 'polite' });
    const list = h('ol', { class: 'results' });
    const main = h('main', { class: 'main' });
    const root = h('div', { class: 'shell', 'data-view': 'list' },
      h('header', { class: 'top' },
        h('h1', null, cfg.clinicName),
        h('span', { class: 'who muted' }, doctorName),
        h('button', { onclick: () => { if (canLeave()) showBackup(); } }, 'สำรองข้อมูล'),
        h('button', { onclick: logout }, 'ออกจากระบบ')),
      h('section', { class: 'side', 'aria-label': 'ค้นหาคนไข้' },
        h('div', { class: 'finder' },
          h('label', { for: 'q' }, 'ค้นหาคนไข้'),
          input, status,
          h('button', { class: 'primary', onclick: () => { if (canLeave()) showPatientForm(null); } }, 'เพิ่มคนไข้ใหม่')),
        list),
      main);
    shell = { root, input, status, list, main };
    app.replaceChildren(root);
    showBlank();
  }

  function setMain(view, ...nodes) {
    dirty = false;
    shell.root.dataset.view = view;
    shell.main.replaceChildren(...nodes);
    shell.main.scrollTop = 0;
  }

  function showBlank() {
    openRun++;
    current = null;
    setMain('list', h('p', { class: 'blank' }, 'เลือกคนไข้จากรายชื่อ หรือเพิ่มคนไข้ใหม่'));
    markSelected();
  }

  function markSelected() {
    for (const b of shell.list.querySelectorAll('button'))
      b.setAttribute('aria-current', String(b.dataset.id === current?.id));
  }

  async function search() {
    if (!shell) return;
    const run = ++searchRun;
    const text = shell.input.value.trim();
    const birth = parseBirth(text);
    let rows;
    try {
      rows = await rpc('search_patients', { p_text: birth ? '' : text, p_birth: birth });
    } catch (err) {
      if (run === searchRun && shell) shell.status.textContent = explain(err);
      return;
    }
    if (run !== searchRun || !shell) return;
    if (!text) shell.status.textContent = 'ชื่อ เบอร์โทร รหัส หรือวันเกิด เช่น 15/03/1990';
    else if (!rows.length) shell.status.textContent = 'ไม่พบคนไข้ที่ตรงกับคำค้นหา';
    else if (rows.length === 100) shell.status.textContent = 'แสดง 100 คนแรก พิมพ์เพิ่มเพื่อให้แคบลง';
    else shell.status.textContent = birth ? `เกิดวันที่ ${longDate(birth)}: ${rows.length} คน` : `พบ ${rows.length} คน`;
    shell.list.replaceChildren(...rows.map((p) => h('li', null,
      h('button', { 'data-id': p.id, onclick: () => { if (canLeave()) openPatient(p.id); } },
        h('span', { class: 'name' }, p.full_name),
        h('span', { class: 'num small' }, p.code),
        h('span', { class: 'muted small num' },
          [p.birth_date && shortDate(p.birth_date), p.phone].filter(Boolean).join(' · ') || 'ไม่มีวันเกิดและเบอร์โทร')))));
    markSelected();
  }

  // ---------- แฟ้มคนไข้ ----------

  async function openPatient(id) {
    const run = ++openRun;
    let p;
    try {
      p = await rpc('get_patient', { p_id: id });
    } catch (err) {
      toast(explain(err));
      return;
    }
    if (run !== openRun || !shell) return;
    if (!p) { toast('ไม่พบข้อมูลคนไข้'); return; }
    current = p;
    showPatient();
  }

  const backButton = () => h('button', { class: 'back', onclick: () => { if (canLeave()) showBlank(); } }, 'กลับไปรายชื่อ');
  const fact = (name, value, wide) => h('div', { class: wide ? 'wide' : '' }, h('dt', null, name), h('dd', null, value || 'ไม่ได้ระบุ'));

  function showPatient() {
    const p = current;
    setMain('detail', h('article', { class: 'page' },
      backButton(),
      h('div', { class: 'title' },
        h('div', null,
          h('h2', { tabindex: '-1' }, p.full_name),
          h('p', { class: 'muted num' }, `รหัสคนไข้ ${p.code}`)),
        h('div', { class: 'actions' },
          h('button', { onclick: () => window.print() }, 'พิมพ์'),
          h('button', { onclick: () => showPatientForm(p) }, 'แก้ไขข้อมูล'),
          h('button', { class: 'primary', onclick: () => showVisitForm(null) }, 'บันทึกการรักษา'))),
      p.allergies && h('p', { class: 'allergy' }, h('strong', null, 'แพ้ยา/อาหาร: '), p.allergies),
      h('dl', { class: 'facts' },
        fact('วันเกิด', p.birth_date && `${longDate(p.birth_date)} (${age(p.birth_date)} ปี)`),
        fact('เพศ', SEX[p.sex]),
        fact('เบอร์โทร', p.phone),
        !p.allergies && fact('แพ้ยา/อาหาร', ''),
        fact('โรคประจำตัว', p.conditions, true),
        fact('ที่อยู่', p.address, true)),
      h('section', { class: 'history' },
        h('h3', null, `ประวัติการรักษา (${p.visits.length} ครั้ง)`),
        p.visits.length
          ? p.visits.map(visitEntry)
          : h('p', { class: 'muted' }, 'ยังไม่มีประวัติการรักษา'))));
    markSelected();
  }

  function visitEntry(v) {
    const edited = v.updated_at !== v.created_at;
    const row = (name, value) => value && h('div', null, h('dt', null, name), h('dd', null, value));
    return h('article', { class: 'visit' },
      h('strong', null, longDate(v.visit_date)),
      h('dl', null,
        row('อาการ', v.symptoms),
        row('ผลวินิจฉัย', v.diagnosis),
        row('แผนการรักษา', v.treatment_plan),
        row('ยาที่ให้', v.medications),
        row('นัดครั้งต่อไป', v.next_appointment && longDate(v.next_appointment))),
      h('footer', null,
        h('span', { class: 'muted small' },
          `บันทึกโดย ${v.created_by_name || 'ไม่ทราบชื่อ'}${edited ? ` แก้ไขล่าสุดโดย ${v.updated_by_name || 'ไม่ทราบชื่อ'}` : ''}`),
        h('button', { onclick: () => showVisitForm(v) }, 'แก้ไข')));
  }

  // ---------- ฟอร์ม ----------

  function field(name, label, control, { wide, hint } = {}) {
    control.id = `f-${name}`;
    control.name = name;
    return h('div', { class: `field${wide ? ' wide' : ''}` }, h('label', { for: control.id }, label), control, hint);
  }
  const area = (value) => h('textarea', { rows: 3, value: value || '' });

  function showForm(title, subtitle, fields, onSave, onCancel) {
    const error = h('p', { class: 'error wide', role: 'alert' });
    const save = h('button', { class: 'primary' }, 'บันทึก');
    const form = h('form', {
      class: 'form',
      oninput: () => { dirty = true; },
      onsubmit: async (e) => {
        e.preventDefault();
        const data = {};
        for (const [k, v] of new FormData(form)) data[k] = v.trim() || null;
        save.disabled = true;
        error.textContent = '';
        try {
          await onSave(data);
        } catch (err) {
          error.textContent = explain(err);
        } finally {
          save.disabled = false;
        }
      },
    }, fields, error,
    h('div', { class: 'actions wide' }, save,
      h('button', { type: 'button', onclick: () => { if (canLeave()) onCancel(); } }, 'ยกเลิก')));
    setMain('detail', h('div', { class: 'page' }, h('h2', null, title), subtitle && h('p', { class: 'muted' }, subtitle), form));
    form.elements[0].focus();
  }

  async function afterSave(id, message) {
    dirty = false;
    toast(message);
    await Promise.all([openPatient(id), search()]);
  }

  function showPatientForm(p) {
    openRun++;
    const birthHint = h('span', { class: 'muted small' });
    const birth = h('input', { inputmode: 'text', autocomplete: 'off', placeholder: 'วว/ดด/ปปปป', value: shortDate(p?.birth_date) });
    const checkBirth = () => {
      const iso = parseBirth(birth.value);
      birth.setCustomValidity(birth.value.trim() && !iso ? 'กรอกวันเกิดเป็น วัน/เดือน/ปี เช่น 15/03/1990 หรือ 15/03/2533' : '');
      birthHint.textContent = iso ? `${longDate(iso)} อายุ ${age(iso)} ปี` : 'ใช้ปี ค.ศ. หรือ พ.ศ. ก็ได้';
    };
    birth.addEventListener('input', checkBirth);
    checkBirth();
    const sex = h('select', null, h('option', { value: '' }, 'ไม่ได้ระบุ'),
      Object.entries(SEX).map(([k, v]) => h('option', { value: k }, v)));
    sex.value = p?.sex || '';

    showForm(p ? 'แก้ไขข้อมูลคนไข้' : 'เพิ่มคนไข้ใหม่',
      p ? `${p.full_name} ${p.code}` : 'ระบบจะออกรหัสคนไข้ให้หลังบันทึก',
      [
        field('full_name', 'ชื่อและนามสกุล', h('input', { required: true, pattern: '.*\\S.*', autocomplete: 'off', value: p?.full_name || '' }), { wide: true }),
        field('birth_date', 'วันเกิด', birth, { hint: birthHint }),
        field('sex', 'เพศ', sex),
        field('phone', 'เบอร์โทร', h('input', { type: 'tel', autocomplete: 'off', value: p?.phone || '' }), { wide: true }),
        field('allergies', 'แพ้ยา/อาหาร', area(p?.allergies), { wide: true }),
        field('conditions', 'โรคประจำตัว', area(p?.conditions), { wide: true }),
        field('address', 'ที่อยู่', area(p?.address), { wide: true }),
      ],
      async (data) => {
        data.birth_date = data.birth_date && parseBirth(data.birth_date);
        if (!p) {
          const same = (await rpc('search_patients', { p_text: data.full_name, p_birth: data.birth_date }))
            .find((x) => x.full_name.toLowerCase() === data.full_name.toLowerCase());
          if (same && !confirm(`มีคนไข้ชื่อ ${same.full_name} (${same.code}) อยู่แล้ว ต้องการเพิ่มเป็นคนใหม่หรือไม่?`)) return;
        }
        const id = await rpc('save_patient', { p_id: p?.id ?? null, p_data: data });
        await afterSave(id, p ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มคนไข้แล้ว');
      },
      p ? showPatient : showBlank);
    if (!p) { current = null; markSelected(); }
  }

  function showVisitForm(v) {
    openRun++;
    const p = current;
    const date = h('input', { type: 'date', required: true, value: v?.visit_date || today() });
    const next = h('input', { type: 'date', value: v?.next_appointment || '' });
    const syncMin = () => { next.min = date.value; };
    date.addEventListener('input', syncMin);
    syncMin();
    showForm(v ? 'แก้ไขการรักษา' : 'บันทึกการรักษา', `${p.full_name} ${p.code}`,
      [
        field('visit_date', 'วันที่มาตรวจ', date),
        field('next_appointment', 'นัดครั้งต่อไป', next),
        p.allergies && h('p', { class: 'allergy wide' }, h('strong', null, 'แพ้ยา/อาหาร: '), p.allergies),
        field('symptoms', 'อาการ', h('textarea', { rows: 3, required: true, value: v?.symptoms || '' }), { wide: true }),
        field('diagnosis', 'ผลวินิจฉัย', area(v?.diagnosis), { wide: true }),
        field('treatment_plan', 'แผนการรักษา', area(v?.treatment_plan), { wide: true }),
        field('medications', 'ยาที่ให้', area(v?.medications), { wide: true }),
      ],
      async (data) => {
        if (!data.symptoms) throw new Error('กรุณากรอกอาการ');
        await rpc('save_visit', { p_id: v?.id ?? null, p_patient: p.id, p_data: data });
        await afterSave(p.id, 'บันทึกการรักษาแล้ว');
      },
      showPatient);
  }

  // ---------- สำรองข้อมูล ----------

  // อ่านทั้งตารางทีละหน้าโดยไล่ตาม key จนกว่าจะไม่มีแถวเหลือ (Supabase จำกัดจำนวนแถวต่อครั้ง)
  async function readAll(table, key, columns = '*') {
    const rows = [];
    for (;;) {
      let query = sb.from(table).select(columns).order(key).limit(1000);
      if (rows.length) query = query.gt(key, rows[rows.length - 1][key]);
      const { data, error } = await query;
      if (error) throw error;
      if (!data.length) return rows;
      rows.push(...data);
    }
  }

  async function readBackup() {
    // อ่าน visits ก่อน patients เพื่อให้คนไข้ของทุกประวัติอยู่ในไฟล์เสมอ แม้มีหมอบันทึกอยู่ระหว่างนั้น
    const visits = await readAll('visits', 'id');
    const patients = await readAll('patients', 'id');
    const doctors = await readAll('doctors', 'user_id');
    if (!doctors.length) throw new Error('permission denied');
    return { format: 'clinic-backup', version: 1, created_at: new Date().toISOString(), doctors, patients, visits };
  }

  function csvCell(value) {
    let s = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;    // กัน Excel มองข้อความเป็นสูตร
    else if (/^0\d+$/.test(s)) s = `\t${s}`;     // กัน Excel ตัดเลข 0 หน้าเบอร์โทร
    return `"${s.replaceAll('"', '""')}"`;
  }

  function toCsv(b) {
    const doctor = new Map(b.doctors.map((d) => [d.user_id, d.name]));
    const visits = new Map();
    for (const v of b.visits) {
      if (!visits.has(v.patient_id)) visits.set(v.patient_id, []);
      visits.get(v.patient_id).push(v);
    }
    const rows = [['รหัสคนไข้', 'ชื่อ', 'วันเกิด', 'เพศ', 'เบอร์โทร', 'ที่อยู่', 'แพ้ยา/อาหาร', 'โรคประจำตัว',
      'วันที่มาตรวจ', 'อาการ', 'ผลวินิจฉัย', 'แผนการรักษา', 'ยาที่ให้', 'นัดครั้งต่อไป', 'บันทึกโดย']];
    for (const p of [...b.patients].sort((x, y) => x.no - y.no)) {
      const own = (visits.get(p.id) || [{}]).sort((x, y) => (x.visit_date < y.visit_date ? -1 : 1));
      for (const v of own) {
        rows.push([p.code, p.full_name, p.birth_date, SEX[p.sex], p.phone, p.address, p.allergies, p.conditions,
          v.visit_date, v.symptoms, v.diagnosis, v.treatment_plan, v.medications, v.next_appointment,
          doctor.get(v.created_by)]);
      }
    }
    return `\ufeff${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }

  function download(name, type, text) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = h('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function showBackup() {
    openRun++;
    current = null;
    const status = h('p', { role: 'status' });
    const last = h('p', { class: 'muted small' });
    const showLast = () => {
      const day = localStorage.getItem('clinic-last-backup');
      last.textContent = day ? `ดาวน์โหลดไฟล์สำรองจากเครื่องนี้ล่าสุด: ${longDate(day)}` : 'ยังไม่เคยดาวน์โหลดไฟล์สำรองจากเครื่องนี้';
    };
    const buttons = [];
    const run = async (kind) => {
      buttons.forEach((b) => { b.disabled = true; });
      status.className = '';
      status.textContent = 'กำลังเตรียมไฟล์...';
      try {
        const b = await readBackup();
        if (kind === 'json') {
          download(`clinic-backup-${today()}.json`, 'application/json', JSON.stringify(b));
          localStorage.setItem('clinic-last-backup', today());
          showLast();
        } else {
          download(`clinic-excel-${today()}.csv`, 'text/csv;charset=utf-8', toCsv(b));
        }
        status.textContent = `สร้างไฟล์แล้ว: คนไข้ ${b.patients.length} คน การรักษา ${b.visits.length} ครั้ง กรุณาตรวจว่าไฟล์อยู่ในเครื่อง`;
      } catch (err) {
        status.className = 'error';
        status.textContent = explain(err);
      } finally {
        buttons.forEach((b) => { b.disabled = false; });
      }
    };
    buttons.push(
      h('button', { class: 'primary', onclick: () => run('json') }, 'ดาวน์โหลดไฟล์สำรอง'),
      h('button', { onclick: () => run('csv') }, 'ดาวน์โหลดสำหรับ Excel'));
    showLast();
    setMain('detail', h('div', { class: 'page backup' },
      backButton(),
      h('h2', null, 'สำรองข้อมูล'),
      h('p', null, 'ไฟล์สำรอง (.json) ใช้กู้ข้อมูลกลับเข้าระบบ ส่วนไฟล์ Excel (.csv) ใช้เปิดอ่านเท่านั้น'),
      h('p', { class: 'allergy' }, 'ทั้งสองไฟล์มีข้อมูลคนไข้ทุกคนและไม่ได้ล็อกรหัส เก็บไว้ในที่ปลอดภัย และอย่าส่งผ่านแชท'),
      h('div', { class: 'actions' }, buttons),
      status, last));
    markSelected();
  }

  // ---------- เริ่มทำงาน ----------

  async function start() {
    document.title = `${cfg.clinicName} | ระบบข้อมูลคนไข้`;
    if (!cfg.supabaseUrl || !cfg.supabaseKey) {
      app.replaceChildren(h('main', { class: 'login' },
        h('h1', null, 'ยังไม่ได้เชื่อมต่อฐานข้อมูล'),
        h('p', null, 'กรุณาใส่ supabaseUrl และ supabaseKey ในไฟล์ config.js')));
      return;
    }
    // sessionStorage: ปิดแท็บแล้วต้องล็อกอินใหม่ เหมาะกับคอมพิวเตอร์ที่ใช้ร่วมกันในคลินิก
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: { storage: window.sessionStorage, detectSessionInUrl: false },
    });
    const { data } = await sb.auth.getSession();
    if (!data.session) { showLogin(); return; }
    try {
      await enter();
    } catch (err) {
      showLogin(explain(err));
    }
  }

  start();
})();
