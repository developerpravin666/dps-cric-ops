-- Enable required extensions for UUID generation and GiST overlap exclusion constraints
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "btree_gist";
