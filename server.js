// server.js — سيرفر Node خالص (بدون أي مكتبات خارجية)
// بيقدّم الواجهة من مجلد public وبيشغّل REST API كامل على /api
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('./db');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function send(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => {
      raw += c;
      if (raw.length > 1e6) reject(new Error('body too large'));
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });
}

// ---------- الجلسات وتسجيل الدخول ----------
const SESSION_DAYS = 7;
const SESSION_MAX_AGE = SESSION_DAYS * 86400;

// REQUIRE_LOGIN=false يخلي الموقع يفتح على طول من غير تسجيل دخول (للعرض الأونلاين بس)
// الافتراضي true، يعني النسخة اللي على الجهاز بتفضل بكلمة السر زي ما هي
const REQUIRE_LOGIN = !/^(0|false|no|off)$/i.test(String(process.env.REQUIRE_LOGIN ?? 'true').trim());

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function getSessionUser(req) {
  const sid = parseCookies(req).sid;
  if (!sid) return null;
  return db.prepare(
    `SELECT u.id, u.username, u.display_name
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > datetime('now')`
  ).get(sid) || null;
}

// المستخدم الحالي: من الجلسة، أو مستخدم عرض لو تسجيل الدخول متعطّل
function currentUser(req) {
  const u = getSessionUser(req);
  if (u) return u;
  if (REQUIRE_LOGIN) return null;
  return db.prepare('SELECT id, username, display_name FROM users ORDER BY id LIMIT 1').get()
    || { id: 0, username: 'guest', display_name: 'زائر' };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
  db.prepare(
    "INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?, datetime('now', '+' || ? || ' days'))"
  ).run(token, userId, SESSION_DAYS);
  return token;
}

// ---------- منطق الـ API ----------

// أدوات المدرسين
function teacherWithGroups(id) {
  const t = db.prepare('SELECT * FROM teachers WHERE id = ?').get(id);
  if (!t) return null;
  const groups = db.prepare('SELECT id, name FROM groups WHERE teacher_id = ? ORDER BY id').all(id);
  const studentCount = db.prepare(
    `SELECT COUNT(*) c FROM students s JOIN groups g ON g.id = s.group_id
     WHERE g.teacher_id = ? AND s.active = 1`
  ).get(id).c;
  return { ...t, groups, group_count: groups.length, student_count: studentCount };
}

function assignGroupsToTeacher(teacherId, teacherName, groupIds) {
  const ids = groupIds.map(Number).filter(Number.isInteger);
  db.prepare('BEGIN').run();
  try {
    if (ids.length) {
      const ph = ids.map(() => '?').join(',');
      db.prepare(`UPDATE groups SET teacher_id = NULL WHERE teacher_id = ? AND id NOT IN (${ph})`).run(teacherId, ...ids);
      const up = db.prepare('UPDATE groups SET teacher_id = ?, teacher = ? WHERE id = ?');
      for (const id of ids) up.run(teacherId, teacherName, id);
    } else {
      db.prepare('UPDATE groups SET teacher_id = NULL WHERE teacher_id = ?').run(teacherId);
    }
    db.prepare('COMMIT').run();
  } catch (e) {
    db.prepare('ROLLBACK').run();
    throw e;
  }
}

const routes = {
  'POST /api/auth/login': async (q, body) => {
    const { username, password } = body || {};
    if (!username || !password) throw Object.assign(new Error('اكتب اسم المستخدم وكلمة السر'), { status: 400 });
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
    const hash = user ? crypto.scryptSync(String(password), user.salt, 64).toString('hex') : null;
    const ok = user && hash.length === user.pass_hash.length &&
      crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(user.pass_hash));
    if (!ok) throw Object.assign(new Error('اسم المستخدم أو كلمة السر غلط'), { status: 401 });
    const token = createSession(user.id);
    return { user: { username: user.username, display_name: user.display_name }, token };
  },

  'POST /api/auth/logout': async (q, body, params, req) => {
    const sid = parseCookies(req).sid;
    if (sid) db.prepare('DELETE FROM sessions WHERE token = ?').run(sid);
    return { ok: true };
  },

  'GET /api/auth/me': (q, body, params, req) => {
    return { user: currentUser(req), login_required: REQUIRE_LOGIN };
  },

  'GET /api/stats': () => {
    const students = db.prepare('SELECT COUNT(*) c FROM students WHERE active = 1').get().c;
    const groups = db.prepare('SELECT COUNT(*) c FROM groups').get().c;
    const nowD = new Date();
    const month = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}`;
    const revenue = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE month = ?').get(month).s;
    const today = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`;
    const att = db.prepare(
      "SELECT COUNT(*) total, SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) present FROM attendance WHERE date = ?"
    ).get(today);
    // آخر 7 أيام فيهم حضور مسجل (للرسم البياني)
    const week = db.prepare(
      "SELECT date, COUNT(*) total, SUM(status='present') present FROM attendance GROUP BY date ORDER BY date DESC LIMIT 7"
    ).all().reverse();
    // إيراد آخر 6 شهور
    const revenueByMonth = db.prepare(
      "SELECT month, SUM(amount) total FROM payments GROUP BY month ORDER BY month DESC LIMIT 6"
    ).all().reverse();
    // امتلاء المجموعات
    const occupancy = db.prepare(
      `SELECT g.id, g.name, g.capacity, COUNT(s.id) enrolled
       FROM groups g LEFT JOIN students s ON s.group_id = g.id AND s.active = 1
       GROUP BY g.id ORDER BY g.id`
    ).all();
    const latestPayments = db.prepare(
      `SELECT p.id, p.amount, p.month, p.paid_at, p.method, s.name AS student
       FROM payments p JOIN students s ON s.id = p.student_id
       ORDER BY p.paid_at DESC, p.id DESC LIMIT 8`
    ).all();
    // طلاب الشهر ده لسه مدفعوش (LEFT JOIN عشان اللي من غير مجموعة يظهروا برضه)
    const unpaidFrom = `FROM students s LEFT JOIN groups g ON g.id = s.group_id
       WHERE s.active = 1 AND NOT EXISTS (
         SELECT 1 FROM payments p WHERE p.student_id = s.id AND p.month = ?
       )`;
    const unpaidCount = db.prepare(`SELECT COUNT(*) c ${unpaidFrom}`).get(month).c;
    const unpaid = db.prepare(
      `SELECT s.id, s.name, s.parent_phone, g.name AS group_name, g.monthly_fee ${unpaidFrom} ORDER BY s.name LIMIT 12`
    ).all(month);
    return { students, groups, revenue, month, attendanceToday: att, week, revenueByMonth, occupancy, latestPayments, unpaid, unpaidCount };
  },

  'GET /api/students': (q) => {
    const search = q.get('search');
    const groupId = q.get('group_id');
    const nowD = new Date();
    const month = q.get('month') || `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}`;
    let sql = `SELECT s.*, g.name AS group_name, g.monthly_fee FROM students s LEFT JOIN groups g ON g.id = s.group_id WHERE 1=1`;
    const args = [];
    if (search) { sql += ' AND (s.name LIKE ? OR s.phone LIKE ?)'; args.push(`%${search}%`, `%${search}%`); }
    if (groupId) { sql += ' AND s.group_id = ?'; args.push(Number(groupId)); }
    if (q.get('unpaid') === '1') {
      // فلتر لسه ما دفعوش: طلاب نشطين مفيش ليهم أي دفعة في الشهر ده
      sql += ` AND s.active = 1 AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.student_id = s.id AND p.month = ?)`;
      args.push(month);
    }
    sql += ' ORDER BY s.id DESC';
    return db.prepare(sql).all(...args);
  },

  'POST /api/students': async (q, body) => {
    const { name, phone, parent_phone, school, group_id } = body;
    if (!name || !name.trim()) throw Object.assign(new Error('اسم الطالب مطلوب'), { status: 400 });
    const r = db.prepare(
      'INSERT INTO students (name, phone, parent_phone, school, group_id) VALUES (?,?,?,?,?)'
    ).run(name.trim(), phone || null, parent_phone || null, school || null, group_id || null);
    return db.prepare('SELECT * FROM students WHERE id = ?').get(r.lastInsertRowid);
  },

  // إعدادات المنصة (الاسم والوصف اللي بيظهروا في القايمة الجانبية وصفحة الدخول)
  'GET /api/settings': () => {
    const rows = db.prepare('SELECT key, value FROM settings').all();
    return Object.fromEntries(rows.map(r => [r.key, r.value]));
  },

  'PUT /api/settings': async (q, body) => {
    const allowed = ['platform_name', 'platform_tagline'];
    const up = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    let changed = 0;
    for (const k of allowed) {
      if (body[k] === undefined) continue;
      const v = String(body[k]).trim().slice(0, 60);
      if (!v) throw Object.assign(new Error('القيمة مش ممكن تبقى فاضية'), { status: 400 });
      up.run(k, v);
      changed++;
    }
    if (!changed) throw Object.assign(new Error('مفيش إعدادات اتبعتت'), { status: 400 });
    const rows = db.prepare('SELECT key, value FROM settings').all();
    return Object.fromEntries(rows.map(r => [r.key, r.value]));
  },

  'GET /api/groups': () => db.prepare(
    `SELECT g.*, COUNT(s.id) enrolled,
            ROUND(100.0 * COUNT(s.id) / g.capacity) AS fill_pct
     FROM groups g LEFT JOIN students s ON s.group_id = g.id AND s.active = 1
     GROUP BY g.id ORDER BY g.id`
  ).all(),

  'POST /api/groups': async (q, body) => {
    const { name, subject, teacher, grade_level, days, time, monthly_fee, capacity } = body;
    if (!name || !subject || !teacher) throw Object.assign(new Error('الاسم والمادة والمدرس مطلوبين'), { status: 400 });
    const r = db.prepare(
      'INSERT INTO groups (name, subject, teacher, grade_level, days, time, monthly_fee, capacity) VALUES (?,?,?,?,?,?,?,?)'
    ).run(name, subject, teacher, grade_level || '', days || '', time || '', Number(monthly_fee) || 0, Number(capacity) || 30);
    return db.prepare('SELECT * FROM groups WHERE id = ?').get(r.lastInsertRowid);
  },

  'GET /api/attendance': (q) => {
    const groupId = Number(q.get('group_id'));
    const date = q.get('date') || new Date().toISOString().slice(0, 10);
    if (!groupId) throw Object.assign(new Error('group_id مطلوب'), { status: 400 });
    const roster = db.prepare(
      `SELECT s.id, s.name,
              (SELECT status FROM attendance a WHERE a.student_id = s.id AND a.date = ?) AS status
       FROM students s WHERE s.group_id = ? AND s.active = 1 ORDER BY s.name`
    ).all(date, groupId);
    const dates = db.prepare(
      'SELECT DISTINCT date FROM attendance WHERE group_id = ? ORDER BY date DESC LIMIT 20'
    ).all(groupId).map(r => r.date);
    return { date, roster, dates };
  },

  'POST /api/attendance': async (q, body) => {
    const { group_id, date, records } = body;
    if (!group_id || !date || !Array.isArray(records)) throw Object.assign(new Error('بيانات ناقصة'), { status: 400 });
    const up = db.prepare(
      `INSERT INTO attendance (student_id, group_id, date, status) VALUES (?,?,?,?)
       ON CONFLICT (student_id, date) DO UPDATE SET status = excluded.status`
    );
    const tx = db.prepare('BEGIN');
    tx.run();
    try {
      for (const r of records) up.run(r.student_id, group_id, date, r.status);
      db.prepare('COMMIT').run();
    } catch (e) {
      db.prepare('ROLLBACK').run();
      throw e;
    }
    return { saved: records.length, date };
  },

  'GET /api/payments': (q) => {
    const month = q.get('month');
    let sql = `SELECT p.*, s.name AS student, g.name AS group_name
               FROM payments p JOIN students s ON s.id = p.student_id
               LEFT JOIN groups g ON g.id = s.group_id`;
    const args = [];
    if (month) { sql += ' WHERE p.month = ?'; args.push(month); }
    sql += ' ORDER BY p.paid_at DESC, p.id DESC LIMIT 200';
    const rows = db.prepare(sql).all(...args);
    const months = db.prepare('SELECT DISTINCT month FROM payments ORDER BY month DESC').all().map(r => r.month);
    return { rows, months };
  },

  'POST /api/payments': async (q, body) => {
    const { student_id, amount, month, method, notes } = body;
    if (!student_id || !amount || !month) throw Object.assign(new Error('الطالب والمبلغ والشهر مطلوبين'), { status: 400 });
    const r = db.prepare(
      'INSERT INTO payments (student_id, amount, month, method, notes) VALUES (?,?,?,?,?)'
    ).run(student_id, Number(amount), month, method || 'كاش', notes || null);
    return db.prepare('SELECT * FROM payments WHERE id = ?').get(r.lastInsertRowid);
  },

  'GET /api/exams': (q) => {
    const groupId = q.get('group_id');
    let sql = `SELECT e.*, g.name AS group_name,
                      (SELECT COUNT(*) FROM grades gr WHERE gr.exam_id = e.id) graded,
                      (SELECT ROUND(AVG(gr.score),1) FROM grades gr WHERE gr.exam_id = e.id) avg_score
               FROM exams e JOIN groups g ON g.id = e.group_id`;
    const args = [];
    if (groupId) { sql += ' WHERE e.group_id = ?'; args.push(Number(groupId)); }
    sql += ' ORDER BY e.date DESC';
    return db.prepare(sql).all(...args);
  },

  'POST /api/exams': async (q, body) => {
    const { group_id, title, date, max_score } = body;
    if (!group_id || !title || !date) throw Object.assign(new Error('المجموعة والعنوان والتاريخ مطلوبين'), { status: 400 });
    const r = db.prepare(
      'INSERT INTO exams (group_id, title, date, max_score) VALUES (?,?,?,?)'
    ).run(group_id, title, date, Number(max_score) || 100);
    return db.prepare('SELECT * FROM exams WHERE id = ?').get(r.lastInsertRowid);
  },

  'GET /api/exams/:id/grades': (q, body, params) => {
    const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(params.id);
    if (!exam) throw Object.assign(new Error('الامتحان مش موجود'), { status: 404 });
    const roster = db.prepare(
      `SELECT s.id, s.name, (SELECT score FROM grades g WHERE g.exam_id = ? AND g.student_id = s.id) AS score
       FROM students s WHERE s.group_id = ? AND s.active = 1 ORDER BY s.name`
    ).all(exam.id, exam.group_id);
    return { exam, roster };
  },

  'POST /api/exams/:id/grades': async (q, body, params) => {
    const { records } = body;
    if (!Array.isArray(records)) throw Object.assign(new Error('بيانات ناقصة'), { status: 400 });
    const up = db.prepare(
      `INSERT INTO grades (exam_id, student_id, score) VALUES (?,?,?)
       ON CONFLICT (exam_id, student_id) DO UPDATE SET score = excluded.score`
    );
    db.prepare('BEGIN').run();
    try {
      for (const r of records) up.run(params.id, r.student_id, Number(r.score));
      db.prepare('COMMIT').run();
    } catch (e) {
      db.prepare('ROLLBACK').run();
      throw e;
    }
    return { saved: records.length };
  },

  'GET /api/teachers': () => {
    return db.prepare('SELECT id FROM teachers ORDER BY id').all()
      .map(r => teacherWithGroups(r.id));
  },

  'POST /api/teachers': async (q, body) => {
    const { name, phone, subject, group_ids } = body;
    if (!name || !name.trim()) throw Object.assign(new Error('اسم المدرس مطلوب'), { status: 400 });
    const r = db.prepare('INSERT INTO teachers (name, phone, subject) VALUES (?,?,?)')
      .run(name.trim(), phone || null, subject || null);
    if (Array.isArray(group_ids)) assignGroupsToTeacher(r.lastInsertRowid, name.trim(), group_ids);
    return teacherWithGroups(r.lastInsertRowid);
  },

  'PUT /api/teachers/:id': async (q, body, params) => {
    const t = db.prepare('SELECT * FROM teachers WHERE id = ?').get(params.id);
    if (!t) throw Object.assign(new Error('المدرس مش موجود'), { status: 404 });
    const { name, phone, subject, group_ids } = body;
    const newName = name && name.trim() ? name.trim() : t.name;
    db.prepare('UPDATE teachers SET name = ?, phone = ?, subject = ? WHERE id = ?')
      .run(newName, phone !== undefined ? phone : t.phone, subject !== undefined ? subject : t.subject, t.id);
    // تحديث اسم المدرس المعروض في المجموعات المرتبطة بيه
    db.prepare('UPDATE groups SET teacher = ? WHERE teacher_id = ?').run(newName, t.id);
    if (Array.isArray(group_ids)) assignGroupsToTeacher(t.id, newName, group_ids);
    return teacherWithGroups(t.id);
  },

  'DELETE /api/teachers/:id': (q, body, params) => {
    const t = db.prepare('SELECT * FROM teachers WHERE id = ?').get(params.id);
    if (!t) throw Object.assign(new Error('المدرس مش موجود'), { status: 404 });
    db.prepare('UPDATE groups SET teacher_id = NULL WHERE teacher_id = ?').run(t.id);
    db.prepare('DELETE FROM teachers WHERE id = ?').run(t.id);
    return { ok: true, deleted: t.name };
  },
};

// مطابقة المسارات اللي فيها باراميترز زي /api/exams/5/grades
function matchRoute(method, pathname) {
  const direct = routes[`${method} ${pathname}`];
  if (direct) return { handler: direct, params: {} };
  for (const key of Object.keys(routes)) {
    const [m, pattern] = key.split(' ');
    if (m !== method || !pattern.includes(':')) continue;
    const pSeg = pattern.split('/');
    const aSeg = pathname.split('/');
    if (pSeg.length !== aSeg.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < pSeg.length; i++) {
      if (pSeg[i].startsWith(':')) params[pSeg[i].slice(1)] = aSeg[i];
      else if (pSeg[i] !== aSeg[i]) { ok = false; break; }
    }
    if (ok) return { handler: routes[key], params };
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // منع أرشفة الموقع في محركات البحث
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (url.pathname === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('User-agent: *\nDisallow: /\n');
  }

  if (url.pathname.startsWith('/api/')) {
    const matched = matchRoute(req.method, url.pathname);
    if (!matched) return send(res, 404, { error: 'المسار مش موجود' });
    const routeKey = `${req.method} ${url.pathname}`;
    // تسجيل الدخول وقراءة الإعدادات (اسم المنصة على صفحة الدخول) مسموح بيهم من غير جلسة
    const publicApi = routeKey === 'POST /api/auth/login' || routeKey === 'GET /api/settings';
    if (!publicApi && !currentUser(req)) {
      return send(res, 401, { error: 'محتاج تسجل الدخول الأول' });
    }
    try {
      const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : {};
      const result = await matched.handler(url.searchParams, body, matched.params, req);
      const headers = {};
      if (routeKey === 'POST /api/auth/login' && result && result.token) {
        headers['Set-Cookie'] = `sid=${result.token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`;
        delete result.token;
      } else if (routeKey === 'POST /api/auth/logout') {
        headers['Set-Cookie'] = 'sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0';
      }
      return send(res, 200, result, headers);
    } catch (e) {
      return send(res, e.status || 500, { error: e.message });
    }
  }

  // صفحات HTML محمية: غير المسجل يتحوّل لصفحة الدخول
  const isLoginPage = url.pathname === '/login.html';
  const isHtmlPage = url.pathname === '/' || url.pathname.endsWith('.html');
  if (isHtmlPage && !isLoginPage && !currentUser(req)) {
    res.writeHead(302, { Location: '/login.html' });
    return res.end();
  }

  // ملفات ثابتة
  let filePath = path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      // SPA fallback
      fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) => {
        if (e2) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(html);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`نظام إدارة السنتر شغال على http://localhost:${PORT}`);
});
