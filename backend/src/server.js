const app = require('./app');

const PORT = process.env.APP_PORT;
let server;

async function startServer() {
  await app.init();

  server = app.listen(PORT, () => {
    console.log(`Backend AK Bakery is running on http://localhost:${PORT}`);
    console.log(`Health check ready at http://localhost:${PORT}/api/v1/health`);
  });
}

startServer().catch((err) => {
  console.error('STARTUP FAILED! Shutting down...', err.name, err.message);
  process.exit(1);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED REJECTION! Shutting down...');
  console.error(err.name, err.message);
  if (server) {
    server.close(() => {
      process.exit(1);
    });
  } else {
    process.exit(1);
  }
});

