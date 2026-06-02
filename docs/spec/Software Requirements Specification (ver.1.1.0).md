# 📄 Software Requirements Specification (SRS)

**Project Name:** หาเพื่อนกิน (HaPhuanKin)
**Description:** ระบบแอปพลิเคชันสำหรับกลุ่มเพื่อนเพื่อคำนวณและหารค่าอาหารตามเมนูที่สั่งจริง (Bill Splitter) โดยใช้งานผ่าน LINE LIFF App พร้อมระบบ AI ช่วยอ่านบิล และระบบตรวจสลิปโอนเงินอัตโนมัติ
**Current Version:** 1.1.0 (Roadmap for 1.2.0 included)

---

## 1. 🛠️ Tech Stack & Architecture

- **Frontend & API:** SvelteKit (SSR & API Routes)
- **Deployment:** Serverless Environment (e.g., Vercel, Netlify, or Cloudflare)
- **Database:** Neon Postgres (Serverless Database)
- **Integration:**
  - LINE LIFF SDK (`@line/liff`), LINE Messaging API
  - **Azure AI Document Intelligence** (สำหรับการทำ OCR อ่านใบเสร็จอาหาร)
  - **Slip Verification API** (เช่น SlipOK, EasySlip สำหรับตรวจสอบสลิปใน v1.1.0)
  - **Payment Gateway** (เช่น GB Prime Pay, Opn Payments สำหรับ v1.2.0)
- **Styling:** Tailwind CSS

---

## 2. 🔄 User Flow (Version 1.1.0)

1. **Init & Auth:** ผู้ใช้กดลิงก์ LIFF ในห้องแชท LINE ระบบทำการ Auto-Login ผ่าน `liff.init()` และดึงข้อมูลผู้ใช้
2. **Upload Bill (Host):** ตัวแทนกลุ่ม (Host) อัปโหลดรูปภาพใบเสร็จค่าอาหาร พร้อมระบุหมายเลข PromptPay สำหรับรับเงิน
3. **AI Document Processing:** ระบบส่งรูปภาพไปยัง Azure AI เพื่อสกัดข้อมูลใบเสร็จออกมาเป็น JSON
4. **Review Menu:** ระบบนำข้อมูลมาพล็อตลงตารางรายการอาหารอัตโนมัติ (ชื่อเมนู, ราคา, จำนวน)
5. **Assign Members:** สมาชิกเปิด LIFF App และกดเลือกเมนูที่ตนเองมีส่วนร่วม
6. **Calculate & Summarize:** ระบบคำนวณยอดสุทธิแบบ Pro-rata (ตามราคาอาหารที่ AI อ่านมา)
7. **Share Bill:** ระบบส่ง Flex Message สรุปยอดและ QR Code โอนเงิน (PromptPay ของ Host) เข้ากลุ่ม LINE
8. **Payment & Verification (Semi-Auto):**
   - สมาชิกโอนเงินและกดปุ่ม **"แนบสลิปยืนยันการจ่าย"** ใน Flex Message เพื่อเปิด LIFF
   - สมาชิกอัปโหลดรูป e-Slip
   - ระบบส่งภาพให้ **Slip Verification API** ตรวจสอบยอดเงินและบัญชีปลายทางว่าตรงกับ Host หรือไม่
   - หากถูกต้อง ระบบจะอัปเดตสถานะการจ่ายเงินของสมาชิกคนนั้นเป็นสำเร็จทันที

---

## 3. 🗄️ Database Schema (PostgreSQL)

อัปเดตตารางเพื่อรองรับการเก็บข้อมูล PromptPay ของ Host และข้อมูลการตรวจสอบสลิป

### `bills`

| Column              | Type      | Constraints      | Description                             |
| :------------------ | :-------- | :--------------- | :-------------------------------------- |
| `id`                | UUID      | PRIMARY KEY      | รหัสบิล                                 |
| `host_user_id`      | VARCHAR   | NOT NULL         | LINE User ID ของคนสร้างบิล              |
| `host_promptpay`    | VARCHAR   | NOT NULL         | หมายเลขพร้อมเพย์ของ Host สำหรับตรวจสลิป |
| `title`             | VARCHAR   | NULL             | ชื่อบิล/ชื่อร้าน                        |
| `receipt_image_url` | VARCHAR   | NULL             | URL รูปภาพใบเสร็จที่อัปโหลด             |
| `status`            | VARCHAR   | DEFAULT 'active' | สถานะบิล ('active', 'completed')        |
| `created_at`        | TIMESTAMP | DEFAULT NOW()    | วันที่สร้างบิล                          |

### `members`

| Column           | Type    | Constraints   | Description                                     |
| :--------------- | :------ | :------------ | :---------------------------------------------- |
| `id`             | UUID    | PRIMARY KEY   | รหัสสมาชิกในระบบ                                |
| `bill_id`        | UUID    | FOREIGN KEY   | ผูกกับ `bills.id`                               |
| `line_user_id`   | VARCHAR | NOT NULL      | LINE ID สำหรับอ้างอิง                           |
| `display_name`   | VARCHAR | NOT NULL      | ชื่อจาก LINE Profile                            |
| `is_paid`        | BOOLEAN | DEFAULT false | สถานะการจ่ายเงิน                                |
| `slip_image_url` | VARCHAR | NULL          | URL ของสลิปที่ใช้อ้างอิง (เพิ่มใน v1.1.0)       |
| `slip_ref_no`    | VARCHAR | NULL          | หมายเลขอ้างอิงจาก API ตรวจสลิป (เพิ่มใน v1.1.0) |

_(ตาราง `menu_items` และ `menu_item_members` โครงสร้างเหมือนเดิมตาม Spec ก่อนหน้า)_

---

## 4. 🧮 Calculation Logic

การคำนวณหารตรงตัว (Pro-rata) จากราคาสุทธิที่อ่านผ่าน AI:

**ขั้นที่ 1: หาค่าอาหารต่อหัวสำหรับแต่ละเมนู**
$$BasePrice = \frac{price \times quantity}{count(members)}$$

**ขั้นที่ 2: รวมยอดที่แต่ละคนต้องจ่าย**
$$Total_{member} = \sum BasePrice_{member}$$

---

## 5. 🚀 Roadmap: Version 1.2.0 (Fully Automated Payment)

ในเวอร์ชัน 1.2.0 ระบบจะเปลี่ยนจากการอัปโหลดสลิป เป็นการชำระเงินอัตโนมัติเต็มรูปแบบผ่าน Payment Gateway:

- **Dynamic QR Code:** ระบบสร้าง PromptPay QR Code แบบ Dynamic ที่ผูกยอดเงินและ Reference ID ของสมาชิกแต่ละคนโดยอัตโนมัติ (ผ่าน Payment Gateway API)
- **Webhook Integration:** เมื่อสมาชิกสแกนจ่ายเงินสำเร็จผ่านแอปธนาคาร Payment Gateway จะส่ง Webhook กลับมาที่ SvelteKit API
- **Auto Status Update:** ระบบรับ Webhook และทำการอัปเดตฟิลด์ `is_paid = true` ทันทีโดยที่ผู้ใช้ไม่ต้องแนบสลิป
- **Host Payout:** เงินจะถูกพักไว้ที่บัญชีของ Payment Gateway และ Host สามารถกดปุ่มเพื่อถอนเงิน (Payout) รวมทั้งหมดเข้าบัญชีตนเองในครั้งเดียว

---

## 6. 🔐 Environment Variables (Updated)

```env
# Database
DATABASE_URL="postgres://[user]:[password]@[neon_endpoint]/[db_name]?sslmode=require"

# LINE Developer (LIFF)
PUBLIC_LIFF_ID="YOUR_LIFF_ID_HERE"

# Azure AI Document Intelligence
AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT="https://[your-resource-name][.cognitiveservices.azure.com/](https://.cognitiveservices.azure.com/)"
AZURE_DOCUMENT_INTELLIGENCE_KEY="YOUR_API_KEY_HERE"

# Slip Verification API (v1.1.0)
SLIP_VERIFY_API_URL="[https://api.slip_provider](https://api.slip_provider).com/verify"
SLIP_VERIFY_API_KEY="YOUR_SLIP_API_KEY_HERE"

# Payment Gateway (v1.2.0 - Future)
PAYMENT_GATEWAY_SECRET="YOUR_GATEWAY_SECRET"
```
