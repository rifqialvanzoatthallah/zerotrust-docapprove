const API_URL = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL) || 'http://localhost:3000';

function showLoginError(message) {
  const alertBox = document.getElementById('loginAlert');
  const alertMsg = document.getElementById('loginAlertMsg');
  alertMsg.textContent = message;
  alertBox.classList.remove('hidden');
}

async function handleLogin(event) {
  event.preventDefault();
  const btn = document.getElementById('btnLogin');
  const alertBox = document.getElementById('loginAlert');
  alertBox.classList.add('hidden');

  btn.disabled = true;
  btn.textContent = 'Memproses...';

  try {
    const res = await fetch(`${API_URL}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: document.getElementById('email').value.trim(),
        password: document.getElementById('password').value
      })
    });
    const data = await res.json();

    if (res.ok && data.user) {
      sessionStorage.setItem('docapprove_user', JSON.stringify(data.user));
      window.location.href = '/index.html';
    } else {
      showLoginError(data.message || 'Email atau kata sandi tidak sesuai.');
    }
  } catch (err) {
    showLoginError(`Gagal terhubung ke server API: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Masuk';
  }
}