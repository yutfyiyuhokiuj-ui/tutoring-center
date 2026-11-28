# منصّتي — نظام إدارة سنتر دروس خصوصية

نظام ويب متكامل (Backend حقيقي + Frontend) لإدارة سنتر أو مدرس خصوصي: طلاب، مدرسين، مجموعات ومواعيد، حضور وغياب، مصاريف وتحصيل، وامتحانات ودرجات.

## التقنيات

- **Backend:** Node.js خالص (بدون `npm install`) — REST API كامل على `/api`
- **قاعدة البيانات:** SQLite المدمجة في Node (`node:sqlite`) — بتتعمل وتتملى ببيانات تجريبية تلقائياً أول مرة
- **Frontend:** صفحات HTML منفصلة + Tailwind (CDN) + Vanilla JS + Chart.js + FontAwesome — نفس أسلوب مشروع الكاشير (Markt): المنطق المشترك في `app.js` وكل صفحة مستقلة بمنطقها

## الصفحات

| الملف | الشاشة |
|---|---|
| `login.html` | تسجيل الدخول: بوابة النظام كلها — من غير حساب مفيش وصول لأي صفحة أو API |
| `index.html` | لوحة التحكم: KPIs، رسوم Chart.js للحضور والإيرادات، امتلاء المجموعات، الطلاب المتأخرين في الدفع |
| `students.html` | الطلاب: بحث وفلترة بالمجموعة، إضافة طالب، ربطه بمجموعة |
| `groups.html` | بطاقات المجموعات: المدرس، المواعيد، السعر، نسبة الامتلاء |
| `attendance.html` | تسجيل حضور حصة كاملة (حاضر / متأخر / غايب) بضغطة لكل طالب |
| `fees.html` | تسجيل الدفعات بشهر وطريقة الدفع + إجمالي التحصيل |
| `exams.html` | إنشاء امتحانات ورصد درجات المجموعة كلها في شاشة واحدة |
| `teachers.html` | المدرسين: إضافة وتعديل وحذف، وربط كل مدرس بالمجموعات اللي بيدرّسها |

## التشغيل

يحتاج Node.js إصدار 22.5 أو أحدث، وإنترنت لمكتبات الـ CDN:

```bash
node server.js
# افتح http://localhost:3000
```

عند أول تشغيل بيتعمل سيد بيانات تجريبية: 5 مجموعات، 65 طالب، حضور 8 حصص، مدفوعات شهرين، و3 امتحانات بدرجات لكل مجموعة.

## تسجيل الدخول

النظام محمي بجلسات: أي صفحة أو API من غير تسجيل دخول بيتحوّل لصفحة `login.html`. كلمات السر متخزنة مشفّرة (scrypt)، والجلسة كوكي `HttpOnly` صالحة 7 أيام، وفي زر "تسجيل الخروج" في القائمة الجانبية.

عند أول تشغيل بيتعمل حساب إدارة افتراضي:

- **اسم المستخدم:** `admin`
- **كلمة السر:** `admin123` (غيّرها قبل أي استخدام حقيقي)

تقدر تختار بيانات مختلفة من أول تشغيل بمتغيرات البيئة:

```bash
ADMIN_USERNAME=manager ADMIN_PASSWORD='كلمة-سر-قوية' node server.js
```

## الـ API

```
POST /api/auth/login              تسجيل الدخول (username + password) — يرجع كوكي جلسة
POST /api/auth/logout             تسجيل الخروج وإنهاء الجلسة
GET  /api/auth/me                 بيانات المستخدم الحالي
GET  /api/stats                     إحصائيات لوحة التحكم
GET  /api/students?search=&group_id=
POST /api/students
GET  /api/groups
POST /api/groups
GET  /api/attendance?group_id=&date=
POST /api/attendance                { group_id, date, records: [{student_id, status}] }
GET  /api/payments?month=
POST /api/payments
GET  /api/exams?group_id=
POST /api/exams
GET  /api/exams/:id/grades
POST /api/exams/:id/grades          { records: [{student_id, score}] }
GET  /api/teachers                  المدرسين مع مجموعاتهم وعدد طلابهم
POST /api/teachers                  { name, phone, subject, group_ids }
PUT  /api/teachers/:id              تعديل بيانات مدرس ومجموعاته
DELETE /api/teachers/:id            حذف مدرس (مجموعاته بتفضل من غير ربط)
```

## هيكل المشروع

```
server.js       السيرفر والـ API
db.js           قاعدة البيانات والسيد
index.html ...  الصفحات (منطق كل صفحة مضمّن فيها)
app.js          الشل المشترك: القايمة الجانبية + أدوات الـ API والمودال والتوست
app.css         الثيم المشترك (مع Tailwind CDN)
```

نفس أسلوب تقسيم مشروع الكاشير (Markt): صفحات HTML منفصلة + Tailwind/Chart.js/FontAwesome من CDN + منطق مشترك في `app.js`.
