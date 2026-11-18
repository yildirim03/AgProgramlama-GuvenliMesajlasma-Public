-- Eski kayıtları korur. Yalnızca v1 zarf alanları dolu kayıtlar teslim edilir.
BEGIN;

CREATE TABLE IF NOT EXISTS public.user_public_keys (
    user_id BIGINT PRIMARY KEY REFERENCES public.users (id),
    bundle JSONB NOT NULL,
    fingerprint CHAR(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$')
);

CREATE TABLE IF NOT EXISTS public.chat_groups (
    name TEXT PRIMARY KEY,
    revision UUID NOT NULL
);

CREATE TABLE IF NOT EXISTS public.chat_group_members (
    group_name TEXT NOT NULL REFERENCES public.chat_groups (name) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES public.user_public_keys (user_id),
    PRIMARY KEY (group_name, user_id)
);

ALTER TABLE public.offline_messages
    ADD COLUMN IF NOT EXISTS message_uuid UUID,
    ADD COLUMN IF NOT EXISTS envelope_header JSONB,
    ADD COLUMN IF NOT EXISTS signature BYTEA CHECK (octet_length(signature) = 64),
    ADD COLUMN IF NOT EXISTS sha256 BYTEA CHECK (octet_length(sha256) = 32);

CREATE UNIQUE INDEX IF NOT EXISTS offline_messages_uuid_idx
    ON public.offline_messages (message_uuid);
CREATE INDEX IF NOT EXISTS offline_messages_delivery_idx
    ON public.offline_messages (recipient_id, id)
    WHERE delivered_at IS NULL AND message_uuid IS NOT NULL;

COMMIT;
