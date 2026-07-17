-- Seed data uses stable explicit Menu IDs. PostgreSQL sequences are not
-- advanced by explicit inserts, so align the sequence before runtime creates.
SELECT setval(
  pg_get_serial_sequence('"Menu"', 'id'),
  COALESCE((SELECT MAX("id") FROM "Menu"), 1),
  EXISTS (SELECT 1 FROM "Menu")
);
