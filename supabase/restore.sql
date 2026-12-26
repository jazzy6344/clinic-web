-- กู้ข้อมูลจากไฟล์ clinic-backup-....json
-- 1. ถ้าเป็นโปรเจกต์ใหม่ ให้รัน schema.sql และเพิ่มบัญชีหมอก่อน
-- 2. เปิดไฟล์สำรองด้วย Notepad คัดลอกทั้งหมด วางแทนคำว่า PASTE_BACKUP_HERE แล้วกด Run
-- เติมเฉพาะรายการที่หายไป ไม่เขียนทับรายการที่มีอยู่แล้ว
begin;

create temp table backup on commit drop as
select $backup$PASTE_BACKUP_HERE$backup$::jsonb as data;

-- ปิดชั่วคราวเพื่อเก็บวันที่และผู้บันทึกเดิมไว้
alter table public.patients disable trigger patients_stamp;
alter table public.visits disable trigger visits_stamp;

insert into public.patients
  (id, no, full_name, birth_date, sex, phone, address, allergies, conditions,
   created_at, created_by, updated_at, updated_by)
overriding system value
select r.id, r.no, r.full_name, r.birth_date, r.sex, r.phone, r.address, r.allergies, r.conditions,
       r.created_at, (select u.id from auth.users u where u.id = r.created_by),
       r.updated_at, (select u.id from auth.users u where u.id = r.updated_by)
from backup b, jsonb_populate_recordset(null::public.patients, b.data -> 'patients') r
on conflict (id) do nothing;

insert into public.visits
  (id, patient_id, visit_date, symptoms, diagnosis, treatment_plan, medications, next_appointment,
   created_at, created_by, updated_at, updated_by)
select r.id, r.patient_id, r.visit_date, r.symptoms, r.diagnosis, r.treatment_plan, r.medications,
       r.next_appointment,
       r.created_at, (select u.id from auth.users u where u.id = r.created_by),
       r.updated_at, (select u.id from auth.users u where u.id = r.updated_by)
from backup b, jsonb_populate_recordset(null::public.visits, b.data -> 'visits') r
on conflict (id) do nothing;

alter table public.patients enable trigger patients_stamp;
alter table public.visits enable trigger visits_stamp;

-- ให้รหัสคนไข้คนถัดไปต่อจากเลขสูงสุด
select setval(pg_get_serial_sequence('public.patients', 'no'), max(no)) from public.patients having max(no) is not null;

commit;

select (select count(*) from public.patients) as patients, (select count(*) from public.visits) as visits;
