CREATE TABLE users (
  id uuid PRIMARY KEY,
  google_id text NOT NULL UNIQUE,
  name text NOT NULL,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'attendee'
    CHECK (role IN ('attendee', 'organizer', 'gate', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX users_email ON users (lower(email));

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE events (
  id uuid PRIMARY KEY,
  organizer_id uuid NOT NULL REFERENCES users(id),
  title text NOT NULL,
  society text NOT NULL,
  category text NOT NULL,
  description text NOT NULL,
  venue text NOT NULL,
  starts_at timestamptz NOT NULL,
  booking_deadline timestamptz NOT NULL CHECK (booking_deadline <= starts_at),
  price integer NOT NULL CHECK (price > 0),
  capacity integer NOT NULL CHECK (capacity > 0),
  receiving_account text NOT NULL,
  account_key text NOT NULL,
  payment_contact text NOT NULL,
  poster_asset text,
  poster_type text,
  poster_data bytea,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled')),
  was_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX events_by_date ON events(starts_at);

CREATE TABLE bookings (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  event_id uuid NOT NULL REFERENCES events(id),
  payment_reference text NOT NULL,
  reference_key text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  receiving_account text NOT NULL,
  account_key text NOT NULL,
  sold_out_alert boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reject_reason text,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX bookings_by_event ON bookings(event_id, status);
CREATE INDEX bookings_by_attendee ON bookings(user_id);
CREATE UNIQUE INDEX unique_approved_reference ON bookings(account_key, reference_key)
  WHERE status = 'approved';

CREATE TABLE receipts (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id),
  file_type text NOT NULL CHECK (file_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  file_data bytea,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);

CREATE TABLE tickets (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','cancelled')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz,
  scanned_by uuid REFERENCES users(id),
  admission_attempt_id uuid UNIQUE
);

CREATE TABLE gate_assignments (
  user_id uuid NOT NULL REFERENCES users(id),
  event_id uuid NOT NULL REFERENCES events(id),
  PRIMARY KEY (user_id, event_id)
);

CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_by_date ON audit_log(created_at DESC);
