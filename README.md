# منصّتي — نظام إدارة سنتر دروس خصوصية

نظام ويب متكامل (Backend حقيقي + Frontend) لإدارة سنتر أو مدرس خصوصي: طلاب، مجموعات ومواعيد، حضور وغياب، مصاريف وتحصيل، امتحانات ودرجات، وتقرير جاهز لولي الأمر.

## التقنيات

- **Backend:** Node.js خالص (بدون `npm install`) — REST API كامل على `/api`
- **قاعدة البيانات:** SQLite المدمجة في Node (`node:sqlite`) — بتتعمل وتتملى ببيانات تجريبية تلقائياً أول مرة
- **Frontend:** صفحات HTML منفصلة + Tailwind (CDN) + Vanilla JS + Chart.js + FontAwesome — نفس أسلوب مشروع الكاشير (Markt): المنطق المشترك في `app.js` وكل صفحة مستقلة بمنطقها

## الصفحات

| الملف | الشاشة |
|---|---|
| `index.html` | لوحة التحكم: KPIs، رسوم Chart.js للحضور والإيرادات، امتلاء المجموعات، الطلاب المتأخرين في الدفع |
| `students.html` | الطلاب: بحث وفلترة بالمجموعة، إضافة طالب، ربطه بمجموعة |
| `groups.html` | بطاقات المجموعات: المدرس، المواعيد، السعر، نسبة الامتلاء |
| `attendance.html` | تسجيل حضور حصة كاملة (حاضر / متأخر / غايب) بضغطة لكل طالب |
| `fees.html` | تسجيل الدفعات بشهر وطريقة الدفع + إجمالي التحصيل |
| `exams.html` | إنشاء امتحانات ورصد درجات المجموعة كلها في شاشة واحدة |
| `report.html` | تقرير ولي أمر شامل (حضور + درجات + مدفوعات) جاهز للطباعة أو PDF |

## التشغيل

يحتاج Node.js إصدار 22.5 أو أحدث، وإنترنت لمكتبات الـ CDN:

```bash
node server.js
# افتح http://localhost:3000
```

عند أول تشغيل بيتعمل سيد بيانات تجريبية: 5 مجموعات، 65 طالب، حضور 8 حصص، مدفوعات شهرين، و3 امتحانات بدرجات لكل مجموعة.

## الـ API

```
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
GET  /api/report/:studentId
```

## هيكل المشروع

```
server.js       السيرفر والـ API
db.js           قاعدة البيانات والسيد
index.html ...  الصفحات السبع (منطق كل صفحة مضمّن فيها)
app.js          الشل المشترك: القايمة الجانبية + أدوات الـ API والمودال والتوست
app.css         الثيم المشترك (مع Tailwind CDN)
```

نفس أسلوب تقسيم مشروع الكاشير (Markt): صفحات HTML منفصلة + Tailwind/Chart.js/FontAwesome من CDN + منطق مشترك في `app.js`.
