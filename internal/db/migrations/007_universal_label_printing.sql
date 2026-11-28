-- Recreate printers table with expanded driver CHECK constraint and physical media columns.
CREATE TABLE printers_new (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    driver TEXT NOT NULL DEFAULT 'ipp_zpl' CHECK (driver IN ('ipp_zpl', 'raw_tcp_zpl', 'ipp_pdf', 'brother_ql_tcp', 'tspl_tcp', 'browser_pdf')),
    endpoint TEXT NOT NULL DEFAULT '',
    printer_model TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    label_width_mm REAL NOT NULL DEFAULT 57.15,
    label_height_mm REAL NOT NULL DEFAULT 31.75,
    dpi INTEGER NOT NULL DEFAULT 300,
    media_type TEXT NOT NULL DEFAULT 'die_cut' CHECK (media_type IN ('die_cut', 'continuous')),
    auto_detect_media INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

INSERT INTO printers_new (
    id, name, description, driver, endpoint, printer_model, enabled,
    label_width_mm, label_height_mm, dpi, media_type, auto_detect_media,
    created_at, updated_at
)
SELECT
    id, name, description, driver, endpoint, printer_model, enabled,
    57.15,
    31.75,
    CASE WHEN driver = 'raw_tcp_zpl' THEN 203 ELSE 300 END,
    'die_cut',
    CASE WHEN driver = 'ipp_zpl' THEN 1 ELSE 0 END,
    created_at, updated_at
FROM printers;

DROP TABLE printers;
ALTER TABLE printers_new RENAME TO printers;

-- Clear legacy raw ZPL overrides; structured JSON overrides start with '{'.
DELETE FROM label_templates WHERE substr(ltrim(content), 1, 1) != '{';
