ALTER TABLE workpaper_basis_record
  ADD COLUMN dependency_hash_v2 varchar(64)
  CHECK (dependency_hash_v2 IS NULL OR dependency_hash_v2 ~ '^[0-9a-f]{64}$');
