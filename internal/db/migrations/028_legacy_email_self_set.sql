UPDATE users
SET email_self_set = 1
WHERE role = 'member' AND email_self_set = 0;
