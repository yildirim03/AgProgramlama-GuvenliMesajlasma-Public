-- Tabloları ve indeksi birlikte kur. Bir adım başarısız olursa kısmi şema kalmasın.
BEGIN;

CREATE TABLE IF NOT EXISTS public.users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username VARCHAR(32) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (username <> '' AND username = btrim(username)),
    CHECK (btrim(password_hash) <> '')
);

-- Yalnızca önceden şifrelenmiş yük ve onu işlemek için gereken alanlar tasarlanmıştır.
CREATE TABLE IF NOT EXISTS public.offline_messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sender_id BIGINT NOT NULL REFERENCES public.users (id),
    recipient_id BIGINT NOT NULL REFERENCES public.users (id),
    ciphertext BYTEA NOT NULL CHECK (octet_length(ciphertext) > 0),
    nonce BYTEA NOT NULL CHECK (octet_length(nonce) > 0),
    auth_tag BYTEA NOT NULL CHECK (octet_length(auth_tag) > 0),
    encryption_version SMALLINT NOT NULL CHECK (encryption_version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    delivered_at TIMESTAMPTZ,
    CHECK (delivered_at IS NULL OR delivered_at >= created_at)
);

-- Alıcıya göre yalnızca teslim edilmemiş mesajların sıralı sorgusunu destekler.
CREATE INDEX IF NOT EXISTS offline_messages_pending_recipient_idx
    ON public.offline_messages (recipient_id, created_at, id)
    WHERE delivered_at IS NULL;

COMMIT;
