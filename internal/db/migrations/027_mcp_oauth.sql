CREATE TABLE oauth_clients (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    secret_hash TEXT NOT NULL,
    redirect_uris TEXT NOT NULL,
    application_type TEXT NOT NULL DEFAULT 'web',
    created_at TEXT NOT NULL
);

CREATE INDEX idx_oauth_clients_user_id ON oauth_clients (user_id);

CREATE TABLE oauth_authorize_codes (
    signature TEXT PRIMARY KEY,
    request_id TEXT NOT NULL,
    client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issuer TEXT NOT NULL,
    kind TEXT NOT NULL,
    request_data TEXT NOT NULL,
    session_data TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    access_signature TEXT NOT NULL DEFAULT '',
    grace_deadline TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_oauth_authorize_codes_request_id ON oauth_authorize_codes (request_id);
CREATE INDEX idx_oauth_authorize_codes_user_id ON oauth_authorize_codes (user_id);
CREATE INDEX idx_oauth_authorize_codes_client_id ON oauth_authorize_codes (client_id);

CREATE TABLE oauth_pkce_requests (
    signature TEXT PRIMARY KEY,
    request_id TEXT NOT NULL,
    client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issuer TEXT NOT NULL,
    kind TEXT NOT NULL,
    request_data TEXT NOT NULL,
    session_data TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    access_signature TEXT NOT NULL DEFAULT '',
    grace_deadline TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_oauth_pkce_requests_request_id ON oauth_pkce_requests (request_id);
CREATE INDEX idx_oauth_pkce_requests_user_id ON oauth_pkce_requests (user_id);
CREATE INDEX idx_oauth_pkce_requests_client_id ON oauth_pkce_requests (client_id);

CREATE TABLE oauth_access_tokens (
    signature TEXT PRIMARY KEY,
    request_id TEXT NOT NULL,
    client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issuer TEXT NOT NULL,
    kind TEXT NOT NULL,
    request_data TEXT NOT NULL,
    session_data TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    access_signature TEXT NOT NULL DEFAULT '',
    grace_deadline TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_oauth_access_tokens_request_id ON oauth_access_tokens (request_id);
CREATE INDEX idx_oauth_access_tokens_user_id ON oauth_access_tokens (user_id);
CREATE INDEX idx_oauth_access_tokens_client_id ON oauth_access_tokens (client_id);

CREATE TABLE oauth_refresh_tokens (
    signature TEXT PRIMARY KEY,
    request_id TEXT NOT NULL,
    client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issuer TEXT NOT NULL,
    kind TEXT NOT NULL,
    request_data TEXT NOT NULL,
    session_data TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    access_signature TEXT NOT NULL DEFAULT '',
    grace_deadline TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_oauth_refresh_tokens_request_id ON oauth_refresh_tokens (request_id);
CREATE INDEX idx_oauth_refresh_tokens_user_id ON oauth_refresh_tokens (user_id);
CREATE INDEX idx_oauth_refresh_tokens_client_id ON oauth_refresh_tokens (client_id);

CREATE TABLE oauth_pkce_challenges (
    client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (client_id, challenge_hash)
);

CREATE INDEX idx_oauth_pkce_challenges_user_id ON oauth_pkce_challenges (user_id);

CREATE TABLE oauth_client_assertions (
    client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    jti_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (client_id, jti_hash)
);

CREATE TABLE oauth_secrets (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    secret BLOB NOT NULL,
    created_at TEXT NOT NULL
);
