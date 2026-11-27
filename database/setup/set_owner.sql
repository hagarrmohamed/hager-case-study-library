-- Run ONCE in the Supabase SQL editor, after creating your own user in
-- Authentication -> Users. Replace the email with yours.
-- Only one owner can ever exist (enforced by a unique index).
insert into public.workspace_owner (user_id)
select id from auth.users where lower(email) = lower('you@example.com');

-- check: should return exactly one row with your email
select u.email from public.workspace_owner o join auth.users u on u.id = o.user_id;
