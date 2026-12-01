-- ROVE booking schema. Idempotent: safe to run repeatedly.

CREATE TABLE IF NOT EXISTS services (
  id                text PRIMARY KEY,                 -- stable slug, e.g. 'phone-diagnosis'
  name              text NOT NULL,
  summary           text NOT NULL,
  includes          text[] NOT NULL DEFAULT '{}',
  price_paise       integer NOT NULL CHECK (price_paise >= 0),   -- money as integer minor units
  duration_minutes  integer NOT NULL CHECK (duration_minutes > 0),
  sort_order        integer NOT NULL DEFAULT 0
);

-- One shared technician => one global set of appointment slots.
CREATE TABLE IF NOT EXISTS slots (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at  timestamptz NOT NULL UNIQUE,
  ends_at    timestamptz NOT NULL,
  CHECK (ends_at > starts_at),
  -- The database itself refuses overlapping appointments for the single technician.
  CONSTRAINT slots_no_overlap EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&)
);

CREATE TABLE IF NOT EXISTS bookings (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference           text NOT NULL UNIQUE,          -- human-friendly, NOT an access credential
  slot_id             uuid NOT NULL REFERENCES slots(id),
  service_id          text NOT NULL REFERENCES services(id),
  customer_name       text NOT NULL,
  customer_email      text NOT NULL,
  price_paise         integer NOT NULL,              -- snapshot decided by the server
  duration_minutes    integer NOT NULL,              -- snapshot decided by the server
  status              text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  token_nonce         text NOT NULL,                 -- random per booking; token = HMAC(secret, id.nonce)
  token_hash          text NOT NULL UNIQUE,          -- sha256(token), used for lookup; raw token never stored
  idempotency_key     uuid NOT NULL UNIQUE,          -- client retry key
  request_fingerprint text NOT NULL,                 -- sha256 of the normalised request for that key
  created_at          timestamptz NOT NULL DEFAULT now(),
  cancelled_at        timestamptz
);

-- THE core invariant: at most one *confirmed* booking per slot.
-- Cancelled rows are ignored, so cancelling releases the slot.
CREATE UNIQUE INDEX IF NOT EXISTS bookings_one_confirmed_per_slot
  ON bookings (slot_id) WHERE status = 'confirmed';
