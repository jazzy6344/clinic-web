// ทดลองใช้เว็บในเครื่องด้วยข้อมูลสมมุติ: npm run demo
// เลียนแบบ API ของ Supabase เท่าที่หน้าเว็บใช้ โดยรัน SQL ตัวจริง ข้อมูลหายเมื่อปิดโปรแกรม
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createDb, as, DOCTOR, OUTSIDER } from './db.js';

const PORT = Number(process.env.PORT) || 4173;
const ORIGIN = `http://localhost:${PORT}`;
const USERS = { 'doctor@example.com': DOCTOR, 'outsider@example.com': OUTSIDER };
const PASSWORD = 'demo1234';
const RPC = {
  my_doctor_name: [],
  search_patients: ['p_text', 'p_birth'],
  get_patient: ['p_id'],
  save_patient: ['p_id', 'p_data'],
  save_record: ['p_patient', 'p_visit', 'p_data'],
  save_appointment: ['p_id', 'p_patient', 'p_data'],
  delete_patient: ['p_id'],
};
const TABLES = { patients: 'id', visits: 'id', appointments: 'id', doctors: 'user_id' };
const PAGE = 2; // จำกัดแถวต่อครั้งให้น้อย เพื่อพิสูจน์ว่าการสำรองอ่านครบทุกหน้า
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg' };

const db = await createDb();
const seed = (sql, params) => as(db, 'authenticated', DOCTOR, sql, params);
const [{ r: first }] = await seed('select public.save_record(null, null, $1) as r', [{
  patient: { full_name: 'ທ້າວ ສົມໄຊ ຕົວຢ່າງ (ສົມມຸດ)', birth_date: '1990-03-15', sex: 'male', phone: '020 5555 0001', address: 'ບ້ານຕົວຢ່າງ',
    district: 'ໄຊເສດຖາ', province: 'ນະຄອນຫຼວງວຽງຈັນ', line_id: 'somxay.demo', occupation: 'ພະນັກງານ', emergency_name: 'ນາງ ຄຳ', emergency_phone: '020 5555 0002' },
  visit: { visit_date: '2026-12-10', symptoms: 'ເຈັບແຂ້ວເບື້ອງຂວາລຸ່ມ 3 ມື້', diagnosis: 'Caries 46', treatment_plan: 'ອຸດແຂ້ວ 46, ຂູດຫີນປູນ', medications: 'Paracetamol 500 mg', next_appointment: '2026-12-17',
    form: { condition: 'no', allergy: 'yes', allergy_text: 'Penicillin', regular_med: 'no', communicable: 'no', pregnant: 'no',
      teeth: { 46: ['D'], 16: ['F'], 11: ['CR', 'R'], 28: ['M'], 36: ['IMP'], 31: ['calculus'], 41: ['calculus'], 24: ['gingivitis'], 25: ['periodontitis'], 34: ['other'], 44: ['0'], 55: ['D'], 74: ['M'] },
      chart_other: 'ແຂ້ວບິ່ນ', chart_notes: 'ນັດ X-ray', hpi: 'ເຈັບເວລາດື່ມນ້ຳເຢັນ', findings: 'ຮູແມງແຂ້ວ 46 ດ້ານບົດຄ້ຽວ',
      skeletal: '1', dental: '2', overjet: '3', overbite: '30', midline: 'left', midline_left: '1.5', crossbite: ['anterior', 'posterior'], openbite: 'no', crowding: 'mild', spacing: 'mild',
      canine_right: 'Class I', canine_left: 'Class II', molar_right: 'Class I', molar_left: 'Class I', profile: 'convex', tmj: 'symptoms', tmj_text: 'Clicking',
      ortho_diagnosis: 'Class II div 1', ortho_plan: 'Fixed appliance', dentist: 'ທ່ານໝໍ ຕົວຢ່າງ', assistant: 'ນາງ ຜູ້ຊ່ວຍ', notes: 'ນັດຄືນ 1 ອາທິດ' } },
}]);
for (const [appt_date, item, amount] of [['2026-12-10', 'ກວດ ແລະ X-ray', 100000], ['2026-12-17', 'ອຸດແຂ້ວ 46', 250000], ['2027-01-10', 'ຂູດຫີນປູນ', 150000]])
  await seed('select public.save_appointment(null, $1, $2)', [first.patient, { appt_date, item, amount }]);
await seed('select public.save_patient(null, $1)', [{ full_name: 'ນາງ ມະລິ ທົດສອບ (ສົມມຸດ)', birth_date: '1985-07-01', sex: 'female', phone: '020 5555 1234' }]);

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN);
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};

  if (url.pathname === '/auth/v1/token') {
    const uid = USERS[body.email];
    if (!uid || body.password !== PASSWORD) return send(res, 400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    const exp = Math.floor(Date.now() / 1000) + 36000;
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, exp, role: 'authenticated' })}.demo`;
    return send(res, 200, { access_token: token, token_type: 'bearer', expires_in: 36000, expires_at: exp, refresh_token: 'demo', user: { id: uid, email: body.email } });
  }
  if (url.pathname === '/auth/v1/logout') return send(res, 204);

  let uid = null;
  try { uid = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub; } catch { /* anon */ }

  const table = url.pathname.replace('/rest/v1/', '');
  if (Object.hasOwn(TABLES, table)) {
    const key = TABLES[table];
    const after = url.searchParams.get(key)?.replace(/^gt\./, '') ?? null;
    try {
      const rows = await as(db, uid ? 'authenticated' : 'anon', uid,
        `select to_jsonb(t) as r from public.${table} t where $1::uuid is null or ${key} > $1::uuid order by ${key} limit ${PAGE}`, [after]);
      return send(res, 200, rows.map((x) => x.r));
    } catch (err) {
      return send(res, 400, { message: err.message, code: err.code });
    }
  }

  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = url.pathname.slice('/rest/v1/rpc/'.length);
    if (!Object.hasOwn(RPC, fn)) return send(res, 404, { message: 'unknown function' });
    const args = RPC[fn].filter((a) => a in body);
    const call = `public.${fn}(${args.map((a, i) => `${a} => $${i + 1}`).join(', ')})`;
    const sql = fn === 'search_patients'
      ? `select coalesce(jsonb_agg(to_jsonb(s)), '[]') as r from ${call} s`
      : `select to_jsonb(${call}) as r`;
    try {
      const rows = await as(db, uid ? 'authenticated' : 'anon', uid, sql, args.map((a) => body[a]));
      return send(res, 200, rows[0].r);
    } catch (err) {
      return send(res, 400, { message: err.message, code: err.code });
    }
  }

  res.setHeader('cache-control', 'no-store');
  if (url.pathname === '/config.js') {
    res.writeHead(200, { 'content-type': TYPES['.js'] });
    return res.end(`window.CLINIC_CONFIG = { clinicName: 'dental32 (demo)', phone: '020 5639 6995', supabaseUrl: '${ORIGIN}', supabaseKey: 'demo' };`);
  }
  try {
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = await readFile(new URL(`../docs${path}`, import.meta.url));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(file);
  } catch {
    send(res, 404, { message: 'not found' });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`เปิด ${ORIGIN}  อีเมล doctor@example.com  รหัสผ่าน ${PASSWORD}`);
});
