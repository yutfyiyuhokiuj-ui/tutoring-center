/* app.js — الشل المشترك: الشريط الجانبي + أدوات API/مودال/توست */
'use strict';

const NAV = [
  { page: 'index',      href: 'index.html',      label: 'لوحة التحكم',        icon: 'fa-gauge-high' },
  { page: 'students',   href: 'students.html',   label: 'الطلاب',             icon: 'fa-user-graduate' },
  { page: 'groups',     href: 'groups.html',     label: 'المجموعات',          icon: 'fa-people-group' },
  { page: 'attendance', href: 'attendance.html', label: 'الحضور والغياب',     icon: 'fa-clipboard-check' },
  { page: 'fees',       href: 'fees.html',       label: 'المصاريف والتحصيل',  icon: 'fa-money-bill-wave' },
  { page: 'exams',      href: 'exams.html',      label: 'الامتحانات والدرجات', icon: 'fa-award' },
  { page: 'teachers',   href: 'teachers.html',   label: 'المدرسين',           icon: 'fa-chalkboard-user' },
  { page: 'settings',   href: 'settings.html',   label: 'الإعدادات',          icon: 'fa-gear' },
];

function renderShell(activePage) {
  const shell = document.getElementById('shell');
  shell.innerHTML = `
    <aside class="w-60 shrink-0 sticky top-0 h-screen flex flex-col gap-6 p-5 border-l border-[#2a3153] bg-gradient-to-b from-[#171b32] to-[#12162a]">
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 grid place-items-center rounded-xl text-xl font-extrabold text-white shadow-lg shadow-indigo-500/30"
             style="background:linear-gradient(135deg,#6c8cff,#8f6cff)" id="brand-logo">م</div>
        <div>
          <div class="font-extrabold text-lg" id="brand-name">منصّتي</div>
          <div class="text-xs text-[#8d94b8]" id="brand-tagline">إدارة السنتر والدروس</div>
        </div>
      </div>
      <nav class="flex flex-col gap-1">
        ${NAV.map(n => `
          <a href="${n.href}"
             class="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-semibold text-sm transition
                    ${n.page === activePage
                      ? 'text-white border border-indigo-400/40 bg-gradient-to-l from-indigo-500/25 to-violet-500/25'
                      : 'text-[#8d94b8] hover:text-white hover:bg-[#20263f]'}">
            <i class="fa-solid ${n.icon} w-5 text-center"></i>${n.label}
          </a>`).join('')}
      </nav>
      <div class="mt-auto flex flex-col gap-2">
        <button id="logout-btn"
                class="flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-semibold text-sm text-[#8d94b8] hover:text-white hover:bg-[#20263f] transition">
          <i class="fa-solid fa-right-from-bracket w-5 text-center"></i>تسجيل الخروج
        </button>
        <div class="text-center text-xs text-[#8d94b8]">نسخة 1.0 — Node + SQLite</div>
      </div>
    </aside>
    <main class="flex-1 p-8 w-full min-w-0" id="app">
      <div class="text-[#8d94b8] text-center py-10">جاري التحميل…</div>
    </main>

    <div class="modal-backdrop" id="modal" hidden>
      <div class="modal" role="dialog">
        <div class="flex items-center justify-between mb-4">
          <h3 id="modal-title" class="text-lg font-bold"></h3>
          <button id="modal-close" class="text-[#8d94b8] hover:text-white text-lg" aria-label="إغلاق">✕</button>
        </div>
        <div id="modal-body"></div>
      </div>
    </div>
    <div class="toast" id="toast" hidden></div>`;

  const modal = document.getElementById('modal');
  document.getElementById('modal-close').onclick = () => (modal.hidden = true);
  modal.onclick = e => { if (e.target === modal) modal.hidden = true; };
  document.getElementById('logout-btn').onclick = async () => {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch (e) { /* نكمل للخروج على أي حال */ }
    location.href = '/login.html';
  };
  // لو تسجيل الدخول متعطّل على النسخة الأونلاين، نخفي زرار الخروج
  fetch('/api/auth/me').then(r => r.json()).then(d => {
    if (d && d.login_required === false) {
      const btn = document.getElementById('logout-btn');
      if (btn) btn.style.display = 'none';
    }
  }).catch(() => {});

  // اسم المنصة ووصفها من الإعدادات (يتغيروا من صفحة الإعدادات)
  fetch('/api/settings').then(r => r.json()).then(st => {
    if (!st || !st.platform_name) return;
    applyBranding(st);
  }).catch(() => {});

  return document.getElementById('app');
}

/* ---------- أدوات مساعدة ---------- */
async function api(path, options = {}) {
  const res = await fetch('/api' + path, { headers: { 'Content-Type': 'application/json' }, ...options });
  if (res.status === 401) {
    location.href = '/login.html';
    throw new Error('انتهت الجلسة، سجل الدخول من جديد');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'حصل خطأ');
  return data;
}

function toast(msg, ok = true) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast ' + (ok ? 'ok' : 'err');
  t.hidden = false;
  setTimeout(() => (t.hidden = true), 2600);
}

function openModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal').hidden = false;
}
function closeModal() { document.getElementById('modal').hidden = true; }

// تحديث اسم المنصة ووصفها في الشل وعنوان الصفحة
function applyBranding(st) {
  if (!st || !st.platform_name) return;
  const name = String(st.platform_name);
  const brand = document.getElementById('brand-name');
  if (brand) brand.textContent = name;
  const tag = document.getElementById('brand-tagline');
  if (tag && st.platform_tagline) tag.textContent = String(st.platform_tagline);
  const logo = document.getElementById('brand-logo');
  if (logo && name.trim()) logo.textContent = name.trim().charAt(0);
  if (document.title.includes('·')) document.title = document.title.replace(/·.*$/, '· ' + name);
  else if (document.title.includes('منصّتي')) document.title = document.title.replace('منصّتي', name);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmtMoney = n => Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const thisMonth = () => todayISO().slice(0, 7);

function bindForm(formId, onSubmit) {
  document.getElementById(formId).onsubmit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try { await onSubmit(body); }
    catch (err) { toast(err.message, false); }
  };
}

const qs = () => new URLSearchParams(location.search);
const emptyState = txt => `<div class="text-[#8d94b8] text-center py-8 text-sm">${txt}</div>`;
