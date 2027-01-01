(() => {
  'use strict';

  const cfg = window.CLINIC_CONFIG;
  const app = document.getElementById('app');
  const toastBox = document.getElementById('toast');
  const { h, shortDate, money, ageAt, teethText } = window.Sheet;
  const SEX = { male: 'ຊາຍ', female: 'ຍິງ', other: 'ອື່ນໆ' };
  const MONTHS = ['ມັງກອນ', 'ກຸມພາ', 'ມີນາ', 'ເມສາ', 'ພຶດສະພາ', 'ມິຖຸນາ', 'ກໍລະກົດ', 'ສິງຫາ', 'ກັນຍາ', 'ຕຸລາ', 'ພະຈິກ', 'ທັນວາ'];

  let sb;
  let doctorName = '';
  let shell = null;      // องค์ประกอบของหน้าหลักหลังล็อกอิน
  let current = null;    // คนไข้ที่เปิดอยู่
  let dirty = false;     // มีฟอร์มที่ยังไม่บันทึก
  let searchRun = 0;
  let openRun = 0;

  // ---------- เครื่องมือ ----------

  const pad = (n) => String(n).padStart(2, '0');
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // รับ วว/ดด/ปปปป ทั้ง ค.ศ. และ พ.ศ. คืนค่าเป็น yyyy-mm-dd หรือ null
  function parseDate(text) {
    const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(text.trim());
    if (!m) return null;
    const day = +m[1];
    const month = +m[2];
    const year = +m[3] > 2400 ? +m[3] - 543 : +m[3];
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return year >= 1900 ? `${year}-${pad(month)}-${pad(day)}` : null;
  }
  function parseBirth(text) {
    const iso = parseDate(text);
    return iso && iso <= today() ? iso : null;
  }

  // ช่องวันที่ที่แสดง วัน/เดือน/ปี เสมอ (ช่อง date ของเบราว์เซอร์เรียงตามภาษาเครื่อง) พร้อมปุ่มเปิดปฏิทิน
  function dateInput(iso, { required, check } = {}) {
    const input = h('input', { autocomplete: 'off', placeholder: 'ວວ/ດດ/ປປປປ', required });
    const picker = h('input', { type: 'date', class: 'picker-src', tabindex: '-1', 'aria-hidden': 'true' });
    input.iso = () => parseDate(input.value);
    input.validate = () => {
      const now = input.iso();
      input.setCustomValidity(input.value.trim() && !now ? 'ປ້ອນເປັນ ວັນ/ເດືອນ/ປີ ເຊັ່ນ 31/12/2026' : (now && check?.(now)) || '');
    };
    input.set = (value) => { input.value = shortDate(value); input.validate(); };
    input.addEventListener('input', input.validate);
    input.addEventListener('change', () => { if (input.iso()) input.set(input.iso()); });
    picker.addEventListener('input', () => {
      if (!picker.value) return;
      input.set(picker.value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    input.box = h('div', { class: 'date' }, input, picker,
      h('button', { type: 'button', 'aria-label': 'ເປີດປະຕິທິນ', onclick: () => { picker.value = input.iso() || ''; picker.showPicker(); } }, '📅'));
    input.set(iso);
    return input;
  }

  function longDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  }

  let toastTimer;
  function toast(msg) {
    toastBox.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastBox.textContent = ''; }, 4000);
  }

  function explain(err) {
    const msg = String(err?.message || err);
    if (/invalid login credentials/i.test(msg)) return 'ອີເມວ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ';
    if (/could not find the function|schema cache/i.test(msg)) return 'ຖານຂໍ້ມູນຍັງບໍ່ໄດ້ອັບເດດ ກະລຸນາຣັນໄຟລ໌ SQL ຫຼ້າສຸດໃນ Supabase';
    if (/fetch|network/i.test(msg)) return 'ເຊື່ອມຕໍ່ຖານຂໍ້ມູນບໍ່ໄດ້ ກະລຸນາກວດອິນເຕີເນັດແລ້ວລອງໃໝ່';
    if (/jwt|permission denied|row-level security/i.test(msg)) return 'ບໍ່ມີສິດ ຫຼື ໝົດເວລາໃຊ້ງານ ກະລຸນາອອກຈາກລະບົບແລ້ວເຂົ້າໃໝ່';
    if (/patient not found/i.test(msg)) return 'ບໍ່ພົບຄົນເຈັບນີ້ ອາດຖືກລຶບແລ້ວ';
    return `ເຮັດລາຍການບໍ່ສຳເລັດ: ${msg}`;
  }

  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }

  const canLeave = () => !dirty || confirm('ຂໍ້ມູນທີ່ປ້ອນຍັງບໍ່ໄດ້ບັນທຶກ ຕ້ອງການອອກຈາກໜ້ານີ້ບໍ່?');
  window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

  // ---------- ล็อกอิน ----------

  function showLogin(message = '') {
    shell = null;
    current = null;
    dirty = false;
    const email = h('input', { id: 'email', type: 'email', autocomplete: 'username', required: true });
    const password = h('input', { id: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const error = h('p', { class: 'error', role: 'alert' }, message);
    const submit = h('button', { class: 'primary' }, 'ເຂົ້າສູ່ລະບົບ');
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
    h('div', { class: 'field' }, h('label', { for: 'email' }, 'ອີເມວ'), email),
    h('div', { class: 'field' }, h('label', { for: 'password' }, 'ລະຫັດຜ່ານ'), password),
    error, submit);
    app.replaceChildren(h('main', { class: 'login' },
      h('img', { class: 'logo', src: 'img/logo.jpg', alt: '' }),
      h('h1', null, cfg.clinicName),
      h('p', { class: 'muted' }, 'ລະບົບຂໍ້ມູນຄົນເຈັບ ສຳລັບທ່ານໝໍເທົ່ານັ້ນ'),
      form));
    email.focus();
  }

  async function enter() {
    doctorName = await rpc('my_doctor_name');
    if (!doctorName) {
      await sb.auth.signOut({ scope: 'local' });
      showLogin('ບັນຊີນີ້ຍັງບໍ່ໄດ້ຮັບສິດທ່ານໝໍ ກະລຸນາຕິດຕໍ່ຜູ້ດູແລລະບົບ');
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
        h('button', { onclick: () => { if (canLeave()) showBackup(); } }, 'ສຳຮອງຂໍ້ມູນ'),
        h('button', { onclick: logout }, 'ອອກຈາກລະບົບ')),
      h('section', { class: 'side', 'aria-label': 'ຄົ້ນຫາຄົນເຈັບ' },
        h('div', { class: 'finder' },
          h('label', { for: 'q' }, 'ຄົ້ນຫາຄົນເຈັບ'),
          input, status,
          h('button', { class: 'primary', onclick: () => { if (canLeave()) showRecordForm(null, null); } }, 'ເພີ່ມຄົນເຈັບໃໝ່')),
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
    setMain('list', h('p', { class: 'blank' }, 'ເລືອກຄົນເຈັບຈາກລາຍຊື່ ຫຼື ເພີ່ມຄົນເຈັບໃໝ່'));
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
    if (!text) shell.status.textContent = 'ຊື່, ເບີໂທ, HN ຫຼື ວັນເກີດ ເຊັ່ນ 15/03/1990';
    else if (!rows.length) shell.status.textContent = 'ບໍ່ພົບຄົນເຈັບທີ່ຄົ້ນຫາ';
    else if (rows.length === 100) shell.status.textContent = 'ສະແດງ 100 ຄົນທຳອິດ ພິມເພີ່ມເພື່ອຄົ້ນຫາໃຫ້ແຄບລົງ';
    else shell.status.textContent = birth ? `ເກີດວັນທີ ${longDate(birth)}: ${rows.length} ຄົນ` : `ພົບ ${rows.length} ຄົນ`;
    shell.list.replaceChildren(...rows.map((p) => h('li', null,
      h('button', { 'data-id': p.id, onclick: () => { if (canLeave()) openPatient(p.id); } },
        h('span', { class: 'name' }, p.full_name),
        h('span', { class: 'num small' }, p.code),
        h('span', { class: 'muted small num' },
          [p.birth_date && shortDate(p.birth_date), p.phone].filter(Boolean).join(' · ') || 'ບໍ່ມີວັນເກີດ ແລະ ເບີໂທ')))));
    markSelected();
  }

  // ---------- แฟ้มคนไข้ ----------

  // คืนค่า true เมื่อเปิดสำเร็จ และ false เมื่ออ่านข้อมูลไม่ได้
  async function openPatient(id) {
    const run = ++openRun;
    let p;
    try {
      p = await rpc('get_patient', { p_id: id });
      if (!p) throw new Error('ບໍ່ພົບຂໍ້ມູນຄົນເຈັບ');
    } catch (err) {
      toast(explain(err));
      return false;
    }
    if (run !== openRun || !shell) return true;
    current = { ...p, appointments: p.appointments || [] };
    showPatient();
    return true;
  }

  const backButton = (back = showBlank, always = false) =>
    h('button', { class: always ? '' : 'back', onclick: () => { if (canLeave()) back(); } }, 'ກັບຄືນ');
  const fact = (name, value, wide) => h('div', { class: wide ? 'wide' : '' }, h('dt', null, name), h('dd', null, value || '-'));

  // ประวัติแพ้ล่าสุดที่หมอติ๊กไว้ ใบใหม่กว่าที่ไม่ได้ติ๊กจะไม่ลบคำเตือนจากใบเก่า
  function allergyOf(p) {
    const v = p.visits.find((x) => x.form?.allergy);
    if (!v) return p.allergies || '';
    return v.form.allergy === 'yes' ? v.form.allergy_text || 'ມີ (ບໍ່ໄດ້ລະບຸ)' : '';
  }
  const allergyNote = (text) => text && h('p', { class: 'allergy' }, h('strong', null, 'ປະຫວັດແພ້ / Allergy: '), text);

  function showPatient() {
    const p = current;
    const years = ageAt(p, today());
    setMain('detail', h('article', { class: 'page' },
      backButton(),
      h('div', { class: 'title' },
        h('div', null,
          h('h2', { tabindex: '-1' }, p.full_name),
          h('p', { class: 'muted num' }, [`HN ${p.code}`, SEX[p.sex], years !== null && `${years} ປີ`].filter(Boolean).join(' · '))),
        h('div', { class: 'actions' },
          h('button', { onclick: () => showPrint(null) }, 'ພິມຕາຕະລາງນັດ'),
          h('button', { class: 'primary', onclick: () => showRecordForm(p, null) }, 'ເພີ່ມໃບກວດໃໝ່'),
          h('button', { class: 'danger', onclick: (e) => removePatient(p, e.currentTarget) }, 'ລຶບຄົນເຈັບ'))),
      allergyNote(allergyOf(p)),
      h('dl', { class: 'facts' },
        fact('ວັນເກີດ', p.birth_date && longDate(p.birth_date)),
        fact('ໂທລະສັບ / Phone', p.phone),
        fact('ອາຊີບ / Occupation', p.occupation),
        fact('ຜູ້ຕິດຕໍ່ສຸກເສີນ / Emergency contact', [p.emergency_name, p.emergency_phone].filter(Boolean).join(' · ')),
        fact('ທີ່ຢູ່ / Address', [p.address, p.district, p.province].filter(Boolean).join(', '))),
      h('section', { class: 'history' },
        h('h3', null, `ໃບກວດ (${p.visits.length})`),
        p.visits.length ? p.visits.map(visitEntry) : h('p', { class: 'muted' }, 'ຍັງບໍ່ມີໃບກວດ')),
      appointmentSection(p)));
    markSelected();
  }

  // ซ่อนคนไข้จากหน้าเว็บ ข้อมูลยังกู้คืนได้จากฐานข้อมูล
  async function removePatient(p, button) {
    if (!confirm(`ລຶບ ${p.full_name} (HN ${p.code}) ອອກຈາກລາຍຊື່ບໍ່?\n\nໃບກວດ ${p.visits.length} ໃບ ແລະ ນັດ ${p.appointments.length} ລາຍການ ຈະບໍ່ສະແດງອີກ`)) return;
    button.disabled = true;
    try {
      await rpc('delete_patient', { p_id: p.id });
    } catch (err) {
      button.disabled = false;
      toast(explain(err));
      return;
    }
    if (current?.id === p.id) showBlank();
    toast(`ລຶບ ${p.full_name} ແລ້ວ`);
    await search();
  }

  function visitEntry(v) {
    const f = v.form || {};
    const edited = v.updated_at !== v.created_at;
    const row = (name, value) => value && h('div', null, h('dt', null, name), h('dd', null, value));
    return h('article', { class: 'visit' },
      h('strong', null, longDate(v.visit_date)),
      h('dl', null,
        row('ອາການສຳຄັນ / Chief Complaint', v.symptoms),
        row('ສິ່ງທີ່ກວດພົບ / Clinical Findings', f.findings),
        row('ຜັງແຂ້ວ / Dental Chart', teethText(f.teeth)),
        row('ການບົ່ງມະຕິ / Diagnosis', v.diagnosis),
        row('ແຜນການປິ່ນປົວ / Treatment Plan', v.treatment_plan),
        row('ຢາທີ່ໃຫ້', v.medications),
        row('ນັດຄັ້ງຕໍ່ໄປ', v.next_appointment && longDate(v.next_appointment))),
      h('footer', null,
        h('span', { class: 'muted small' },
          `ບັນທຶກໂດຍ ${v.created_by_name || '-'}${edited ? ` · ແກ້ໄຂຫຼ້າສຸດໂດຍ ${v.updated_by_name || '-'}` : ''}`),
        h('div', { class: 'actions' },
          h('button', { onclick: () => showRecordForm(current, v) }, 'ແກ້ໄຂ'),
          h('button', { onclick: () => showPrint(v) }, 'ເບິ່ງ / ພິມ'))));
  }

  // ---------- ตารางนัด ----------

  // รับเฉพาะจำนวนเต็ม จะมีตัวคั่นหลักพันหรือไม่ก็ได้: 250000, 250,000 หรือ 250.000
  function parseMoney(text) {
    const t = text.trim();
    return /^(\d{1,12}|\d{1,3}([., ]\d{3}){1,3})$/.test(t) ? Number(t.replace(/\D/g, '')) : null;
  }

  function appointmentSection(p) {
    let editing = null;
    const date = dateInput(today(), { required: true });
    date.id = 'a-date';
    const item = h('input', { id: 'a-item', autocomplete: 'off' });
    const amount = h('input', { id: 'a-amount', inputmode: 'numeric', autocomplete: 'off' });
    const checkAmount = () => amount.setCustomValidity(
      amount.value.trim() && parseMoney(amount.value) === null ? 'ປ້ອນເປັນຈຳນວນເຕັມ ເຊັ່ນ 250000 ຫຼື 250,000' : '');
    amount.addEventListener('input', checkAmount);
    const error = h('p', { class: 'error wide', role: 'alert' });
    const save = h('button', { class: 'primary' }, 'ເພີ່ມນັດ');
    const stop = h('button', { type: 'button', hidden: true, onclick: () => { if (canLeave()) showPatient(); } }, 'ຍົກເລີກ');
    const form = h('form', {
      class: 'appt-form',
      oninput: () => { dirty = true; },
      onsubmit: async (e) => {
        e.preventDefault();
        save.disabled = true;
        error.textContent = '';
        try {
          await rpc('save_appointment', { p_id: editing, p_patient: p.id, p_data: {
            appt_date: date.iso(), item: item.value.trim() || null, amount: parseMoney(amount.value) } });
          await afterSave(p.id, 'ບັນທຶກນັດແລ້ວ');
        } catch (err) {
          error.textContent = explain(err);
        } finally {
          save.disabled = false;
        }
      },
    },
    h('div', { class: 'field' }, h('label', { for: 'a-date' }, 'ວັນທີ'), date.box),
    h('div', { class: 'field' }, h('label', { for: 'a-item' }, 'ລາຍການ'), item),
    h('div', { class: 'field' }, h('label', { for: 'a-amount' }, 'ຈຳນວນເງິນ'), amount),
    h('div', { class: 'actions' }, save, stop), error);
    const edit = (a) => {
      if (!canLeave()) return;
      dirty = false;
      editing = a.id;
      date.set(a.appt_date);
      item.value = a.item || '';
      amount.value = money(a.amount);
      checkAmount();
      save.textContent = 'ບັນທຶກການແກ້ໄຂ';
      stop.hidden = false;
      date.focus();
    };
    return h('section', { class: 'history' },
      h('h3', null, `ຕາຕະລາງນັດຄົນໄຂ້ (${p.appointments.length})`),
      p.appointments.length > 0 && h('div', { class: 'scroll' }, h('table', { class: 'appt-list' },
        h('thead', null, h('tr', null, h('th', null, 'ວັນທີ'), h('th', null, 'ລາຍການ'), h('th', { class: 'amount' }, 'ຈຳນວນເງິນ'), h('th'))),
        h('tbody', null, p.appointments.map((a) => h('tr', null,
          h('td', { class: 'num' }, shortDate(a.appt_date)), h('td', null, a.item), h('td', { class: 'amount num' }, money(a.amount)),
          h('td', null, h('button', { onclick: () => edit(a) }, 'ແກ້ໄຂ'))))))),
      form);
  }

  // ---------- ดูและพิมพ์ ----------

  // v = ใบตรวจที่จะพิมพ์ หรือ null เมื่อพิมพ์เฉพาะตารางนัด
  function showPrint(v) {
    const p = current;
    const exam = v && window.Sheet.examPaper(cfg, p, v);
    const table = window.Sheet.appointmentPapers(cfg, p);
    const withTable = h('input', { type: 'checkbox', checked: true, onchange: () => table.forEach((x) => { x.hidden = !withTable.checked; }) });
    const note = h('p', { class: 'error', role: 'status' });
    const print = h('button', { class: 'primary', disabled: true, onclick: () => window.print() }, 'ພິມ');
    setMain('detail', h('div', { class: 'preview' },
      h('div', { class: 'toolbar' }, backButton(showPatient, true), print,
        v && h('label', { class: 'tickbox' }, withTable, 'ພິມຕາຕະລາງນັດນຳ'), note),
      h('div', { class: 'papers' }, exam, table)));
    // รอฟอนต์และรูปก่อนวัดความสูง ไม่อย่างนั้นอาจพิมพ์ได้หน้าไม่ครบ
    const loaded = Promise.all([document.fonts.ready, ...[...shell.main.querySelectorAll('img')].map((i) =>
      i.complete || new Promise((done) => { i.onload = i.onerror = done; }))]);
    Promise.race([loaded, new Promise((done) => { setTimeout(done, 5000); })]).then(() => {
      if (exam && !window.Sheet.fit(exam)) note.textContent = 'ຂໍ້ຄວາມຍາວເກີນ 1 ໜ້າ ໃບກວດຈະພິມອອກຫຼາຍກວ່າ 1 ແຜ່ນ';
      print.disabled = false;
    });
  }

  // ---------- ฟอร์มใบตรวจ เรียงตามแบบฟอร์มกระดาษ ----------

  async function afterSave(id, message) {
    dirty = false;
    const [opened] = await Promise.all([openPatient(id), search()]);
    // บันทึกแล้วแต่อ่านกลับไม่ได้: ปิดฟอร์ม เพื่อไม่ให้กดบันทึกซ้ำจนได้ข้อมูลซ้ำ
    if (!opened) showBlank();
    toast(message);
    return opened;
  }

  function field(name, label, control, { wide, hint } = {}) {
    control.id = `f-${name}`;
    control.name = name;
    return h('div', { class: `field${wide ? ' wide' : ''}` }, h('label', { for: control.id }, label), control.box || control, hint);
  }
  const line = (value, props) => h('input', { autocomplete: 'off', value: value ?? '', ...props });
  const area = (value) => h('textarea', { rows: 3, value: value || '' });

  // ช่องติ๊กแบบกระดาษ: เลือกได้ทีละข้อและกดซ้ำเพื่อเอาออกได้
  // multi = เลือกได้หลายข้อ ยกเว้น 'no' ที่ต้องอยู่ข้อเดียว
  function ticks(name, label, options, value, { multi, onset } = {}) {
    const chosen = [].concat(value || []);
    const boxes = options.map(([key, text]) => {
      const input = h('input', { type: 'checkbox', name, value: key, checked: chosen.includes(key) });
      input.addEventListener('change', () => {
        if (input.checked) {
          for (const { input: other } of boxes)
            if (other !== input && (!multi || key === 'no' || other.value === 'no')) other.checked = false;
        }
        onset?.();
      });
      return { input, node: h('label', { class: 'tickbox' }, input, text) };
    });
    return {
      node: h('div', { class: 'ticks', role: 'group', 'aria-label': label }, boxes.map((b) => b.node)),
      get: () => boxes.filter((b) => b.input.checked).map((b) => b.input.value),
      set: (key) => { for (const { input } of boxes) input.checked = input.value === key; },
    };
  }
  const NO_YES = [['no', 'ບໍ່ມີ / No'], ['yes', 'ມີ / Yes']];
  const LEVELS = [['mild', 'Mild'], ['moderate', 'Moderate'], ['severe', 'Severe']];
  const CLASSES = [['1', 'Class I'], ['2', 'Class II'], ['3', 'Class III']];

  // ติ๊กคู่กับช่องรายละเอียด: พิมพ์รายละเอียดแล้วติ๊กให้เอง และติ๊ก "ไม่มี" แล้วซ่อนรายละเอียด
  function tickText(key, label, f, { options = NO_YES, textKey = `${key}_text`, on = 'yes', off = 'no', hint = '' } = {}) {
    const text = line(f[textKey], { name: `f.${textKey}`, 'aria-label': `${label} ${hint}`, placeholder: hint });
    const sync = () => {
      const isOff = group.get().includes(off);
      text.hidden = isOff;
      text.disabled = isOff;    // ช่องที่ปิดไว้จะไม่ถูกบันทึก
    };
    const group = ticks(`f.${key}`, label, options, f[key], { onset: sync });
    text.addEventListener('input', () => { if (text.value.trim()) group.set(on); });
    sync();
    return h('div', { class: 'field' }, h('span', { class: 'label' }, label), group.node, text);
  }
  const tickField = (key, label, options, f, opts) =>
    h('div', { class: 'field' }, h('span', { class: 'label' }, label), ticks(`f.${key}`, label, options, f[key], opts).node);

  function chartEditor(teeth) {
    let selected = null;
    const box = h('div', { class: 'chart-edit' });
    const pick = (no) => { selected = selected === no ? null : no; draw(no); };
    const toggle = (m) => {
      const now = teeth[selected] || [];
      const next = now.includes(m) ? now.filter((x) => x !== m) : [...now, m];
      if (next.length) teeth[selected] = next; else delete teeth[selected];
      dirty = true;
      draw(null, m);
    };
    function draw(focusTooth, focusMark) {
      const scroll = [...box.querySelectorAll('.scroll')].map((x) => x.scrollLeft);
      const { chart, markIcon, markName, isShape, MARKS, MARK_ORDER } = window.Sheet;
      const panel = selected
        ? h('div', { class: 'picker' }, h('strong', null, `ແຂ້ວ ${selected}`),
          MARK_ORDER.map((m) => h('button', { type: 'button', 'data-mark': m, 'aria-pressed': String((teeth[selected] || []).includes(m)), onclick: () => toggle(m) },
            isShape(m) ? [markIcon(m), MARKS[m]] : markName(m))))
        : h('p', { class: 'picker muted' }, 'ກົດທີ່ແຂ້ວ ແລ້ວເລືອກສັນຍາລັກ (ເລືອກໄດ້ຫຼາຍອັນ)');
      const primary = selected > 50;
      box.replaceChildren(
        h('h4', null, 'ແຂ້ວແທ້ / Permanent Dentition'),
        h('div', { class: 'scroll' }, chart('permanent', teeth, { onPick: pick, selected })),
        ...(primary ? [] : [panel]),
        h('h4', null, 'ແຂ້ວນ້ຳນົມ / Primary Dentition'),
        h('div', { class: 'scroll' }, chart('primary', teeth, { onPick: pick, selected })),
        ...(primary ? [panel] : []));
      box.querySelectorAll('.scroll').forEach((x, i) => { x.scrollLeft = scroll[i] || 0; });
      if (focusTooth) box.querySelector(`[data-no="${focusTooth}"]`)?.focus({ preventScroll: true });
      if (focusMark) box.querySelector(`[data-mark="${focusMark}"]`)?.focus({ preventScroll: true });
    }
    draw();
    return box;
  }

  // ใบใหม่ของคนไข้เดิม: ดึงประวัติและผังฟันจากใบล่าสุดมาให้ตรวจทาน ไม่ดึงเรื่องตั้งครรภ์เพราะเปลี่ยนตามเวลา
  function carryOver(p) {
    const from = p.visits.find((v) => Object.keys(v.form || {}).length)?.form;
    if (!from) {
      return {
        ...(p.allergies && { allergy: 'yes', allergy_text: p.allergies }),
        ...(p.conditions && { condition: 'yes', condition_text: p.conditions }),
      };
    }
    const keys = ['condition', 'condition_text', 'allergy', 'allergy_text', 'regular_med', 'regular_med_text',
      'communicable', 'communicable_text', 'history_other', 'teeth', 'chart_other'];
    const f = Object.fromEntries(keys.filter((k) => from[k]).map((k) => [k, from[k]]));
    const allergy = allergyOf(p);
    if (!f.allergy && allergy) Object.assign(f, { allergy: 'yes', allergy_text: allergy });
    return f;
  }

  // p = คนไข้เดิมหรือ null, v = ใบตรวจที่แก้ไขหรือ null เมื่อเป็นใบใหม่
  function showRecordForm(p, v) {
    openRun++;
    const f = v ? v.form || {} : p ? carryOver(p) : {};
    const teeth = structuredClone(f.teeth || {});

    const date = dateInput(v?.visit_date || today(), { required: true });
    const next = dateInput(v?.next_appointment, {
      check: (iso) => (date.iso() && iso < date.iso() ? 'ວັນນັດຕ້ອງບໍ່ກ່ອນວັນທີກວດ' : '') });
    date.addEventListener('input', next.validate);

    // กรอกวันเกิดแล้วคิดอายุให้ ถ้าไม่รู้วันเกิดก็กรอกอายุเอง
    const birthHint = h('span', { class: 'muted small' });
    const birth = line(shortDate(p?.birth_date), { placeholder: 'ວວ/ດດ/ປປປປ' });
    const knownAge = p && !p.birth_date ? ageAt(p, today()) : null;
    const years = line(knownAge, { type: 'number', min: 0, max: 130, inputmode: 'numeric' });
    const checkBirth = () => {
      const iso = parseBirth(birth.value);
      birth.setCustomValidity(birth.value.trim() && !iso ? 'ປ້ອນວັນເກີດເປັນ ວັນ/ເດືອນ/ປີ ເຊັ່ນ 15/03/1990' : '');
      birthHint.textContent = iso ? longDate(iso) : 'ບໍ່ຮູ້ວັນເກີດ ໃຫ້ປ້ອນອາຍຸແທນ';
      if (iso) years.value = ageAt({ birth_date: iso }, today());
      else if (years.readOnly) years.value = '';
      years.readOnly = Boolean(iso);
    };
    birth.addEventListener('input', checkBirth);
    checkBirth();

    const section = (title, cls, ...kids) => h('section', { class: 'sec' }, h('h3', null, title), h('div', { class: cls }, kids));
    const side = (key, label) => field(`f.${key}`, label, line(f[key]));
    const error = h('p', { class: 'error', role: 'alert' });
    const save = h('button', { class: 'primary', value: 'save' }, 'ບັນທຶກ');
    const saveAndPrint = h('button', { value: 'print' }, 'ບັນທຶກ ແລະ ພິມ');

    async function submit(printAfter) {
      const data = { p: {}, v: {}, f: {} };
      const fd = new FormData(form);
      for (const name of new Set(fd.keys())) {
        const [scope, key] = name.split('.');
        const values = fd.getAll(name).map((x) => x.trim()).filter(Boolean);
        if (scope !== 'f') data[scope][key] = values[0] ?? null;
        else if (values.length) data.f[key] = key === 'crossbite' ? values : values[0];
      }
      if (Object.keys(teeth).length) data.f.teeth = teeth;
      data.v.visit_date = date.iso();
      data.v.next_appointment = next.iso();
      const patient = data.p;
      patient.birth_date = patient.birth_date && parseBirth(patient.birth_date);
      const typed = patient.age_years === null ? null : Number(patient.age_years);
      const kept = p && typed !== null && typed === knownAge;
      patient.age_years = patient.birth_date ? null : kept ? p.age_years : typed;
      patient.age_on = patient.age_years === null ? null : kept ? p.age_on : today();
      if (p?.sex === 'other' && !patient.sex) patient.sex = 'other';
      if (!p) {
        const same = (await rpc('search_patients', { p_text: patient.full_name, p_birth: null }))
          .find((x) => x.full_name.toLowerCase() === patient.full_name.toLowerCase());
        if (same && !confirm(`ມີຄົນເຈັບຊື່ ${same.full_name} (${same.code}) ຢູ່ແລ້ວ ຕ້ອງການເພີ່ມເປັນຄົນໃໝ່ບໍ່?`)) return;
      }
      const saved = await rpc('save_record', { p_patient: p?.id ?? null, p_visit: v?.id ?? null,
        p_data: { patient, visit: { ...data.v, form: data.f } } });
      const opened = await afterSave(saved.patient, 'ບັນທຶກແລ້ວ');
      const visit = current?.id === saved.patient && current.visits.find((x) => x.id === saved.visit);
      if (printAfter && opened && visit) showPrint(visit);
    }

    const form = h('form', {
      class: 'record',
      oninput: () => { dirty = true; },
      // กัน Enter ในช่องบรรทัดเดียวบันทึกฟอร์มที่ยังกรอกไม่ครบ
      onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); },
      onsubmit: async (e) => {
        e.preventDefault();
        const printAfter = e.submitter?.value === 'print';
        save.disabled = saveAndPrint.disabled = true;
        error.textContent = '';
        try {
          await submit(printAfter);
        } catch (err) {
          error.textContent = explain(err);
        } finally {
          save.disabled = saveAndPrint.disabled = false;
        }
      },
    },
    section('1. ຂໍ້ມູນຄົນເຈັບ / Patient Information', 'grid3',
      field('v.visit_date', 'ວັນທີກວດ / Examination date', date),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'ເລກທີຄົນເຈັບ / Patient No. (HN)'), h('span', { class: 'fixed num' }, p?.code || 'ລະບົບຈະອອກໃຫ້ຫຼັງບັນທຶກ')),
      h('div', { class: 'gap' }),
      field('p.full_name', 'ຊື່-ນາມສະກຸນ / Name', line(p?.full_name, { required: true, pattern: '.*\\S.*' })),
      h('div', { class: 'pair birth' }, field('p.birth_date', 'ວັນເກີດ / Birth date', birth, { hint: birthHint }), field('p.age_years', 'ອາຍຸ / Age', years)),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'ເພດ / Sex'),
        ticks('p.sex', 'ເພດ / Sex', [['male', 'ຊາຍ / Male'], ['female', 'ຍິງ / Female']], p?.sex).node),
      field('p.address', 'ບ້ານ/ທີ່ຢູ່ / Address', line(p?.address)),
      field('p.district', 'ເມືອງ / District', line(p?.district)),
      field('p.province', 'ແຂວງ / Province', line(p?.province)),
      field('p.phone', 'ໂທລະສັບ / Phone', line(p?.phone, { type: 'tel' })),
      field('p.occupation', 'ອາຊີບ / Occupation', line(p?.occupation)),
      field('p.emergency_name', 'ຜູ້ຕິດຕໍ່ສຸກເສີນ / Emergency contact', line(p?.emergency_name)),
      field('p.emergency_phone', 'ເບີໂທຜູ້ຕິດຕໍ່ສຸກເສິນ / Emergency Tel', line(p?.emergency_phone, { type: 'tel' }))),

    section('ປະຫວັດ / Medical History', 'grid3',
      tickText('condition', 'ພະຍາດປະຈຳຕົວ / Medical condition', f),
      tickText('allergy', 'ປະຫວັດແພ້ / Allergy history', f),
      tickText('regular_med', 'ຢາທີ່ໃຊ້ປະຈຳ / Regular medication', f),
      tickText('communicable', 'ພະຍາດຕິດຕໍ່ / Communicable disease', f),
      tickText('pregnant', 'ການຖືພາ / Pregnancy', f, { options: [['no', 'ບໍ່ / No'], ['yes', 'ແມ່ນ / Yes']], textKey: 'pregnant_weeks', hint: 'ອາທິດ / weeks' }),
      side('history_other', 'ອື່ນໆ / Other')),

    section('2. ຜັງແຂ້ວ / Dental Chart', 'grid2',
      h('div', { class: 'wide' }, chartEditor(teeth)),
      side('chart_other', '○ Other'),
      field('f.chart_notes', 'ໝາຍເຫດ / Notes', area(f.chart_notes))),

    section('3. ການບົ່ງມະຕິ / Diagnosis', 'grid2',
      field('v.symptoms', 'ອາການສຳຄັນ / Chief Complaint (CC)', area(v?.symptoms)),
      field('f.hpi', 'ອາການປະຈຸບັນ / History of Present Illness', area(f.hpi)),
      field('f.findings', 'ສິ່ງທີ່ກວດພົບ / Clinical Findings', area(f.findings)),
      field('v.diagnosis', 'ການບົ່ງມະຕິ / Diagnosis', area(v?.diagnosis)),
      field('v.treatment_plan', 'ແຜນການປິ່ນປົວ / Treatment Plan', area(v?.treatment_plan)),
      field('v.medications', 'ຢາທີ່ໃຫ້ (ບໍ່ພິມໃນໃບກວດ)', area(v?.medications)),
      field('v.next_appointment', 'ນັດຄັ້ງຕໍ່ໄປ (ບໍ່ພິມໃນໃບກວດ)', next)),

    section('4. ການກວດເພື່ອການຈັດແຂ້ວ / Orthodontic Examination', 'grid2',
      tickField('skeletal', 'Skeletal', CLASSES, f),
      tickField('dental', 'Dental', CLASSES, f),
      h('div', { class: 'pair' }, side('overjet', 'Overjet (mm)'), side('overbite', 'Overbite (%)')),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Midline'),
        ticks('f.midline', 'Midline', [['normal', 'ກົງ / Normal'], ['left', 'ບ່ຽງຊ້າຍ / Left'], ['right', 'ບ່ຽງຂວາ / Right']], f.midline).node,
        h('div', { class: 'pair' }, side('midline_left', 'Left (mm)'), side('midline_right', 'Right (mm)'))),
      tickField('crossbite', 'Crossbite', [['no', 'ບໍ່ມີ / No'], ['anterior', 'Anterior'], ['posterior', 'Posterior']], f, { multi: true }),
      tickField('openbite', 'Open Bite', NO_YES, f),
      tickField('crowding', 'Crowding', LEVELS, f),
      tickField('spacing', 'Spacing', LEVELS, f),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Canine Relationship'),
        h('div', { class: 'pair' }, side('canine_right', 'Right'), side('canine_left', 'Left'))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Molar Relationship'),
        h('div', { class: 'pair' }, side('molar_right', 'Right'), side('molar_left', 'Left'))),
      tickField('profile', 'Facial Profile', [['straight', 'Straight'], ['convex', 'Convex'], ['concave', 'Concave']], f),
      tickText('tmj', 'TMJ', f, { options: [['normal', 'ປົກກະຕິ / Normal'], ['symptoms', 'ມີອາການ / Symptoms']], on: 'symptoms', off: 'normal' }),
      field('f.ortho_diagnosis', 'ການບົ່ງມະຕິຈັດແຂ້ວ / Orthodontic Diagnosis', area(f.ortho_diagnosis)),
      field('f.ortho_plan', 'ແຜນການປິ່ນປົວຈັດແຂ້ວ / Orthodontic Treatment Plan', area(f.ortho_plan))),

    section('ທັນຕະແພດ / Dentist', 'grid3',
      field('f.dentist', 'ທັນຕະແພດຜູ້ກວດ / Dentist', line(v ? f.dentist : doctorName)),
      field('f.assistant', 'ຜູ້ຊ່ວຍທັນຕະແພດ / Dental Assistant', line(f.assistant)),
      field('f.notes', 'ໝາຍເຫດເພີ່ມເຕີມ / Additional Notes', line(f.notes))),

    h('div', { class: 'savebar' }, error,
      h('div', { class: 'actions' }, save, saveAndPrint,
        h('button', { type: 'button', onclick: () => { if (canLeave()) (p ? showPatient : showBlank)(); } }, 'ຍົກເລີກ'))));

    setMain('detail', h('div', { class: 'page wide-page' },
      h('h2', null, v ? 'ແກ້ໄຂໃບກວດ' : 'ໃບກວດຄົນເຈັບທັນຕະກຳ'),
      h('p', { class: 'muted' }, p ? `${p.full_name} · HN ${p.code}` : 'DENTAL PATIENT RECORD'),
      !v && Object.keys(f).length > 0 && h('p', { class: 'carry' }, 'ດຶງປະຫວັດ ແລະ ຜັງແຂ້ວຈາກໃບກ່ອນມາໃຫ້ແລ້ວ ກະລຸນາກວດຄືນກັບຄົນເຈັບ'),
      form));
    if (!p) { current = null; markSelected(); }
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
    // อ่าน visits และ appointments ก่อน patients เพื่อให้คนไข้ของทุกรายการอยู่ในไฟล์เสมอ แม้มีหมอบันทึกอยู่ระหว่างนั้น
    const visits = await readAll('visits', 'id');
    const appointments = await readAll('appointments', 'id');
    const patients = await readAll('patients', 'id');
    const doctors = await readAll('doctors', 'user_id');
    if (!doctors.length) throw new Error('permission denied');
    return { format: 'clinic-backup', version: 2, created_at: new Date().toISOString(), doctors, patients, visits, appointments };
  }

  // ไฟล์สำรองเก็บคนไข้ที่ลบแล้วไว้ด้วย ส่วน Excel และจำนวนที่แสดงนับเฉพาะคนที่ยังอยู่
  function withoutDeleted(b) {
    const patients = b.patients.filter((p) => !p.deleted_at);
    const ids = new Set(patients.map((p) => p.id));
    const own = (x) => ids.has(x.patient_id);
    return { ...b, patients, visits: b.visits.filter(own), appointments: b.appointments.filter(own) };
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
    const rows = [['HN', 'ຊື່-ນາມສະກຸນ', 'ວັນເກີດ', 'ອາຍຸ', 'ເພດ', 'ໂທລະສັບ', 'ອາຊີບ', 'ທີ່ຢູ່', 'ເມືອງ', 'ແຂວງ',
      'ຜູ້ຕິດຕໍ່ສຸກເສີນ', 'ເບີໂທຜູ້ຕິດຕໍ່ສຸກເສິນ', 'ວັນທີກວດ', 'ພະຍາດປະຈຳຕົວ', 'ປະຫວັດແພ້', 'ຢາທີ່ໃຊ້ປະຈຳ', 'ພະຍາດຕິດຕໍ່', 'ຜັງແຂ້ວ',
      'Chief Complaint', 'History of Present Illness', 'Clinical Findings', 'Diagnosis', 'Treatment Plan',
      'Orthodontic Diagnosis', 'Orthodontic Treatment Plan', 'ຢາທີ່ໃຫ້', 'ນັດຄັ້ງຕໍ່ໄປ', 'ທັນຕະແພດ', 'ບັນທຶກໂດຍ']];
    const answer = (f, key) => (f[key] === 'no' ? 'ບໍ່ມີ' : f[key] === 'yes' ? f[`${key}_text`] || 'ມີ' : '');
    for (const p of [...b.patients].sort((x, y) => x.no - y.no)) {
      const own = (visits.get(p.id) || [{}]).sort((x, y) => (x.visit_date < y.visit_date ? -1 : 1));
      for (const v of own) {
        const f = v.form || {};
        rows.push([p.code, p.full_name, p.birth_date, ageAt(p, v.visit_date || today()), SEX[p.sex], p.phone, p.occupation,
          p.address, p.district, p.province, p.emergency_name, p.emergency_phone, v.visit_date,
          answer(f, 'condition') || p.conditions, answer(f, 'allergy') || p.allergies, answer(f, 'regular_med'), answer(f, 'communicable'),
          teethText(f.teeth), v.symptoms, f.hpi, f.findings, v.diagnosis, v.treatment_plan, f.ortho_diagnosis, f.ortho_plan,
          v.medications, v.next_appointment, f.dentist, doctor.get(v.created_by)]);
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
      last.textContent = day ? `ດາວໂຫຼດໄຟລ໌ສຳຮອງຈາກເຄື່ອງນີ້ຫຼ້າສຸດ: ${longDate(day)}` : 'ຍັງບໍ່ເຄີຍດາວໂຫຼດໄຟລ໌ສຳຮອງຈາກເຄື່ອງນີ້';
    };
    const buttons = [];
    const run = async (kind) => {
      buttons.forEach((b) => { b.disabled = true; });
      status.className = '';
      status.textContent = 'ກຳລັງກຽມໄຟລ໌...';
      try {
        const all = await readBackup();
        const b = withoutDeleted(all);
        if (kind === 'json') {
          download(`clinic-backup-${today()}.json`, 'application/json', JSON.stringify(all));
          localStorage.setItem('clinic-last-backup', today());
          showLast();
        } else {
          download(`clinic-excel-${today()}.csv`, 'text/csv;charset=utf-8', toCsv(b));
        }
        status.textContent = `ສ້າງໄຟລ໌ແລ້ວ: ຄົນເຈັບ ${b.patients.length} ຄົນ, ໃບກວດ ${b.visits.length} ໃບ, ນັດ ${b.appointments.length} ລາຍການ ກະລຸນາກວດວ່າໄຟລ໌ຢູ່ໃນເຄື່ອງ`;
      } catch (err) {
        status.className = 'error';
        status.textContent = explain(err);
      } finally {
        buttons.forEach((b) => { b.disabled = false; });
      }
    };
    buttons.push(
      h('button', { class: 'primary', onclick: () => run('json') }, 'ດາວໂຫຼດໄຟລ໌ສຳຮອງ'),
      h('button', { onclick: () => run('csv') }, 'ດາວໂຫຼດສຳລັບ Excel'));
    showLast();
    setMain('detail', h('div', { class: 'page backup' },
      backButton(),
      h('h2', null, 'ສຳຮອງຂໍ້ມູນ'),
      h('p', null, 'ໄຟລ໌ສຳຮອງ (.json) ໃຊ້ກູ້ຂໍ້ມູນກັບເຂົ້າລະບົບ ສ່ວນໄຟລ໌ Excel (.csv) ໃຊ້ເປີດອ່ານເທົ່ານັ້ນ ແລະ ບໍ່ມີຕາຕະລາງນັດ'),
      h('p', { class: 'allergy' }, 'ທັງສອງໄຟລ໌ມີຂໍ້ມູນຄົນເຈັບທຸກຄົນ ແລະ ບໍ່ໄດ້ລັອກລະຫັດ ໃຫ້ເກັບໄວ້ບ່ອນປອດໄພ ແລະ ຢ່າສົ່ງຜ່ານແຊັດ'),
      h('div', { class: 'actions' }, buttons),
      status, last));
    markSelected();
  }

  // ---------- เริ่มทำงาน ----------

  async function start() {
    document.title = `${cfg.clinicName} | ລະບົບຂໍ້ມູນຄົນເຈັບ`;
    if (!cfg.supabaseUrl || !cfg.supabaseKey) {
      app.replaceChildren(h('main', { class: 'login' },
        h('h1', null, 'ຍັງບໍ່ໄດ້ເຊື່ອມຕໍ່ຖານຂໍ້ມູນ'),
        h('p', null, 'ກະລຸນາໃສ່ supabaseUrl ແລະ supabaseKey ໃນໄຟລ໌ config.js')));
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
