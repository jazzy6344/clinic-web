# ระบบข้อมูลคนไข้

เว็บสำหรับหมอใช้เพิ่ม ค้นหา และแก้ไขข้อมูลคนไข้กับประวัติการรักษา คนไข้ไม่มีหน้าใช้งาน

## ติดตั้ง

1. สร้างโปรเจกต์ใน Supabase
2. SQL Editor: วางเนื้อหา `supabase/schema.sql` แล้วกด Run (ครั้งเดียว) จากนั้นทำแบบเดียวกันกับ `supabase/dental_form.sql` และ `supabase/delete_patient.sql` ตามลำดับ
3. Authentication: ปิดการสมัครสมาชิกเอง (Allow new users to sign up)
4. Authentication > Users > Add user: สร้างอีเมลและรหัสผ่านของหมอ
5. SQL Editor: แก้อีเมลและชื่อใน `supabase/add_doctor.sql` แล้วกด Run (ทำซ้ำเมื่อเพิ่มหมอ)
6. ใส่ Project URL และ publishable key (หรือ anon key) ใน `docs/config.js`
7. GitHub: Settings > Pages > Deploy from a branch > `main` และ `/docs`

ห้ามใส่ secret key, service_role key, รหัสผ่าน หรือข้อมูลคนไข้ลงใน repo นี้

## ใบตรวจและการพิมพ์

ช่องกรอกและใบพิมพ์ A4 เรียงตามแบบฟอร์ม DENTAL PATIENT RECORD (`docs/sheet.js`)
ฟอนต์ Phetsarath OT ใน `docs/vendor/` เผยแพร่ภายใต้สัญญา LGPL

## ลบคนไข้

ปุ่มลบจะซ่อนคนไข้จากหน้าเว็บ ข้อมูลยังอยู่ในฐานข้อมูล วิธีกู้คืนอยู่ต้นไฟล์ `supabase/delete_patient.sql`

## สำรองและกู้คืน

กดปุ่ม "สำรองข้อมูล" ในเว็บ แล้วดาวน์โหลดไฟล์สำรอง (.json) เก็บไว้นอก repo นี้
วิธีกู้คืนอยู่ใน `supabase/restore.sql`

## ทดลองในเครื่อง

    npm install
    npm test
    npm run demo

ข้อมูลใน demo เป็นข้อมูลสมมุติและหายเมื่อปิดโปรแกรม
