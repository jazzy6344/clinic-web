-- ระบบข้อมูลคนไข้: รันไฟล์นี้ครั้งเดียวใน Supabase > SQL Editor
-- เฉพาะบัญชีที่อยู่ในตาราง doctors เท่านั้นที่อ่านหรือแก้ข้อมูลได้

begin;

create table public.doctors (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  name       text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

create table public.patients (
  id          uuid primary key default gen_random_uuid(),
  no          bigint generated always as identity unique,
  code        text generated always as
                ('CL-' || lpad(no::text, greatest(5, length(no::text)), '0')) stored unique,
  full_name   text not null check (btrim(full_name) <> ''),
  birth_date  date check (birth_date >= date '1900-01-01'),
  sex         text check (sex in ('male', 'female', 'other')),
  phone       text,
  address     text,
  allergies   text,
  conditions  text,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid() references auth.users (id) on delete set null
);

create table public.visits (
  id               uuid primary key default gen_random_uuid(),
  patient_id       uuid not null references public.patients (id) on delete restrict,
  visit_date       date not null,
  symptoms         text not null check (btrim(symptoms) <> ''),
  diagnosis        text,
  treatment_plan   text,
  medications      text,
  next_appointment date check (next_appointment >= visit_date),
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid() references auth.users (id) on delete set null
);

create index patients_birth_date_idx on public.patients (birth_date);
create index patients_updated_at_idx on public.patients (updated_at desc);
create index visits_patient_idx on public.visits (patient_id, visit_date desc);

-- ---------- สิทธิ์ ----------

create function public.is_doctor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.doctors d where d.user_id = auth.uid());
$$;

alter table public.doctors  enable row level security;
alter table public.patients enable row level security;
alter table public.visits   enable row level security;

create policy doctors_read on public.doctors
  for select to authenticated using ((select public.is_doctor()));

create policy patients_read on public.patients
  for select to authenticated using ((select public.is_doctor()));
create policy patients_add on public.patients
  for insert to authenticated with check ((select public.is_doctor()));
create policy patients_edit on public.patients
  for update to authenticated
  using ((select public.is_doctor())) with check ((select public.is_doctor()));

create policy visits_read on public.visits
  for select to authenticated using ((select public.is_doctor()));
create policy visits_add on public.visits
  for insert to authenticated with check ((select public.is_doctor()));
create policy visits_edit on public.visits
  for update to authenticated
  using ((select public.is_doctor())) with check ((select public.is_doctor()));

-- ไม่ให้สิทธิ์ delete กับใคร เพื่อกันประวัติการรักษาหายโดยไม่ตั้งใจ
revoke all on public.doctors, public.patients, public.visits from public, anon, authenticated;
grant select on public.doctors to authenticated;
grant select, insert, update on public.patients, public.visits to authenticated;

-- ---------- บันทึกว่าใครแก้ล่าสุด ----------

create function public.stamp_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger patients_stamp before insert or update on public.patients
  for each row execute function public.stamp_row();
create trigger visits_stamp before insert or update on public.visits
  for each row execute function public.stamp_row();

-- ---------- ฟังก์ชันที่หน้าเว็บเรียกใช้ (ทำงานภายใต้ RLS ของผู้เรียก) ----------

create function public.my_doctor_name() returns text
language sql stable set search_path = '' as $$
  select d.name from public.doctors d where d.user_id = auth.uid();
$$;

create function public.search_patients(p_text text default '', p_birth date default null)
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
  where (p_birth is null or p.birth_date = p_birth)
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

create function public.get_patient(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(p) || jsonb_build_object(
    'updated_by_name', (select d.name from public.doctors d where d.user_id = p.updated_by),
    'visits', coalesce((
      select jsonb_agg(
        to_jsonb(v) || jsonb_build_object(
          'created_by_name', (select d.name from public.doctors d where d.user_id = v.created_by),
          'updated_by_name', (select d.name from public.doctors d where d.user_id = v.updated_by))
        order by v.visit_date desc, v.created_at desc)
      from public.visits v where v.patient_id = p.id), '[]'::jsonb))
  from public.patients p where p.id = p_id;
$$;

create function public.save_patient(p_id uuid, p_data jsonb) returns uuid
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
      (full_name, birth_date, sex, phone, address, allergies, conditions)
    values
      (btrim(r.full_name), r.birth_date, r.sex, r.phone, r.address, r.allergies, r.conditions)
    returning id into saved;
  else
    update public.patients p set
      full_name = btrim(r.full_name), birth_date = r.birth_date, sex = r.sex, phone = r.phone,
      address = r.address, allergies = r.allergies, conditions = r.conditions
    where p.id = p_id
    returning p.id into saved;
    if saved is null then
      raise exception 'patient not found' using errcode = 'P0002';
    end if;
  end if;
  return saved;
end;
$$;

create function public.save_visit(p_id uuid, p_patient uuid, p_data jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  r public.visits;
  saved uuid;
begin
  r := jsonb_populate_record(null::public.visits, p_data);

  if p_id is null then
    insert into public.visits
      (patient_id, visit_date, symptoms, diagnosis, treatment_plan, medications, next_appointment)
    values
      (p_patient, r.visit_date, r.symptoms, r.diagnosis, r.treatment_plan, r.medications,
       r.next_appointment)
    returning id into saved;
  else
    update public.visits v set
      visit_date = r.visit_date, symptoms = r.symptoms, diagnosis = r.diagnosis,
      treatment_plan = r.treatment_plan, medications = r.medications,
      next_appointment = r.next_appointment
    where v.id = p_id and v.patient_id = p_patient
    returning v.id into saved;
    if saved is null then
      raise exception 'visit not found' using errcode = 'P0002';
    end if;
  end if;
  return saved;
end;
$$;

revoke all on function
  public.is_doctor(), public.stamp_row(), public.my_doctor_name(),
  public.search_patients(text, date), public.get_patient(uuid),
  public.save_patient(uuid, jsonb), public.save_visit(uuid, uuid, jsonb)
from public, anon, authenticated;

grant execute on function
  public.is_doctor(), public.my_doctor_name(),
  public.search_patients(text, date), public.get_patient(uuid),
  public.save_patient(uuid, jsonb), public.save_visit(uuid, uuid, jsonb)
to authenticated;

commit;
