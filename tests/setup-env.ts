// Point DB-backed tests at the test database.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/balluptop_test";
process.env.EMAIL_TRANSPORT = "memory";
(process.env as Record<string, string>).NODE_ENV = "test";
