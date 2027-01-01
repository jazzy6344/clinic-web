// Postgres จริงในหน่วยความจำ (PGlite) พร้อมส่วนจำลอง auth ของ Supabase สำหรับทดสอบ
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

export const DOCTOR = '11111111-1111-4111-8111-111111111111';
export const OUTSIDER = '22222222-2222-4222-8222-222222222222';

export async function createDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text unique);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    -- Supabase ให้สิทธิ์เหล่านี้โดยอัตโนมัติ จึงต้องพิสูจน์ว่า schema.sql ปิดได้จริง
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    insert into auth.users values
      ('${DOCTOR}', 'doctor@example.com'), ('${OUTSIDER}', 'outsider@example.com');
  `);
  await db.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  for (const file of ['dental_form.sql', 'delete_patient.sql']) {
    const sql = await readFile(new URL(`../supabase/${file}`, import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql); // ผู้ใช้อาจกด Run ซ้ำ
  }
  await db.exec(await readFile(new URL('../supabase/add_doctor.sql', import.meta.url), 'utf8'));
  return db;
}

// รันคำสั่งในฐานะผู้ใช้ เหมือนที่ Supabase API ทำ
export function as(db, role, uid, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    await tx.exec(`set local role ${role === 'anon' ? 'anon' : 'authenticated'}`);
    return (await tx.query(sql, params)).rows;
  });
}
