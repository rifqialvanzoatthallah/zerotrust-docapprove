const API_URL = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL) || 'http://localhost:3000';
let currentUser = null;
let allDocuments = [];

(function initSession() {
  const saved = sessionStorage.getItem('docapprove_user');
  if (!saved) {
    window.location.replace('/login.html');
    return;
  }
  try {
    currentUser = JSON.parse(saved);
  } catch (e) {
    sessionStorage.removeItem('docapprove_user');
    window.location.replace('/login.html');
  }
})();

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showBanner(message, type = 'success') {
  const banner = document.getElementById('statusBanner');
  const msgEl = document.getElementById('statusMessage');
  banner.className = `banner ${type}`;
  msgEl.textContent = message;
  banner.classList.remove('hidden');
}

function hideBanner() {
  document.getElementById('statusBanner').classList.add('hidden');
}

function updateFileName() {
  const input = document.getElementById('lampiran');
  const label = document.getElementById('fileLabel');
  if (input.files && input.files[0]) {
    label.textContent = `Berkas terpilih: ${input.files[0].name}`;
  } else {
    label.textContent = 'Pilih berkas dari komputer (PDF, JPG, PNG)';
  }
}

function logout() {
  sessionStorage.removeItem('docapprove_user');
  window.location.href = '/login.html';
}

async function handleSubmitDoc(event) {
  event.preventDefault();
  if (!currentUser) {
    logout();
    return;
  }

  const btn = document.getElementById('btnSubmitDoc');
  btn.disabled = true;
  btn.textContent = 'Mengirim...';

  try {
    const formData = new FormData();
    formData.append('judul', document.getElementById('judul').value.trim());
    formData.append('deskripsi', document.getElementById('deskripsi').value.trim());
    formData.append('pemohon_email', currentUser.email);
    formData.append('nik_pegawai', document.getElementById('nik').value.trim());
    formData.append('no_hp', document.getElementById('hp').value.trim());

    const fileInput = document.getElementById('lampiran');
    if (fileInput.files[0]) {
      formData.append('lampiran', fileInput.files[0]);
    }

    const res = await fetch(`${API_URL}/api/documents`, {
      method: 'POST',
      body: formData
    });
    const data = await res.json();

    if (res.ok) {
      document.getElementById('docForm').reset(); closeDialog();
      updateFileName();
      showBanner(data.message || 'Dokumen berhasil diajukan.', 'success');
      await loadDocs();
    } else {
      showBanner(data.error || data.message || 'Gagal mengajukan dokumen.', 'error');
    }
  } catch (err) {
    showBanner(`Terjadi kesalahan saat mengirim dokumen: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Kirim Pengajuan';
  }
}

async function loadDocs() {
  const tbody = document.getElementById('docTable');
  try {
    const res = await fetch(`${API_URL}/api/documents`);
    const docs = await res.json();

    if (!Array.isArray(docs)) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Gagal memuat data dokumen.</td></tr>';
      return;
    }

    allDocuments = docs;
    document.getElementById('docCounter').textContent = `Total ${allDocuments.length} dokumen terdaftar`;
    renderTable(allDocuments);
  } catch (err) {
    document.getElementById('docCounter').textContent = 'Koneksi API terputus';
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Tidak dapat memuat daftar dokumen (${escapeHtml(err.message)}).</td></tr>`;
  }
}

function filterDocs() {
  const keyword = document.getElementById('searchInput').value.toLowerCase().trim();
  if (!keyword) {
    renderTable(allDocuments);
    return;
  }
  const filtered = allDocuments.filter(d =>
    (d.judul && d.judul.toLowerCase().includes(keyword)) ||
    (d.pemohon_email && d.pemohon_email.toLowerCase().includes(keyword)) ||
    (d.status && d.status.toLowerCase().includes(keyword))
  );
  renderTable(filtered);
}

function renderTable(docs) {
  const tbody = document.getElementById('docTable');
  if (docs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Belum ada pengajuan dokumen yang ditemukan.</td></tr>';
    return;
  }

  tbody.innerHTML = docs.map(d => {
    const isApproved = d.status && d.status.toLowerCase() === 'disetujui';
    const safeUrl = d.blob_url && /^https?:\/\//i.test(d.blob_url) ? d.blob_url : '';

    return `
      <tr>
        <td><strong>#${escapeHtml(d.id)}</strong></td>
        <td>
          <div class="doc-title">${escapeHtml(d.judul)}</div>
          <div class="doc-desc">${escapeHtml(d.deskripsi || '-')}</div>
        </td>
        <td>${escapeHtml(d.pemohon_email)}</td>
        <td>
          <span>${escapeHtml(d.nik_pegawai || '-')}</span>
          <span class="sub-text">${escapeHtml(d.no_hp || '-')}</span>
        </td>
        <td>
          ${safeUrl
            ? `<a class="link-file" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener">Buka URL Publik &#8599;</a>`
            : '<span class="muted">Tidak ada</span>'}
        </td>
        <td>
          <span class="badge ${isApproved ? 'badge-approved' : 'badge-pending'}">
            ${escapeHtml(d.status || 'Menunggu')}
          </span>
          ${d.disetujui_oleh ? `<span class="sub-text">Oleh: ${escapeHtml(d.disetujui_oleh)}</span>` : ''}
        </td>
        <td>
          <button type="button" class="btn btn-approve" onclick="approveDoc(${Number(d.id)})">
            Setujui
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

async function approveDoc(id) {
  try {
    const res = await fetch(`${API_URL}/api/documents/${id}/approve`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        approver: currentUser ? currentUser.email : 'Anonim'
      })
    });
    const data = await res.json();
    showBanner(data.message || `Dokumen #${id} telah disetujui.`, res.ok ? 'success' : 'error');
    await loadDocs();
  } catch (err) {
    showBanner(`Gagal memproses persetujuan: ${err.message}`, 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (currentUser) {
    document.getElementById('navUserName').textContent = currentUser.nama;
    document.getElementById('navUserRole').textContent = currentUser.role;
    loadDocs();
  }
});