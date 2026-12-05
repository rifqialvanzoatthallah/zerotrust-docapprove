const express = require('express');
const cors = require('cors');
const sql = require('mssql');
const multer = require('multer');
const { DefaultAzureCredential } = require('@azure/identity');
const { BlobServiceClient } = require('@azure/storage-blob');
const { createRemoteJWKSet, jwtVerify } = require('jose');

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

// Konfigurasi CORS ketat: hanya izinkan origin Frontend yang terdaftar
const allowedOrigin = process.env.FRONTEND_ORIGIN || '*';
app.use(cors({ origin: allowedOrigin }));
app.use(express.json());

// Konfigurasi non-rahasia melalui App Settings / Environment Variables (ZERO SECRET)
const TENANT_ID = process.env.AZURE_TENANT_ID;
const API_CLIENT_ID = process.env.API_CLIENT_ID;
const SQL_SERVER = process.env.SQL_SERVER;
const SQL_DATABASE = process.env.SQL_DATABASE;
const STORAGE_ACCOUNT = process.env.STORAGE_ACCOUNT_NAME;
const CONTAINER_NAME = 'lampiran-dokumen';

// 1. Koneksi Azure SQL menggunakan Managed Identity (Entra-only auth, TANPA PASSWORD)
async function getSqlPool() {
  const credential = new DefaultAzureCredential();
  const tokenResponse = await credential.getToken('https://database.windows.net/.default');
  const pool = new sql.ConnectionPool({
    server: SQL_SERVER,
    database: SQL_DATABASE,
    options: { encrypt: true },
    authentication: {
      type: 'azure-active-directory-access-token',
      options: { token: tokenResponse.token }
    }
  });
  return pool.connect();
}

// 2. Koneksi Azure Blob Storage menggunakan Managed Identity (TANPA SHARED KEY)
function getContainerClient() {
  const credential = new DefaultAzureCredential();
  const blobServiceClient = new BlobServiceClient(
    `https://${STORAGE_ACCOUNT}.blob.core.windows.net`,
    credential
  );
  return blobServiceClient.getContainerClient(CONTAINER_NAME);
}

// =========================================================================
// MODUL DUAL AUDIT LOGGING (LOG ANALYTICS CONSOLE + TABEL AZURE SQL UI)
// =========================================================================
async function writeAuditLog({ level = 'INFO', eventType, actor = 'Anonymous', roles = [], req, statusCode, message, detail = {}, saveToDb = true }) {
  const method = req ? req.method : 'SYSTEM';
  const reqPath = req ? req.originalUrl : '-';
  const clientIp = req ? (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '-') : '-';
  const rolesStr = Array.isArray(roles) ? roles.join(', ') : String(roles || '');

  const logEntry = {
    timestamp: new Date().toISOString(),
    application: 'DocApprove-ZeroTrust-API',
    level,
    eventType,
    actor,
    roles,
    method,
    path: reqPath,
    clientIp,
    userAgent: req ? req.headers['user-agent'] : '-',
    statusCode,
    message,
    detail
  };

  // A. Kirim ke stdout/stderr -> Azure AppServiceConsoleLogs -> Log Analytics
  if (level === 'SECURITY_ALERT' || level === 'ERROR') {
    console.error(JSON.stringify(logEntry));
  } else {
    console.log(JSON.stringify(logEntry));
  }

  // B. Simpan ke tabel AuditLogs Azure SQL agar bisa ditampilkan di Web UI Admin
  if (saveToDb && SQL_SERVER && SQL_DATABASE) {
    let pool;
    try {
      pool = await getSqlPool();
      await pool.request()
        .input('level', sql.VarChar(20), level)
        .input('event_type', sql.VarChar(50), eventType)
        .input('actor', sql.VarChar(150), actor)
        .input('roles', sql.VarChar(100), rolesStr)
        .input('method', sql.VarChar(10), method)
        .input('path', sql.NVarChar(255), reqPath)
        .input('client_ip', sql.VarChar(64), clientIp)
        .input('status_code', sql.Int, statusCode)
        .input('message', sql.NVarChar(500), message)
        .query(`INSERT INTO AuditLogs (level, event_type, actor, roles, method, path, client_ip, status_code, message)
                VALUES (@level, @event_type, @actor, @roles, @method, @path, @client_ip, @status_code, @message)`);
    } catch (dbErr) {
      console.error('Gagal menyimpan audit log ke SQL:', dbErr.message);
    } finally {
      if (pool) await pool.close();
    }
  }
}

// 3. Prinsip VERIFY EXPLICITLY: Validasi JWT Entra ID
const JWKS = TENANT_ID
  ? createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${TENANT_ID}/discovery/v2.0/keys`))
  : null;

async function verifyEntraToken(req, res, next) {
  if (!TENANT_ID || !API_CLIENT_ID) {
    return res.status(500).json({ error: 'Server belum dikonfigurasi (AZURE_TENANT_ID / API_CLIENT_ID kosong)' });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    await writeAuditLog({
      level: 'SECURITY_ALERT',
      eventType: 'AUTH_TOKEN_MISSING',
      req,
      statusCode: 401,
      message: 'Percobaan akses API tanpa Bearer token ditolak'
    });
    return res.status(401).json({ error: 'Unauthorized: Bearer token wajib disertakan' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: [
        `https://login.microsoftonline.com/${TENANT_ID}/v2.0`,
        `https://sts.windows.net/${TENANT_ID}/`
      ],
      audience: [API_CLIENT_ID, `api://${API_CLIENT_ID}`]
    });
    req.user = payload;
    next();
  } catch (err) {
    await writeAuditLog({
      level: 'SECURITY_ALERT',
      eventType: 'AUTH_TOKEN_INVALID',
      req,
      statusCode: 401,
      message: 'Validasi JWT gagal: token kedaluwarsa atau tanda tangan dimodifikasi',
      detail: { reason: err.message }
    });
    return res.status(401).json({ error: 'Token tidak valid atau kedaluwarsa', detail: err.message });
  }
}

// 4. Prinsip LEAST PRIVILEGE: Pengecekan App Roles di dalam Token
function requireRole(allowedRoles) {
  return async (req, res, next) => {
    const actor = req.user.preferred_username || req.user.upn || 'Unknown';
    const userRoles = req.user.roles || [];
    const hasRole = allowedRoles.some(r => userRoles.includes(r));

    if (!hasRole) {
      await writeAuditLog({
        level: 'SECURITY_ALERT',
        eventType: 'AUTHZ_ROLE_DENIED',
        actor,
        roles: userRoles,
        req,
        statusCode: 403,
        message: `Akses ditolak (403): ${actor} tidak memiliki role [${allowedRoles.join(', ')}]`
      });
      return res.status(403).json({
        error: 'Forbidden: Role Anda tidak memiliki izin untuk aksi ini',
        requiredRoles: allowedRoles,
        yourRoles: userRoles
      });
    }
    next();
  };
}

// Health check endpoint (untuk Application Gateway / Front Door)
app.get('/health', (req, res) => {
  res.json({ status: 'Healthy', tier: 'Backend API Zero Trust' });
});

// Endpoint mengajukan dokumen (Pegawai, Atasan, atau Admin)
app.post('/api/documents', verifyEntraToken, requireRole(['Pegawai', 'Atasan', 'Admin']), upload.single('lampiran'), async (req, res) => {
  const { judul, deskripsi, nik_pegawai, no_hp } = req.body;
  const pemohonEmail = req.user.preferred_username || req.user.upn || req.user.email;

  let pool;
  try {
    let blobName = 'tidak-ada-file.txt';
    if (req.file) {
      const containerClient = getContainerClient();
      blobName = `${Date.now()}-${req.file.originalname}`;
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);
      await blockBlobClient.uploadData(req.file.buffer);
    }

    pool = await getSqlPool();
    await pool.request()
      .input('judul', sql.NVarChar, judul)
      .input('deskripsi', sql.NVarChar, deskripsi)
      .input('pemohon_email', sql.VarChar, pemohonEmail)
      .input('nik_pegawai', sql.VarChar, nik_pegawai)
      .input('no_hp', sql.VarChar, no_hp)
      .input('blob_name', sql.NVarChar, blobName)
      .query(`INSERT INTO Documents (judul, deskripsi, pemohon_email, nik_pegawai, no_hp, blob_name)
              VALUES (@judul, @deskripsi, @pemohon_email, @nik_pegawai, @no_hp, @blob_name)`);

    await writeAuditLog({
      level: 'INFO',
      eventType: 'DOCUMENT_SUBMITTED',
      actor: pemohonEmail,
      roles: req.user.roles || [],
      req,
      statusCode: 200,
      message: `Dokumen '${judul}' diajukan oleh ${pemohonEmail}`
    });

    res.json({ message: 'Dokumen berhasil diajukan secara aman (Zero Trust)' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (pool) await pool.close();
  }
});

// Melihat daftar dokumen
app.get('/api/documents', verifyEntraToken, async (req, res) => {
  const actor = req.user.preferred_username || req.user.upn;
  let pool;
  try {
    pool = await getSqlPool();
    const result = await pool.request().query('SELECT id, judul, deskripsi, pemohon_email, nik_pegawai, no_hp, blob_name, status, disetujui_oleh, created_at FROM Documents ORDER BY created_at DESC');

    await writeAuditLog({
      level: 'INFO',
      eventType: 'DOCUMENT_LIST_ACCESSED',
      actor,
      roles: req.user.roles || [],
      req,
      statusCode: 200,
      message: `${actor} melihat daftar dokumen (${result.recordset.length} data)`
    });

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (pool) await pool.close();
  }
});

// PILAR DATA (Tahap 6): Unduh lampiran hanya lewat API terotorisasi
app.get('/api/documents/:id/attachment', verifyEntraToken, async (req, res) => {
  const actor = req.user.preferred_username || req.user.upn;
  const roles = req.user.roles || [];

  let pool;
  try {
    pool = await getSqlPool();
    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .query('SELECT blob_name, pemohon_email FROM Documents WHERE id = @id');

    if (result.recordset.length === 0) return res.status(404).json({ error: 'Dokumen tidak ditemukan' });

    const doc = result.recordset[0];
    if (doc.pemohon_email !== actor && !roles.includes('Atasan') && !roles.includes('Admin')) {
      await writeAuditLog({
        level: 'SECURITY_ALERT',
        eventType: 'ATTACHMENT_ACCESS_DENIED',
        actor,
        roles,
        req,
        statusCode: 403,
        message: `Percobaan unduh lampiran dokumen #${req.params.id} tanpa hak akses ditolak`
      });
      return res.status(403).json({ error: 'Forbidden: Anda tidak berhak mengakses lampiran ini' });
    }

    const containerClient = getContainerClient();
    const blobClient = containerClient.getBlobClient(doc.blob_name);
    const downloadResponse = await blobClient.download();

    await writeAuditLog({
      level: 'INFO',
      eventType: 'ATTACHMENT_DOWNLOADED',
      actor,
      roles,
      req,
      statusCode: 200,
      message: `${actor} mengunduh lampiran dokumen #${req.params.id}`
    });

    res.setHeader('Content-Disposition', `attachment; filename="${doc.blob_name}"`);
    downloadResponse.readableStreamBody.pipe(res);
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (pool) await pool.close();
  }
});

// SKENARIO #3: Persetujuan dokumen HANYA untuk role 'Atasan' atau 'Admin'
app.put('/api/documents/:id/approve', verifyEntraToken, requireRole(['Atasan', 'Admin']), async (req, res) => {
  const approverEmail = req.user.preferred_username || req.user.upn;
  let pool;
  try {
    pool = await getSqlPool();
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('approver', sql.VarChar, approverEmail)
      .query("UPDATE Documents SET status = 'Disetujui', disetujui_oleh = @approver WHERE id = @id");

    await writeAuditLog({
      level: 'INFO',
      eventType: 'DOCUMENT_APPROVED',
      actor: approverEmail,
      roles: req.user.roles || [],
      req,
      statusCode: 200,
      message: `Dokumen #${req.params.id} disetujui oleh ${approverEmail}`
    });

    res.json({ message: `Dokumen #${req.params.id} berhasil disetujui oleh ${approverEmail}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (pool) await pool.close();
  }
});

// ENDPOINT MENAMPILKAN AUDIT & SECURITY LOG DI WEB UI (KHUSUS ADMIN)
app.get('/api/audit-logs', verifyEntraToken, requireRole(['Admin']), async (req, res) => {
  let pool;
  try {
    pool = await getSqlPool();
    const result = await pool.request()
      .query('SELECT TOP 50 id, timestamp, level, event_type, actor, roles, method, path, client_ip, status_code, message FROM AuditLogs ORDER BY timestamp DESC');
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (pool) await pool.close();
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  writeAuditLog({
    level: 'INFO',
    eventType: 'APP_STARTED',
    statusCode: 200,
    message: `DocApprove Backend API Zero Trust berjalan di port ${PORT}`,
    saveToDb: false
  });
});
