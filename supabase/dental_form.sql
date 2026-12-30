-- เพิ่มช่องตามแบบฟอร์ม DENTAL PATIENT RECORD: รันใน Supabase > SQL Editor หลัง schema.sql
-- เพิ่มอย่างเดียว ไม่ลบข้อมูลเดิม และรันซ้ำได้
begin;

-- ---------- ข้อมูลคนไข้ ----------
-- ประวัติแพ้และโรคประจำตัวย้ายไปอยู่ในใบตรวจแต่ละใบ (visits.form)
-- คอลัมน์ allergies และ conditions เดิมเก็บไว้อ่านข้อมูลเก่าเท่านั้น
alter table public.patients
  add column if not exists age_years       integer check (age_years between 0 and 130),
  add column if not exists age_on          date,
  add column if not exists district        text,
  add column if not exists province        text,
  add column if not exists line_id         text,
  add column if not exists occupation      text,
  add column if not exists emergency_name  text,
  add column if not exists emergency_phone text;

-- ---------- ใบตรวจ ----------
alter table public.visits
  add column if not exists form jsonb not null default '{}'::jsonb check (jsonb_typeof(form) = 'object');
alter table public.visits alter column symptoms drop not null;

-- ---------- ตารางนัดลูกค้า ----------
create table if not exists public.appointments (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients (id) on delete restrict,
  appt_date   date not null,
  item        text,
  amount      numeric(14, 2) check (amount >= 0),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid() references auth.users (id) on delete set null
);
create index if not exists appointments_patient_idx on public.appointments (patient_id, appt_date);

alter table public.appointments enable row level security;
drop policy if exists appointments_read on public.appointments;
drop policy if exists appointments_add on public.appointments;
drop policy if exists appointments_edit on public.appointments;
create policy appointments_read on public.appointments
  for select to authenticated using ((select public.is_doctor()));
create policy appointments_add on public.appointments
  for insert to authenticated with check ((select public.is_doctor()));
create policy appointments_edit on public.appointments
  for update to authenticated
  using ((select public.is_doctor())) with check ((select public.is_doctor()));

revoke all on public.appointments from public, anon, authenticated;
grant select, insert, update on public.appointments to authenticated;

create or replace trigger appointments_stamp before insert or update on public.appointments
  for each row execute function public.stamp_row();

-- ---------- ฟังก์ชันที่หน้าเว็บเรียกใช้ ----------

create or replace function public.get_patient(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(p) || jsonb_build_object(
    'updated_by_name', (select d.name from public.doctors d where d.user_id = p.updated_by),
    'visits', coalesce((
      select jsonb_agg(
        to_jsonb(v) || jsonb_build_object(
          'created_by_name', (select d.name from public.doctors d where d.user_id = v.created_by),
          'updated_by_name', (select d.name from public.doctors d where d.user_id = v.updated_by))
        order by v.visit_date desc, v.created_at desc)
      from public.visits v where v.patient_id = p.id), '[]'::jsonb),
    'appointments', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.appt_date, a.created_at)
      from public.appointments a where a.patient_id = p.id), '[]'::jsonb))
  from public.patients p where p.id = p_id;
$$;

create or replace function public.save_patient(p_id uuid, p_data jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  r public.patients;
  saved uuid;
begin
  r := jsonb_populate_record(null::public.patients, p_data);
  if r.birth_date > current_date + 1 then
    raise exception 'birth_date is in the future' using errcode = '22008';
  end if;

  if p_id is null then
    insert into public.patients
      (full_name, birth_date, age_years, age_on, sex, phone, address, district, province,
       line_id, occupation, emergency_name, emergency_phone)
    values
      (btrim(r.full_name), r.birth_date, r.age_years, r.age_on, r.sex, r.phone, r.address,
       r.district, r.province, r.line_id, r.occupation, r.emergency_name, r.emergency_phone)
    returning id into saved;
  else
    update public.patients p set
      full_name = btrim(r.full_name), birth_date = r.birth_date,
      age_years = r.age_years, age_on = r.age_on, sex = r.sex, phone = r.phone,
      address = r.address, district = r.district, province = r.province,
      line_id = r.line_id, occupation = r.occupation,
      emergency_name = r.emergency_name, emergency_phone = r.emergency_phone
    where p.id = p_id
    returning p.id into saved;
    if saved is null then
      raise exception 'patient not found' using errcode = 'P0002';
    end if;
  end if;
  return saved;
end;
$$;

create or replace function public.save_visit(p_id uuid, p_patient uuid, p_data jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  r public.visits;
  saved uuid;
begin
  r := jsonb_populate_record(null::public.visits, p_data);
  r.form := coalesce(r.form, '{}'::jsonb);

  if p_id is null then
    insert into public.visits
      (patient_id, visit_date, symptoms, diagnosis, treatment_plan, medications, next_appointment, form)
    values
      (p_patient, r.visit_date, r.symptoms, r.diagnosis, r.treatment_plan, r.medications,
       r.next_appointment, r.form)
    returning id into saved;
  else
    update public.visits v set
      visit_date = r.visit_date, symptoms = r.symptoms, diagnosis = r.diagnosis,
      treatment_plan = r.treatment_plan, medications = r.medications,
      next_appointment = r.next_appointment, form = r.form
    where v.id = p_id and v.patient_id = p_patient
    returning v.id into saved;
    if saved is null then
      raise exception 'visit not found' using errcode = 'P0002';
    end if;
  end if;
  return saved;
end;
$$;

-- บันทึกข้อมูลคนไข้กับใบตรวจพร้อมกัน ถ้าส่วนใดผิดจะไม่บันทึกทั้งคู่
create or replace function public.save_record(p_patient uuid, p_visit uuid, p_data jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  patient uuid;
  visit uuid;
begin
  patient := public.save_patient(p_patient, p_data -> 'patient');
  visit := public.save_visit(p_visit, patient, p_data -> 'visit');
  return jsonb_build_object('patient', patient, 'visit', visit);
end;
$$;

create or replace function public.save_appointment(p_id uuid, p_patient uuid, p_data jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  r public.appointments;
  saved uuid;
begin
  r := jsonb_populate_record(null::public.appointments, p_data);
  if p_id is null then
    insert into public.appointments (patient_id, appt_date, item, amount)
    values (p_patient, r.appt_date, r.item, r.amount)
    returning id into saved;
  else
    update public.appointments a set appt_date = r.appt_date, item = r.item, amount = r.amount
    where a.id = p_id and a.patient_id = p_patient
    returning a.id into saved;
    if saved is null then
      raise exception 'appointment not found' using errcode = 'P0002';
    end if;
  end if;
  return saved;
end;
$$;

revoke all on function
  public.save_record(uuid, uuid, jsonb), public.save_appointment(uuid, uuid, jsonb)
from public, anon, authenticated;
grant execute on function
  public.save_record(uuid, uuid, jsonb), public.save_appointment(uuid, uuid, jsonb)
to authenticated;

commit;

notify pgrst, 'reload schema';

select 'OK' as dental_form,
       (select count(*) from public.patients) as patients,
       (select count(*) from public.visits) as visits;
