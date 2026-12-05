-- Remove previously persisted dynamic Home Assistant Ingress URLs from base_url.
-- Only rows containing the rotating ingress path segment are removed; legitimate
-- operator-configured URLs are preserved.
DELETE FROM settings
WHERE key = 'base_url'
  AND value LIKE '%/api/hassio_ingress/%';
