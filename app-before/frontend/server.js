const express = require('express');
const path = require('path');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

// Menyediakan URL Backend API dari Environment Variable (atau default localhost:3000)
app.get('/config.js', (req, res) => {
  const apiBaseUrl = process.env.API_BASE_URL || 'http://localhost:3000';
  res.type('application/javascript');
  res.send(`window.APP_CONFIG = { API_BASE_URL: "${apiBaseUrl}" };`);
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`Frontend Web BEFORE berjalan di port ${PORT}`));
