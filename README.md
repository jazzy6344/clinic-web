# ระบบข้อมูลคนไข้

เว็บสำหรับหมอใช้เพิ่ม ค้นหา และแก้ไขข้อมูลคนไข้กับประวัติการรักษา คนไข้ไม่มีหน้าใช้งาน

## ติดตั้ง

1. สร้างโปรเจกต์ใน Supabase
2. SQL Editor: วางเนื้อหา `supabase/schema.sql` แล้วกด Run (ครั้งเดียว)
3. Authentication: ปิดการสมัครสมาชิกเอง (Allow new users to sign up)
4. Authentication > Users > Add user: สร้างอีเมลและรหัสผ่านของหมอ
5. SQL Editor: แก้อีเมลและชื่อใน `supabase/add_doctor.sql` แล้วกด Run (ทำซ้ำเมื่อเพิ่มหมอ)
6. ใส่ Project URL และ publishable key (หรือ anon key) ใน `docs/config.js`
7. GitHub: Settings > Pages > Deploy from a branch > `main` และ `/docs`

ห้ามใส่ secret key, service_role key, รหัสผ่าน หรือข้อมูลคนไข้ลงใน repo นี้

## ทดลองในเครื่อง

    npm install
    npm test
    npm run demo

ข้อมูลใน demo เป็นข้อมูลสมมุติและหายเมื่อปิดโปรแกรม
