-- ปุ่มลบคนไข้: รันใน Supabase > SQL Editor หลัง dental_form.sql (ถ้ารัน dental_form.sql ซ้ำ ต้องรันไฟล์นี้ซ้ำด้วย)
-- การลบคือซ่อนจากหน้าเว็บ ข้อมูลยังอยู่ในฐานข้อมูลและกู้คืนได้ รันซ้ำได้
-- กู้คืน: update public.patients set deleted_at = null, deleted_by = null where code = 'CL-00001';
begin;

alter table public.patients
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users (id) on delete set null;

-- คนไข้ที่ลบแล้วแก้ไขผ่านเว็บไม่ได้
drop policy if exists patients_edit on public.patients;
create policy patients_edit on public.patients
  for update to authenticated
  using ((select public.is_doctor()) and deleted_at is null)
  with check ((select public.is_doctor()));

create or replace function public.search_patients(p_text text default '', p_birth date default null)
returns table (
  id uuid, code text, full_name text, birth_date date, sex text, phone text,
  last_visit date
)
language sql stable set search_path = '' as $$
  with q as (
    select lower(btrim(coalesce(p_text, ''))) as txt,
           case when coalesce(p_text, '') ~ '^[0-9 +().-]+$'
                then regexp_replace(p_text, '[^0-9]', '', 'g') else '' end as digits
  )
  select p.id, p.code, p.full_name, p.birth_date, p.sex, p.phone,
         (select max(v.visit_date) from public.visits v where v.patient_id = p.id)
  from public.patients p, q
  where p.deleted_at is null
    and (p_birth is null or p.birth_date = p_birth)
    and (
      q.txt = ''
      or position(q.txt in lower(p.full_name)) > 0
      or position(q.txt in lower(p.code)) > 0
      or (length(q.digits) >= 3
          and position(q.digits in regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g')) > 0)
    )
  order by (lower(p.code) = q.txt) desc, p.updated_at desc
  limit 100;
$$;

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
  from public.patients p where p.id = p_id and p.deleted_at is null;
$$;

create or replace function public.delete_patient(p_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update public.patients p set deleted_at = now(), deleted_by = auth.uid()
  where p.id = p_id and p.deleted_at is null;
  if not found then
    raise exception 'patient not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.delete_patient(uuid) from public, anon, authenticated;
grant execute on function public.delete_patient(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';

select 'OK' as delete_patient,
       (select count(*) from public.patients where deleted_at is null) as patients;
