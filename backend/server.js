const dotenv = require('dotenv');
const connectDB = require('./config/db');
const { assertRequiredEnv } = require('./config/env');

// Load env vars before anything that reads them
dotenv.config();
assertRequiredEnv();

// Connect to database
connectDB();

const app = require('./app');

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
  const { startColdEmailEngine } = require('./utils/coldEmailScheduler');
  startColdEmailEngine();
});
