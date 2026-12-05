-- =========================================================================
-- SKEMA DATABASE DOCAPPROVE (PROYEK 7: ZERO TRUST CLOUD APPLICATION)
-- =========================================================================

-- 1. Tabel Pengguna (Digunakan pada mode "Sebelum" yang masih memakai password statis)
CREATE TABLE Users (
    id INT IDENTITY(1,1) PRIMARY KEY,
    email VARCHAR(100) NOT NULL UNIQUE,
    password VARCHAR(100) NOT NULL,
    nama VARCHAR(100) NOT NULL,
    role VARCHAR(30) NOT NULL -- 'Pegawai', 'Atasan', 'Admin'
);

INSERT INTO Users (email, password, nama, role) VALUES
('pegawai@kampus.ac.id', 'Pass1234!', 'Budi Pegawai', 'Pegawai'),
('atasan@kampus.ac.id', 'Atasan1234!', 'Siti Atasan', 'Atasan'),
('admin@kampus.ac.id', 'Admin1234!', 'Andi Admin', 'Admin');

-- 2. Tabel Pengajuan Dokumen
CREATE TABLE Documents (
    id INT IDENTITY(1,1) PRIMARY KEY,
    judul NVARCHAR(200) NOT NULL,
    deskripsi NVARCHAR(MAX),
    pemohon_email VARCHAR(100) NOT NULL,
    nik_pegawai VARCHAR(20) NOT NULL,
    no_hp VARCHAR(20) NOT NULL,
    blob_name NVARCHAR(255) NOT NULL,
    blob_url NVARCHAR(500) NULL,
    status VARCHAR(30) DEFAULT 'Menunggu Persetujuan',
    disetujui_oleh VARCHAR(100) NULL,
    created_at DATETIME2 DEFAULT SYSUTCDATETIME()
);

-- 3. Tabel Audit & Security Log (Menampilkan log keamanan & aktivitas di Web UI Admin)
CREATE TABLE AuditLogs (
    id INT IDENTITY(1,1) PRIMARY KEY,
    timestamp DATETIME2 DEFAULT SYSUTCDATETIME(),
    level VARCHAR(20) NOT NULL,          -- INFO, WARN, SECURITY_ALERT
    event_type VARCHAR(50) NOT NULL,     -- AUTH_TOKEN_INVALID, AUTHZ_ROLE_DENIED, dll.
    actor VARCHAR(150) NOT NULL,
    roles VARCHAR(100) NULL,
    method VARCHAR(10) NOT NULL,
    path NVARCHAR(255) NOT NULL,
    client_ip VARCHAR(64) NULL,
    status_code INT NOT NULL,
    message NVARCHAR(500) NOT NULL
);

-- =========================================================================
-- JALANKAN PERINTAH DI BAWAH INI PADA TAHAP 4 & TAHAP 6 (SETELAH MANAGED IDENTITY AKTIF)
-- =========================================================================

-- A. Beri akses Managed Identity App Service API ke Azure SQL tanpa password:
-- Ganti [app-docapprove-api] dengan nama App Service Backend API Anda
-- CREATE USER [app-docapprove-api] FROM EXTERNAL PROVIDER;
-- ALTER ROLE db_datareader ADD MEMBER [app-docapprove-api];
-- ALTER ROLE db_datawriter ADD MEMBER [app-docapprove-api];

-- B. Terapkan Dynamic Data Masking (DDM) pada kolom rahasia (Tahap 6 - Pilar Data):
-- ALTER TABLE Documents ALTER COLUMN nik_pegawai ADD MASKED WITH (FUNCTION = 'partial(2, "XXXXXXXXXX", 2)');
-- ALTER TABLE Documents ALTER COLUMN no_hp ADD MASKED WITH (FUNCTION = 'partial(3, "XXXXXX", 2)');
