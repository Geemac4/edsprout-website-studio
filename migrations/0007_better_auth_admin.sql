-- Better Auth Admin plugin fields. The platform operator gate and
-- create-only access role are enforced in application code.
ALTER TABLE auth_users ADD COLUMN role TEXT;
ALTER TABLE auth_users ADD COLUMN banned INTEGER;
ALTER TABLE auth_users ADD COLUMN banReason TEXT;
ALTER TABLE auth_users ADD COLUMN banExpires DATE;
ALTER TABLE auth_sessions ADD COLUMN impersonatedBy TEXT;
