import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDb, as, DOCTOR, OUTSIDER } from './db.js';

let db;
const doc = (sql, params) => as(db, 'authenticated', DOCTOR, sql, params);
const out = (sql, params) => as(db, 'authenticated', OUTSIDER, sql, params);
const anon = (sql, params) => as(db, 'anon', null, sql, params);
const savePatient = async (id, data) =>
  (await doc('select public.save_patient($1, $2) as id', [id, data]))[0].id;
const search = async (text, birth = null) =>
  (await doc('select * from public.search_patients($1, $2)', [text, birth])).map((r) => r.full_name);

let somchai;
before(async () => {
  db = await createDb();
  somchai = await savePatient(null, {
    full_name: 'สมชาย ใจดี', birth_date: '1990-03-15', sex: 'male', phone: '081-234-5678',
  });
  await savePatient(null, { full_name: 'Mali 100% Test', birth_date: '1985-07-01', phone: '020 5555 1234' });
});

test('ค้นหาได้จากชื่อ วันเกิด เบอร์โทร และรหัส', async () => {
  assert.deepEqual(await search('สมชาย'), ['สมชาย ใจดี']);
  assert.deepEqual(await search('mali'), ['Mali 100% Test']);
  assert.deepEqual(await search('', '1990-03-15'), ['สมชาย ใจดี']);
  assert.deepEqual(await search('0812345678'), ['สมชาย ใจดี']);
  assert.deepEqual(await search('5555-1234'), ['Mali 100% Test']);
  assert.deepEqual(await search('cl-00001'), ['สมชาย ใจดี']);
  assert.deepEqual(await search('%'), ['Mali 100% Test']);
  assert.deepEqual(await search('ไม่มีคนนี้'), []);
  assert.equal((await search('')).length, 2);
});

test('แก้ข้อมูลคนไข้ได้ โดยรหัสไม่เปลี่ยน', async () => {
  await savePatient(somchai, { full_name: 'สมชาย ใจดีมาก', phone: '0899999999', code: 'HACK' });
  const [{ p }] = await doc('select public.get_patient($1) as p', [somchai]);
  assert.equal(p.full_name, 'สมชาย ใจดีมาก');
  assert.equal(p.code, 'CL-00001');
  assert.equal(p.updated_by_name, 'ชื่อหมอ');
});

test('เพิ่มและแก้การรักษา เรียงครั้งล่าสุดก่อน', async () => {
  const save = async (id, data) =>
    (await doc('select public.save_visit($1, $2, $3) as id', [id, somchai, data]))[0].id;
  const first = await save(null, { visit_date: '2026-01-05', symptoms: 'ไข้' });
  await save(null, { visit_date: '2026-02-05', symptoms: 'ไอ' });
  await save(first, { visit_date: '2026-01-05', symptoms: 'ไข้สูง', next_appointment: '2026-01-12' });
  const [{ p }] = await doc('select public.get_patient($1) as p', [somchai]);
  assert.deepEqual(p.visits.map((v) => v.symptoms), ['ไอ', 'ไข้สูง']);
  assert.equal(p.visits[1].next_appointment, '2026-01-12');
});

test('ปฏิเสธข้อมูลที่ไม่ถูกต้อง', async () => {
  await assert.rejects(savePatient(null, { full_name: '   ' }));
  await assert.rejects(savePatient(null, { full_name: 'x', birth_date: '2999-01-01' }));
  await assert.rejects(savePatient('33333333-3333-4333-8333-333333333333', { full_name: 'x' }));
  await assert.rejects(doc('select public.save_visit(null, $1, $2)', [
    somchai, { visit_date: '2026-02-05', symptoms: 'x', next_appointment: '2026-02-01' }]));
});

test('บันทึกคนไข้กับใบตรวจพร้อมกัน และเก็บช่องตามแบบฟอร์มครบ', async () => {
  const patient = { full_name: 'ນາງ ທົດສອບ', age_years: 30, age_on: '2026-12-31', district: 'ໄຊເສດຖາ', province: 'ນະຄອນຫຼວງວຽງຈັນ',
    line_id: 'line1', occupation: 'ຄູ', emergency_name: 'ນາງ ຂ', emergency_phone: '020 1' };
  const form = { allergy: 'yes', allergy_text: 'Penicillin', teeth: { 16: ['D', 'CR'] } };
  const [{ r }] = await doc('select public.save_record(null, null, $1) as r', [{ patient, visit: { visit_date: '2026-12-31', form } }]);
  const [{ p }] = await doc('select public.get_patient($1) as p', [r.patient]);
  for (const [k, v] of Object.entries(patient)) assert.equal(p[k], v, k);
  assert.deepEqual(p.visits[0].form, form);
  assert.equal(p.visits[0].id, r.visit);

  await doc('select public.save_record($1, $2, $3)', [r.patient, r.visit, { patient: { full_name: 'ນາງ ໃໝ່' }, visit: { visit_date: '2026-12-31' } }]);
  const [{ p: q }] = await doc('select public.get_patient($1) as p', [r.patient]);
  assert.equal(q.full_name, 'ນາງ ໃໝ່');
  assert.equal(q.visits.length, 1);
});

test('ถ้าใบตรวจผิด ต้องไม่มีคนไข้ค้างอยู่', async () => {
  const count = async () => (await doc('select count(*)::int as n from public.patients'))[0].n;
  const before = await count();
  await assert.rejects(doc('select public.save_record(null, null, $1)', [{ patient: { full_name: 'ค้าง' }, visit: {} }]));
  await assert.rejects(doc('select public.save_record(null, null, $1)', [{ patient: { full_name: 'ค้าง' }, visit: { visit_date: '2026-12-31', form: [] } }]));
  assert.equal(await count(), before);
  // ห้ามแก้ใบตรวจของคนอื่นผ่านคนไข้คนละคน
  const [{ id }] = await doc('select id from public.visits where patient_id = $1 limit 1', [somchai]);
  await assert.rejects(doc('select public.save_record(null, $1, $2)', [id, { patient: { full_name: 'ค้าง' }, visit: { visit_date: '2026-12-31' } }]));
  assert.equal(await count(), before);
});

test('ตารางนัด: เพิ่ม แก้ และเรียงตามวันที่', async () => {
  const save = async (id, data) => (await doc('select public.save_appointment($1, $2, $3) as id', [id, somchai, data]))[0].id;
  const later = await save(null, { appt_date: '2027-02-01', item: 'ອຸດແຂ້ວ', amount: 250000 });
  await save(null, { appt_date: '2027-01-01', item: 'ຂູດຫີນປູນ', amount: 150000 });
  await save(later, { appt_date: '2027-02-02', item: 'ອຸດແຂ້ວ', amount: 300000 });
  const [{ p }] = await doc('select public.get_patient($1) as p', [somchai]);
  assert.deepEqual(p.appointments.map((a) => [a.appt_date, a.amount]), [['2027-01-01', 150000], ['2027-02-02', 300000]]);
  await assert.rejects(save(null, { appt_date: '2027-01-01', amount: -1 }));
  await assert.rejects(save(null, { item: 'x' }));
});

test('คนที่ไม่ได้ล็อกอินเข้าถึงอะไรไม่ได้', async () => {
  for (const t of ['patients', 'visits', 'appointments', 'doctors'])
    await assert.rejects(anon(`select * from public.${t}`), /permission denied/);
  await assert.rejects(anon(`select * from public.search_patients('')`), /permission denied/);
  for (const fn of ['save_record', 'save_appointment'])
    await assert.rejects(anon(`select public.${fn}(null, null, '{}')`), /permission denied/);
  await assert.rejects(anon('select public.get_patient($1)', [somchai]), /permission denied/);
});

test('บัญชีที่ล็อกอินได้แต่ไม่ใช่หมอ เข้าถึงข้อมูลไม่ได้', async () => {
  assert.deepEqual(await out(`select * from public.search_patients('')`), []);
  assert.deepEqual(await out('select * from public.patients'), []);
  assert.deepEqual(await out('select * from public.visits'), []);
  assert.deepEqual(await out('select * from public.appointments'), []);
  await assert.rejects(out('select public.save_record(null, null, $1)', [{ patient: { full_name: 'x' }, visit: { visit_date: '2026-12-31' } }]), /row-level security/);
  await assert.rejects(out('select public.save_appointment(null, $1, $2)', [somchai, { appt_date: '2026-12-31' }]), /row-level security/);
  assert.equal((await out('select public.get_patient($1) as p', [somchai]))[0].p, null);
  await assert.rejects(out('select public.save_patient(null, $1)', [{ full_name: 'x' }]), /row-level security/);
  await assert.rejects(out('insert into public.doctors values ($1, $2)', [OUTSIDER, 'x']), /permission denied/);
});

test('ลบคนไข้: หายจากหน้าเว็บ แก้ต่อไม่ได้ แต่ข้อมูลยังอยู่และกู้คืนได้', async () => {
  const [{ r }] = await doc('select public.save_record(null, null, $1) as r', [{ patient: { full_name: 'คนที่จะลบ' }, visit: { visit_date: '2026-12-31' } }]);
  const get = async () => (await doc('select public.get_patient($1) as p', [r.patient]))[0].p;
  const del = (who) => who('select public.delete_patient($1)', [r.patient]);
  await assert.rejects(del(anon), /permission denied/);
  await assert.rejects(del(out), /not found/);
  assert.ok(await get());

  await del(doc);
  assert.deepEqual(await search('คนที่จะลบ'), []);
  assert.equal(await get(), null);
  await assert.rejects(del(doc), /not found/);
  await assert.rejects(savePatient(r.patient, { full_name: 'แก้' }), /not found/);
  assert.equal((await search('mali')).length, 1);
  const [row] = (await db.query('select full_name, deleted_by from public.patients where id = $1', [r.patient])).rows;
  assert.deepEqual(row, { full_name: 'คนที่จะลบ', deleted_by: DOCTOR });

  await db.query('update public.patients set deleted_at = null, deleted_by = null where id = $1', [r.patient]);
  assert.equal((await get()).visits.length, 1);
  await del(doc); // เหลือคนที่ลบแล้วไว้ให้การทดสอบสำรองข้อมูลด้านล่าง
});

test('ไม่มีใครลบประวัติถาวรผ่านเว็บได้', async () => {
  await assert.rejects(doc('delete from public.visits'), /permission denied/);
  await assert.rejects(doc('delete from public.appointments'), /permission denied/);
  await assert.rejects(doc('delete from public.patients'), /permission denied/);
});

test('กู้คืนจากไฟล์สำรองได้ครบ และรหัสคนถัดไปไม่ซ้ำ', async () => {
  const dump = async (d) => Object.fromEntries(await Promise.all(['patients', 'visits', 'appointments'].map(async (t) =>
    [t, (await as(d, 'authenticated', DOCTOR, `select to_jsonb(t) as r from public.${t} t order by id`)).map((x) => x.r)])));
  const original = await dump(db);
  assert.ok(original.patients.some((p) => p.deleted_at) && original.patients.length >= 2 && original.visits.length >= 2 && original.appointments.length >= 2);
  const sql = (await readFile(new URL('../supabase/restore.sql', import.meta.url), 'utf8'))
    .replace('$backup$PASTE_BACKUP_HERE$backup$', () => `$backup$${JSON.stringify(original)}$backup$`);
  const fresh = await createDb();
  await fresh.exec(sql);
  await fresh.exec(sql); // รันซ้ำต้องไม่เกิดข้อมูลซ้ำ
  assert.deepEqual(await dump(fresh), original);
  await as(fresh, 'authenticated', DOCTOR, 'select public.save_patient(null, $1)', [{ full_name: 'คนใหม่' }]);
  // ไฟล์สำรองรุ่นเก่าไม่มีตารางนัดและช่องฟอร์มใหม่
  const old = { patients: original.patients, visits: original.visits.map(({ form, ...v }) => v) };
  const fromOld = await createDb();
  await fromOld.exec(sql.replace(JSON.stringify(original), () => JSON.stringify(old)));
  assert.equal((await dump(fromOld)).visits.length, original.visits.length);
  const { rows } = await fresh.query('select max(no)::int as n from public.patients');
  assert.equal(rows[0].n, Math.max(...original.patients.map((x) => x.no)) + 1);
});
