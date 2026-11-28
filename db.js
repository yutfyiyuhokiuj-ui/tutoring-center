// db.js — طبقة قاعدة البيانات (SQLite المدمجة في Node، بدون أي مكتبات خارجية)
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');

const db = new DatabaseSync(path.join(__dirname, 'center.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  teacher TEXT NOT NULL,
  grade_level TEXT NOT NULL,
  days TEXT NOT NULL,          -- مثال: "السبت والثلاثاء"
  time TEXT NOT NULL,          -- مثال: "5:00 م"
  monthly_fee REAL NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 30
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  parent_phone TEXT,
  school TEXT,
  group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  joined_at TEXT NOT NULL DEFAULT (date('now')),
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present','absent','late')),
  UNIQUE (student_id, date)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  month TEXT NOT NULL,         -- بصيغة YYYY-MM
  paid_at TEXT NOT NULL DEFAULT (date('now')),
  method TEXT NOT NULL DEFAULT 'كاش',
  notes TEXT
);

CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  max_score REAL NOT NULL DEFAULT 100
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  display_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teachers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  subject TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS grades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score REAL NOT NULL,
  UNIQUE (exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`);

// ---------- بيانات تجريبية عند أول تشغيل ----------
function seed() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM groups').get().c;
  if (count > 0) return;

  const groups = [
    ['مجموعة الفيزياء - ٣ ثانوي', 'فيزياء', 'م/ أحمد سامي', 'الصف الثالث الثانوي', 'السبت والثلاثاء', '5:00 م', 350, 40],
    ['مجموعة الرياضيات - ٢ ثانوي', 'رياضيات', 'م/ منى عبد الرحمن', 'الصف الثاني الثانوي', 'الأحد والأربعاء', '6:30 م', 300, 35],
    ['مجموعة الكيمياء - ٣ ثانوي', 'كيمياء', 'م/ خالد فؤاد', 'الصف الثالث الثانوي', 'الاثنين والخميس', '4:00 م', 350, 40],
    ['مجموعة اللغة العربية - ١ ثانوي', 'لغة عربية', 'أ/ سارة محمود', 'الصف الأول الثانوي', 'الجمعة', '10:00 ص', 250, 30],
    ['مجموعة الإنجليزي - ٣ إعدادي', 'لغة إنجليزية', 'م/ عمر الشريف', 'الصف الثالث الإعدادي', 'السبت والأربعاء', '12:00 م', 200, 25],
  ];
  const insGroup = db.prepare(
    'INSERT INTO groups (name, subject, teacher, grade_level, days, time, monthly_fee, capacity) VALUES (?,?,?,?,?,?,?,?)'
  );
  for (const g of groups) insGroup.run(...g);

  const firstNames = ['يوسف','مريم','عمر','جنى','كريم','سلمى','أدهم','ملك','زياد','حبيبة','حمزة','فريدة','أيوب','ريتال','مازن','لينا','يحيى','جوري','أنس','ديمة','بلال','نور','إياد','رنا','طه','هيا'];
  const lastNames = ['السيد','محمود','عبد الله','حسن','إبراهيم','مصطفى','علي','الدسوقي','فتحي','رمضان','شعبان','عادل','النجار','بدر','سليم'];
  const schools = ['مدرسة النيل الثانوية','مدرسة المستقبل','المدرسة البريطانية','مدرسة السلام','المدرسة الحديثة'];

  const insStudent = db.prepare(
    "INSERT INTO students (name, phone, parent_phone, school, group_id, joined_at) VALUES (?,?,?,?,?, date('now', '-' || ? || ' days'))"
  );
  let studentId = 0;
  for (let g = 1; g <= groups.length; g++) {
    const perGroup = 10 + ((g * 7) % 6);
    for (let i = 0; i < perGroup; i++) {
      const fn = firstNames[(studentId * 5 + i) % firstNames.length];
      const ln = lastNames[(studentId * 3 + i) % lastNames.length];
      const phone = '010' + String(10000000 + studentId * 137913 % 89999999).slice(0, 8);
      const parentPhone = '011' + String(10000000 + studentId * 424243 % 89999999).slice(0, 8);
      insStudent.run(`${fn} ${ln}`, phone, parentPhone, schools[studentId % schools.length], g, (studentId * 11) % 90);
      studentId++;
    }
  }

  // حضور آخر 8 حصص لكل مجموعة
  const students = db.prepare('SELECT id, group_id FROM students').all();
  const insAtt = db.prepare('INSERT OR IGNORE INTO attendance (student_id, group_id, date, status) VALUES (?,?,?,?)');
  for (let s = 0; s < 8; s++) {
    const date = new Date(Date.now() - (s * 3 + 1) * 86400000).toISOString().slice(0, 10);
    for (const st of students) {
      const r = (st.id * 31 + s * 17) % 100;
      const status = r < 82 ? 'present' : r < 93 ? 'absent' : 'late';
      insAtt.run(st.id, st.group_id, date, status);
    }
  }

  // مدفوعات الشهر الحالي واللي قبله
  const now = new Date();
  const fmtMonth = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const months = [0, 1, 2, 3, 4, 5].map(off => fmtMonth(new Date(now.getFullYear(), now.getMonth() - off, 1)));
  const fees = Object.fromEntries(db.prepare('SELECT id, monthly_fee FROM groups').all().map(g => [g.id, g.monthly_fee]));
  const insPay = db.prepare("INSERT INTO payments (student_id, amount, month, paid_at, method) VALUES (?,?,?, date('now', '-' || ? || ' days'), ?)");
  for (const st of students) {
    const fee = fees[st.group_id];
    months.forEach((m, mi) => {
      if ((st.id * 13 + mi * 37) % 100 < 82) {
        insPay.run(st.id, fee, m, (st.id * 5 + mi * 9) % 25, st.id % 4 === 0 ? 'فودافون كاش' : 'كاش');
      }
    });
  }

  // امتحانات ودرجات
  const insExam = db.prepare("INSERT INTO exams (group_id, title, date, max_score) VALUES (?,?, date('now', '-' || ? || ' days'), ?)");
  const insGrade = db.prepare('INSERT OR IGNORE INTO grades (exam_id, student_id, score) VALUES (?,?,?)');
  for (let g = 1; g <= groups.length; g++) {
    for (let e = 0; e < 3; e++) {
      const examId = insExam.run(g, `امتحان ${groups[g-1][1]} الشهر ${e + 1}`, (e + 1) * 21, 100).lastInsertRowid;
      const roster = db.prepare('SELECT id FROM students WHERE group_id = ?').all(g);
      for (const st of roster) {
        insGrade.run(examId, st.id, 35 + ((st.id * 29 + e * 13) % 66));
      }
    }
  }
  console.log('Seed data inserted:', studentId, 'students');
}

// ترقية من النسخ القديمة: عمود ربط المدرس بالمجموعات
try {
  db.exec('ALTER TABLE groups ADD COLUMN teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL');
} catch (e) { /* العمود موجود خلاص */ }

seed();

// ---------- تحويل أسماء المدرسين القديمة في المجموعات لسجلات في جدول المدرسين ----------
function backfillTeachers() {
  const c = db.prepare('SELECT COUNT(*) AS c FROM teachers').get().c;
  if (c > 0) return;
  const names = db.prepare("SELECT DISTINCT teacher FROM groups WHERE teacher IS NOT NULL AND teacher <> ''").all();
  if (!names.length) return;
  const ins = db.prepare('INSERT INTO teachers (name, subject) VALUES (?,?)');
  const getSubject = db.prepare('SELECT subject FROM groups WHERE teacher = ? LIMIT 1');
  const link = db.prepare('UPDATE groups SET teacher_id = ? WHERE teacher = ?');
  for (const { teacher } of names) {
    const id = ins.run(teacher, getSubject.get(teacher)?.subject || null).lastInsertRowid;
    link.run(id, teacher);
  }
  console.log('Teachers backfilled:', names.length);
}
backfillTeachers();

// ---------- إعدادات المنصة الافتراضية ----------
function ensureSettings() {
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?,?)');
  ins.run('platform_name', 'منصّتي');
  ins.run('platform_tagline', 'إدارة السنتر والدروس');
}
ensureSettings();

// ---------- مستخدم الإدارة الافتراضي (أول تشغيل بس) ----------
function ensureAdmin() {
  const c = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (c > 0) return;
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  db.prepare('INSERT INTO users (username, pass_hash, salt, display_name) VALUES (?,?,?,?)')
    .run(username, hash, salt, 'مدير السنتر');
  console.log(`Default admin user created: ${username}`);
}
ensureAdmin();

module.exports = db;
