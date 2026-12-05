# DocApprove — Proyek 7: Zero Trust Cloud Application (Separated Frontend & Backend)

Aplikasi 3-tier **Pengajuan dan Persetujuan Dokumen** dengan pemisahan eksplisit antara folder **Frontend (`frontend/`)** dan **Backend API (`backend/`)** untuk mendukung arsitektur mikrosegmentasi jaringan Zero Trust (`snet-frontend`, `snet-api`, `snet-data`).

## Struktur Folder
```text
zerotrust-docapprove/
├── database/
│   └── schema.sql                   # Skema database Users, Documents, AuditLogs, DDM, & Managed Identity
├── app-before/                      # Kondisi "Sebelum" (Baseline sengaja lemah - Tahap 1)
│   ├── frontend/                    # Web UI awal (port 8080)
│   │   ├── package.json
│   │   ├── server.js
│   │   └── public/index.html
│   └── backend/                     # REST API awal (port 3000, secret hardcoded, tanpa validasi token)
│       ├── package.json
│       └── server.js
├── app-after/                       # Kondisi "Sesudah" (Arsitektur Zero Trust - Tahap 3 s/d 8)
│   ├── frontend/                    # Web UI Zero Trust (snet-frontend, Entra ID OIDC + MFA)
│   │   ├── .env.example
│   │   ├── package.json
│   │   ├── server.js
│   │   └── public/index.html
│   └── backend/                     # REST API Zero Trust (snet-api, JWT Verify, RBAC, Managed Identity, Audit Log)
│       ├── .env.example
│       ├── package.json
│       └── server.js
└── .github/workflows/
    ├── deploy-frontend.yml          # Pipeline CI/CD OIDC untuk Frontend
    └── deploy-backend.yml           # Pipeline CI/CD OIDC untuk Backend API
```

## Konfigurasi Environment Variables (Azure App Settings)

### A. App Service Backend API (`app-after/backend`)
Tambahkan variabel berikut di menu **Settings -> Environment variables** (Zero Secret):
- `AZURE_TENANT_ID` : Tenant ID direktori lab Microsoft Entra ID Anda
- `API_CLIENT_ID` : Application (client) ID dari App Registration `docapprove-api`
- `SQL_SERVER` : FQDN Azure SQL Server (contoh: `sql-docapprove-zt.database.windows.net`)
- `SQL_DATABASE` : Nama database (`db-docapprove`)
- `STORAGE_ACCOUNT_NAME` : Nama Azure Storage Account (contoh: `stdocapprovezt`)
- `FRONTEND_ORIGIN` : URL Frontend Anda (contoh: `https://app-docapprove-web.azurewebsites.net`)

### B. App Service Frontend Web (`app-after/frontend`)
Tambahkan variabel berikut di menu **Settings -> Environment variables**:
- `AZURE_TENANT_ID` : Tenant ID direktori lab Microsoft Entra ID Anda
- `FRONTEND_CLIENT_ID` : Application (client) ID dari App Registration `docapprove-web`
- `API_CLIENT_ID` : Application (client) ID dari App Registration `docapprove-api`
- `API_BASE_URL` : URL Backend API (contoh: `https://app-docapprove-api.azurewebsites.net` atau URL Application Gateway)
