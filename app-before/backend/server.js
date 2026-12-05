const express = require("express");
const cors = require("cors");
const sql = require("mssql");
const multer = require("multer");
const { BlobServiceClient } = require("@azure/storage-blob");

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
app.use(cors()); // Mengizinkan semua origin tanpa pembatasan
app.use(express.json());

// KELEMAHAN #2: Connection string dan Storage Key tertulis langsung di konfigurasi/kode (disanitasi untuk GitHub)
const sqlConfig = {
  user: "sqladmin",
  password: "REDACTED_LEGACY_SQL_PASSWORD",
  server: "sql-docapprove-zt204.database.windows.net",
  database: "db-docapprove",
  options: { encrypt: true, trustServerCertificate: false },
};

const STORAGE_CONN_STR =
  "DefaultEndpointsProtocol=https;AccountName=stdocapprovezt204;AccountKey=REDACTED_LEGACY_STORAGE_KEY;EndpointSuffix=core.windows.net";
const CONTAINER_NAME = "lampiran-dokumen";

async function getPool() {
  const pool = new sql.ConnectionPool(sqlConfig);
  return pool.connect();
}

app.get("/", (req, res) => {
  res.json({
    status: "OK",
    service: "DocApprove Backend API (Kondisi Sebelum)",
  });
});

// KELEMAHAN #5: Login hanya memakai email & password biasa tanpa MFA / Entra ID
app.post("/api/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const pool = await getPool();
    const result = await pool
      .request()
      .input("email", sql.VarChar, email)
      .input("password", sql.VarChar, password)
      .query(
        "SELECT id, email, nama, role FROM Users WHERE email = @email AND password = @password",
      );
    await pool.close();

    if (result.recordset.length === 0) {
      return res.status(401).json({ message: "Email atau password salah" });
    }
    res.json({
      user: result.recordset[0],
      token: "dummy-insecure-token-" + result.recordset[0].role,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Mengajukan dokumen + mengunggah lampiran ke Blob Storage publik
app.post("/api/documents", upload.single("lampiran"), async (req, res) => {
  const { judul, deskripsi, pemohon_email, nik_pegawai, no_hp } = req.body;
  try {
    let blobName = "tidak-ada-file.txt";
    let blobUrl = "";

    if (req.file) {
      const blobServiceClient =
        BlobServiceClient.fromConnectionString(STORAGE_CONN_STR);
      const containerClient =
        blobServiceClient.getContainerClient(CONTAINER_NAME);
      await containerClient.createIfNotExists({ access: "blob" }); // Akses publik!
      blobName = `${Date.now()}-${req.file.originalname}`;
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);
      await blockBlobClient.uploadData(req.file.buffer);
      blobUrl = blockBlobClient.url;
    }

    const pool = await getPool();
    await pool
      .request()
      .input("judul", sql.NVarChar, judul)
      .input("deskripsi", sql.NVarChar, deskripsi)
      .input("pemohon_email", sql.VarChar, pemohon_email)
      .input("nik_pegawai", sql.VarChar, nik_pegawai)
      .input("no_hp", sql.VarChar, no_hp)
      .input("blob_name", sql.NVarChar, blobName)
      .input("blob_url", sql.NVarChar, blobUrl)
      .query(`INSERT INTO Documents (judul, deskripsi, pemohon_email, nik_pegawai, no_hp, blob_name, blob_url)
              VALUES (@judul, @deskripsi, @pemohon_email, @nik_pegawai, @no_hp, @blob_name, @blob_url)`);
    await pool.close();

    res.json({ message: "Dokumen berhasil diajukan (Mode Sebelum)", blobUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Melihat semua dokumen tanpa autentikasi
app.get("/api/documents", async (req, res) => {
  try {
    const pool = await getPool();
    const result = await pool
      .request()
      .query("SELECT * FROM Documents ORDER BY created_at DESC");
    await pool.close();
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// KELEMAHAN SKENARIO #3 & #9: Endpoint persetujuan tidak memvalidasi token/role!
app.put("/api/documents/:id/approve", async (req, res) => {
  const { id } = req.params;
  const { approver } = req.body;
  try {
    const pool = await getPool();
    await pool
      .request()
      .input("id", sql.Int, id)
      .input("approver", sql.VarChar, approver || "Tanpa Verifikasi")
      .query(
        "UPDATE Documents SET status = 'Disetujui', disetujui_oleh = @approver WHERE id = @id",
      );
    await pool.close();

    res.json({
      message: `Dokumen #${id} berhasil disetujui tanpa verifikasi role!`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
  console.log(`Backend API BEFORE berjalan di port ${PORT}`),
);