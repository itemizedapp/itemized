ALTER TABLE notification_preferences ADD COLUMN expiration_digest_time TEXT NOT NULL DEFAULT '08:30';
ALTER TABLE notification_preferences ADD COLUMN shopping_list_digest_time TEXT NOT NULL DEFAULT '08:30';
ALTER TABLE notification_preferences ADD COLUMN expiration_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]';
ALTER TABLE notification_preferences ADD COLUMN shopping_list_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]';

UPDATE notification_preferences
SET expiration_digest_time = digest_time,
    shopping_list_digest_time = digest_time;

ALTER TABLE notification_preferences DROP COLUMN digest_time;
