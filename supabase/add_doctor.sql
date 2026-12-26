-- ให้สิทธิ์หมอ: สร้างบัญชีใน Authentication > Users ก่อน แล้วแก้ 2 ค่านี้และกด Run
insert into public.doctors (user_id, name)
select id, 'ชื่อหมอ'
from auth.users
where email = 'doctor@example.com'
on conflict (user_id) do update set name = excluded.name
returning name;
-- ต้องเห็นผลลัพธ์ 1 แถว ถ้าไม่มีแถว แปลว่าอีเมลไม่ตรงกับบัญชีที่สร้างไว้
