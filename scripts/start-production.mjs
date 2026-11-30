// AI modified: production never implicitly consumes a developer's .env file.
process.env.NODE_ENV = 'production';
await import('../dist/main.js');
