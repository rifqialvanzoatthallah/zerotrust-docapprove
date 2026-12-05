const express = require('express');
const path = require('path');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

// Menyuntikkan konfigurasi Entra ID & URL Backend API dari Environment Variables (Zero Hardcoded)
app.get('/config.js', (req, res) => {
  const config = {
    TENANT_ID: process.env.AZURE_TENANT_ID || 'ISI_TENANT_ID',
    FRONTEND_CLIENT_ID: process.env.FRONTEND_CLIENT_ID || 'ISI_FRONTEND_CLIENT_ID',
    API_CLIENT_ID: process.env.API_CLIENT_ID || 'ISI_API_CLIENT_ID',
    API_BASE_URL: process.env.API_BASE_URL || 'http://localhost:3000'
  };
  res.type('application/javascript');
  res.send(`window.APP_CONFIG = ${JSON.stringify(config)};`);
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`Frontend Web Zero Trust berjalan di port ${PORT}`));
