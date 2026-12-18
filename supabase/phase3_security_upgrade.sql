-- ============================================================
-- Travel By Petal — Phase 3: Security hardening + new features
-- Run ONCE in Supabase → SQL Editor (safe to re-run).
-- Requires schema.sql and phase2_schema.sql to have been run.
--
-- What this fixes / adds:
--  1. SECURITY: until now every logged-in user (any customer who
--     registered on the site) was treated as an admin by the
--     database: could read all trip requests, edit the site content
--     and even promote himself to admin. Access is now role-based
--     (user_profiles.role = 'admin' / 'agent').
--  2. Customers see only their own requests / quotes / trips.
--  3. New table saved_trips (Trip Builder → personal area).
--  4. Admin RPCs: user management, usage analytics.
--  5. Customer RPCs: my requests, my quotes, respond to a quote,
--     delete my account.
--  6. Size limits on everything anonymous visitors can insert, and at
--     most 100 saved itineraries per account.
--  7. Activity log: who changed what in the admin panel.
--
-- AFTER RUNNING: make yourself admin (see the last section).
-- ============================================================

-- ------------------------------------------------------------
-- 0. Columns / tables that newer code relies on
-- ------------------------------------------------------------
ALTER TABLE public.analytics_events ADD COLUMN IF NOT EXISTS visitor_id TEXT DEFAULT '';
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS customer_response_at TIMESTAMPTZ;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS viewed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.saved_trips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    destination TEXT NOT NULL DEFAULT '',
    start_date DATE,
    days INT NOT NULL DEFAULT 1 CHECK (days BETWEEN 1 AND 60),
    travelers INT NOT NULL DEFAULT 1 CHECK (travelers BETWEEN 1 AND 50),
    plan JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (pg_column_size(plan) < 200000),
    total_estimate NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Activity log (written only by database triggers / admin functions).
CREATE TABLE IF NOT EXISTS public.activity_log (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_id UUID,
    actor_email TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    entity TEXT NOT NULL DEFAULT '',
    entity_id TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    details JSONB
);

-- Deleting a team member who wrote quotes used to fail (quotes.created_by had
-- no ON DELETE rule). Keep the quote, forget the author.
DO $$
DECLARE c TEXT;
BEGIN
    FOR c IN SELECT conname FROM pg_constraint
              WHERE conrelid = 'public.quotes'::regclass AND contype = 'f'
                AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (created_by)%'
    LOOP
        EXECUTE format('ALTER TABLE public.quotes DROP CONSTRAINT %I', c);
    END LOOP;
    ALTER TABLE public.quotes ADD CONSTRAINT quotes_created_by_fkey
        FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
END $$;

-- Data fix: the seeded Dubai button pointed at a non-existent page
-- (/affiliate/). Use the same affiliate link the rest of the site uses.
UPDATE public.destinations
   SET cta_url = 'https://tic.dubai.co.il/?sld=625'
 WHERE slug = 'dubai' AND cta_url LIKE 'https://tic.dubai.co.il/affiliate%';

-- ------------------------------------------------------------
-- 1. Role helpers (SECURITY DEFINER → no RLS recursion)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid() AND role = 'admin');
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid() AND role IN ('admin', 'agent'));
$$;

-- The caller's e-mail, but only once it has been verified
-- (so nobody can register with someone else's address and read their data).
CREATE OR REPLACE FUNCTION public.my_verified_email()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
    SELECT lower(email) FROM auth.users
    WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE((SELECT role FROM public.user_profiles WHERE id = auth.uid()), 'customer');
$$;

-- Lets the admin login screen explain the very first setup step.
CREATE OR REPLACE FUNCTION public.admin_exists()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE role = 'admin');
$$;

-- ------------------------------------------------------------
-- 2. Generic triggers
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['destinations','trip_requests','blog_posts','user_profiles','quotes','saved_trips'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', t, t);
        EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t, t);
    END LOOP;
END $$;

-- Trip Builder: at most 100 saved itineraries per account (keeps one
-- account from filling the database).
CREATE OR REPLACE FUNCTION public.saved_trips_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF (SELECT count(*) FROM public.saved_trips WHERE user_id = NEW.user_id) >= 100 THEN
        RAISE EXCEPTION 'Saved itineraries limit reached (100)';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_saved_trips_limit ON public.saved_trips;
CREATE TRIGGER trg_saved_trips_limit BEFORE INSERT ON public.saved_trips
    FOR EACH ROW EXECUTE FUNCTION public.saved_trips_limit();
REVOKE EXECUTE ON FUNCTION public.saved_trips_limit() FROM PUBLIC, anon, authenticated;

-- Link a trip request to the logged-in user automatically.
CREATE OR REPLACE FUNCTION public.trip_request_set_user()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.user_id IS NULL AND auth.uid() IS NOT NULL THEN
        NEW.user_id := auth.uid();
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_trip_request_set_user ON public.trip_requests;
CREATE TRIGGER trg_trip_request_set_user BEFORE INSERT ON public.trip_requests
    FOR EACH ROW EXECUTE FUNCTION public.trip_request_set_user();

-- Only an admin may change a role (or an id). Direct SQL / service role
-- (no auth.uid()) is always allowed, so the owner can bootstrap an admin.
CREATE OR REPLACE FUNCTION public.protect_profile_role()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.role IS DISTINCT FROM 'customer' AND NOT public.is_admin() THEN
            NEW.role := 'customer';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'Changing a profile id is not allowed';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only an administrator can change roles';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_protect_profile_role ON public.user_profiles;
CREATE TRIGGER trg_protect_profile_role BEFORE INSERT OR UPDATE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION public.protect_profile_role();

-- Profile auto-creation on signup (also for Google sign-in).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    INSERT INTO public.user_profiles (id, full_name, phone, avatar_url, role)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
        COALESCE(NEW.raw_user_meta_data->>'phone', ''),
        COALESCE(NEW.raw_user_meta_data->>'avatar_url', ''),
        'customer'
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Backfill profiles for users that signed up before the trigger existed.
INSERT INTO public.user_profiles (id, full_name, role)
SELECT u.id, COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 'customer'
FROM auth.users u
LEFT JOIN public.user_profiles p ON p.id = u.id
WHERE p.id IS NULL;

-- ------------------------------------------------------------
-- 3. Size limits on publicly-insertable data (NOT VALID = old rows untouched)
-- ------------------------------------------------------------
DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN SELECT * FROM (VALUES
        ('trip_requests', 'trip_requests_len_chk',
         'char_length(full_name) <= 200 AND char_length(phone) <= 50 AND char_length(email) <= 320
          AND char_length(coalesce(destination,'''')) <= 300 AND char_length(coalesce(travel_dates,'''')) <= 300
          AND char_length(coalesce(ages,'''')) <= 300 AND char_length(coalesce(budget,'''')) <= 300
          AND char_length(coalesce(airline_pref,'''')) <= 300 AND char_length(coalesce(special_notes,'''')) <= 5000
          AND char_length(coalesce(admin_notes,'''')) <= 20000'),
        ('chatbot_logs', 'chatbot_logs_len_chk',
         'char_length(user_message) <= 2000 AND char_length(bot_response) <= 4000 AND char_length(session_id) <= 100 AND char_length(coalesce(lang,'''')) <= 10'),
        ('analytics_events', 'analytics_events_len_chk',
         'char_length(event_type) <= 64 AND char_length(coalesce(page,'''')) <= 500 AND char_length(coalesce(session_id,'''')) <= 100
          AND char_length(coalesce(visitor_id,'''')) <= 100 AND pg_column_size(event_data) <= 4000'),
        ('affiliate_clicks', 'affiliate_clicks_len_chk',
         'char_length(link_name) <= 100 AND char_length(link_url) <= 1000 AND char_length(coalesce(referrer,'''')) <= 1000 AND char_length(coalesce(session_id,'''')) <= 100'),
        ('saved_trips', 'saved_trips_len_chk',
         'char_length(title) <= 200 AND char_length(destination) <= 200')
    ) AS v(tbl, name, expr) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name) THEN
            EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID', c.tbl, c.name, c.expr);
        END IF;
    END LOOP;
END $$;

-- ------------------------------------------------------------
-- 4. Indexes (analytics + per-user lookups)
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_analytics_created ON public.analytics_events (created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_type_created ON public.analytics_events (event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_trip_requests_created ON public.trip_requests (created_at);
CREATE INDEX IF NOT EXISTS idx_trip_requests_user ON public.trip_requests (user_id);
CREATE INDEX IF NOT EXISTS idx_trip_requests_email ON public.trip_requests (lower(email));
CREATE INDEX IF NOT EXISTS idx_chatbot_logs_created ON public.chatbot_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_created ON public.affiliate_clicks (created_at);
CREATE INDEX IF NOT EXISTS idx_quotes_email ON public.quotes (lower(customer_email));
CREATE INDEX IF NOT EXISTS idx_saved_trips_user ON public.saved_trips (user_id);
CREATE INDEX IF NOT EXISTS idx_activity_log_created ON public.activity_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saved_dests_user ON public.saved_destinations (user_id);

-- ------------------------------------------------------------
-- 5. Row Level Security — drop EVERY old policy, then recreate.
--    (Permissive policies are OR-ed, so a single leftover
--     "authenticated = full access" policy would keep the hole open.)
-- ------------------------------------------------------------
DO $$
DECLARE p RECORD;
BEGIN
    FOR p IN
        SELECT schemaname, tablename, policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename IN (
            'destinations','testimonials','trip_requests','blog_posts','chatbot_logs','analytics_events',
            'user_profiles','saved_destinations','affiliate_clicks','quotes','saved_trips','activity_log')
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
    END LOOP;
END $$;

ALTER TABLE public.destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.testimonials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chatbot_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

-- Destinations / testimonials: public reads active rows, staff manage.
CREATE POLICY "dest_public_read" ON public.destinations FOR SELECT USING (is_active OR (SELECT public.is_staff()));
CREATE POLICY "dest_staff_insert" ON public.destinations FOR INSERT WITH CHECK ((SELECT public.is_staff()));
CREATE POLICY "dest_staff_update" ON public.destinations FOR UPDATE USING ((SELECT public.is_staff())) WITH CHECK ((SELECT public.is_staff()));
CREATE POLICY "dest_staff_delete" ON public.destinations FOR DELETE USING ((SELECT public.is_staff()));

CREATE POLICY "test_public_read" ON public.testimonials FOR SELECT USING (is_active OR (SELECT public.is_staff()));
CREATE POLICY "test_staff_insert" ON public.testimonials FOR INSERT WITH CHECK ((SELECT public.is_staff()));
CREATE POLICY "test_staff_update" ON public.testimonials FOR UPDATE USING ((SELECT public.is_staff())) WITH CHECK ((SELECT public.is_staff()));
CREATE POLICY "test_staff_delete" ON public.testimonials FOR DELETE USING ((SELECT public.is_staff()));

-- Blog: public reads published posts, staff manage.
CREATE POLICY "blog_public_read" ON public.blog_posts FOR SELECT USING (is_published OR (SELECT public.is_staff()));
CREATE POLICY "blog_staff_insert" ON public.blog_posts FOR INSERT WITH CHECK ((SELECT public.is_staff()));
CREATE POLICY "blog_staff_update" ON public.blog_posts FOR UPDATE USING ((SELECT public.is_staff())) WITH CHECK ((SELECT public.is_staff()));
CREATE POLICY "blog_staff_delete" ON public.blog_posts FOR DELETE USING ((SELECT public.is_staff()));

-- Trip requests: anyone may submit a NEW request (can't spoof another
-- user, status or admin notes). Only staff read/manage. Customers read
-- their own requests through get_my_requests() (hides admin notes).
CREATE POLICY "req_public_insert" ON public.trip_requests FOR INSERT WITH CHECK (
    (SELECT public.is_staff())
    OR (status = 'new' AND COALESCE(admin_notes, '') = '' AND (user_id IS NULL OR user_id = auth.uid()))
);
CREATE POLICY "req_staff_read" ON public.trip_requests FOR SELECT USING ((SELECT public.is_staff()));
CREATE POLICY "req_staff_update" ON public.trip_requests FOR UPDATE USING ((SELECT public.is_staff())) WITH CHECK ((SELECT public.is_staff()));
CREATE POLICY "req_staff_delete" ON public.trip_requests FOR DELETE USING ((SELECT public.is_staff()));

-- Logs written by visitors, read by staff.
CREATE POLICY "chat_public_insert" ON public.chatbot_logs FOR INSERT WITH CHECK (true);
CREATE POLICY "chat_staff_read" ON public.chatbot_logs FOR SELECT USING ((SELECT public.is_staff()));
CREATE POLICY "chat_admin_delete" ON public.chatbot_logs FOR DELETE USING ((SELECT public.is_admin()));

CREATE POLICY "events_public_insert" ON public.analytics_events FOR INSERT WITH CHECK (true);
CREATE POLICY "events_staff_read" ON public.analytics_events FOR SELECT USING ((SELECT public.is_staff()));
CREATE POLICY "events_admin_delete" ON public.analytics_events FOR DELETE USING ((SELECT public.is_admin()));

CREATE POLICY "clicks_public_insert" ON public.affiliate_clicks FOR INSERT WITH CHECK (true);
CREATE POLICY "clicks_staff_read" ON public.affiliate_clicks FOR SELECT USING ((SELECT public.is_staff()));
CREATE POLICY "clicks_admin_delete" ON public.affiliate_clicks FOR DELETE USING ((SELECT public.is_admin()));

-- Profiles: own row; staff read all; admin edits all.
-- (Role changes are guarded by trg_protect_profile_role.)
CREATE POLICY "profile_read" ON public.user_profiles FOR SELECT USING (id = auth.uid() OR (SELECT public.is_staff()));
CREATE POLICY "profile_insert_own" ON public.user_profiles FOR INSERT WITH CHECK (id = auth.uid());
CREATE POLICY "profile_update_own" ON public.user_profiles FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());
CREATE POLICY "profile_admin_update" ON public.user_profiles FOR UPDATE USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
CREATE POLICY "profile_admin_delete" ON public.user_profiles FOR DELETE USING ((SELECT public.is_admin()));

-- Saved destinations / trips: each user manages own rows; staff read.
CREATE POLICY "saved_dest_own" ON public.saved_destinations FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "saved_dest_staff_read" ON public.saved_destinations FOR SELECT USING ((SELECT public.is_staff()));

CREATE POLICY "saved_trips_own" ON public.saved_trips FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "saved_trips_staff_read" ON public.saved_trips FOR SELECT USING ((SELECT public.is_staff()));

-- Quotes: staff only. Customers use get_my_quotes() / respond_to_quote().
CREATE POLICY "quotes_staff_all" ON public.quotes FOR ALL USING ((SELECT public.is_staff())) WITH CHECK ((SELECT public.is_staff()));

-- Activity log: staff read it; nobody can write or erase it from the browser
-- (rows are added only by the SECURITY DEFINER functions/triggers below).
CREATE POLICY "activity_staff_read" ON public.activity_log FOR SELECT USING ((SELECT public.is_staff()));
GRANT SELECT ON public.activity_log TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.activity_log FROM anon, authenticated;

-- ------------------------------------------------------------
-- 6. Customer RPCs
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_requests()
RETURNS TABLE (
    id UUID, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ, status TEXT,
    destination TEXT, travel_dates TEXT, date_flexibility TEXT, service_type TEXT,
    budget TEXT, ages TEXT, support_level TEXT, special_notes TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT r.id, r.created_at, r.updated_at, r.status, r.destination, r.travel_dates, r.date_flexibility,
           r.service_type, r.budget, r.ages, r.support_level, r.special_notes
    FROM public.trip_requests r
    WHERE auth.uid() IS NOT NULL
      AND (r.user_id = auth.uid() OR lower(r.email) = public.my_verified_email())
    ORDER BY r.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.get_my_quotes()
RETURNS TABLE (
    id UUID, created_at TIMESTAMPTZ, request_id UUID, description TEXT, items JSONB,
    total_amount NUMERIC, currency TEXT, status TEXT, valid_until TIMESTAMPTZ, notes TEXT,
    customer_response_at TIMESTAMPTZ
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT q.id, q.created_at, q.request_id, q.description, q.items, q.total_amount, q.currency,
           -- valid through the whole "valid until" day (Israel time)
           CASE WHEN q.status IN ('sent','viewed') AND q.valid_until IS NOT NULL
                     AND (q.valid_until AT TIME ZONE 'Asia/Jerusalem')::date < (now() AT TIME ZONE 'Asia/Jerusalem')::date
                THEN 'expired' ELSE q.status END,
           q.valid_until, q.notes, q.customer_response_at
    FROM public.quotes q
    WHERE auth.uid() IS NOT NULL
      AND q.status <> 'draft'
      AND lower(q.customer_email) = public.my_verified_email()
    ORDER BY q.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.mark_quote_viewed(p_quote_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    UPDATE public.quotes
       SET status = 'viewed', viewed_at = COALESCE(viewed_at, now())
     WHERE id = p_quote_id AND status = 'sent'
       AND lower(customer_email) = public.my_verified_email();
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_quote(p_quote_id UUID, p_response TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes%ROWTYPE;
BEGIN
    IF p_response NOT IN ('accepted', 'rejected') THEN
        RAISE EXCEPTION 'Invalid response';
    END IF;
    SELECT * INTO q FROM public.quotes
     WHERE id = p_quote_id AND lower(customer_email) = public.my_verified_email();
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Quote not found';
    END IF;
    IF q.status NOT IN ('sent', 'viewed') THEN
        RAISE EXCEPTION 'This quote can no longer be answered';
    END IF;
    IF q.valid_until IS NOT NULL
       AND (q.valid_until AT TIME ZONE 'Asia/Jerusalem')::date < (now() AT TIME ZONE 'Asia/Jerusalem')::date THEN
        RAISE EXCEPTION 'This quote has expired';
    END IF;
    UPDATE public.quotes SET status = p_response, customer_response_at = now() WHERE id = q.id;
    IF p_response = 'accepted' AND q.request_id IS NOT NULL THEN
        UPDATE public.trip_requests SET status = 'booked' WHERE id = q.request_id AND status <> 'closed';
    END IF;
    RETURN p_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE uid UUID := auth.uid();
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'Not signed in';
    END IF;
    IF public.is_admin() AND (SELECT count(*) FROM public.user_profiles WHERE role = 'admin') <= 1 THEN
        RAISE EXCEPTION 'You are the only administrator — appoint another admin first';
    END IF;
    PERFORM public.log_activity('user.self_delete', 'user', uid::TEXT,
        (SELECT email FROM auth.users WHERE id = uid), NULL);
    DELETE FROM auth.users WHERE id = uid;
END;
$$;

-- ------------------------------------------------------------
-- 7. Admin RPCs — user management
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_users()
RETURNS TABLE (
    id UUID, email TEXT, full_name TEXT, phone TEXT, role TEXT,
    created_at TIMESTAMPTZ, last_sign_in_at TIMESTAMPTZ, email_confirmed BOOLEAN,
    provider TEXT, is_banned BOOLEAN, requests_count BIGINT, trips_count BIGINT, saved_count BIGINT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
    IF NOT public.is_staff() THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT u.id, u.email::TEXT, COALESCE(p.full_name, ''), COALESCE(p.phone, ''), COALESCE(p.role, 'customer'),
           u.created_at, u.last_sign_in_at, (u.email_confirmed_at IS NOT NULL),
           COALESCE(u.raw_app_meta_data->>'provider', 'email'),
           (u.banned_until IS NOT NULL AND u.banned_until > now()),
           (SELECT count(*) FROM public.trip_requests r WHERE r.user_id = u.id OR lower(r.email) = lower(u.email)),
           (SELECT count(*) FROM public.saved_trips t WHERE t.user_id = u.id),
           (SELECT count(*) FROM public.saved_destinations s WHERE s.user_id = u.id)
    FROM auth.users u
    LEFT JOIN public.user_profiles p ON p.id = u.id
    ORDER BY u.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(p_user_id UUID, p_role TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE old_role TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
    IF p_role NOT IN ('admin', 'agent', 'customer') THEN
        RAISE EXCEPTION 'Invalid role';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'User not found';
    END IF;
    SELECT role INTO old_role FROM public.user_profiles WHERE id = p_user_id;
    IF p_role <> 'admin' AND old_role = 'admin'
       AND (SELECT count(*) FROM public.user_profiles WHERE role = 'admin') <= 1 THEN
        RAISE EXCEPTION 'Cannot remove the last administrator';
    END IF;
    INSERT INTO public.user_profiles (id, role) VALUES (p_user_id, p_role)
    ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role;
    IF old_role IS DISTINCT FROM p_role THEN
        PERFORM public.log_activity('user.role', 'user', p_user_id::TEXT,
            (SELECT email FROM auth.users WHERE id = p_user_id),
            jsonb_build_object('from', COALESCE(old_role, 'customer'), 'to', p_role));
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_user_banned(p_user_id UUID, p_banned BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
    IF p_user_id = auth.uid() THEN
        RAISE EXCEPTION 'You cannot block yourself';
    END IF;
    UPDATE auth.users
       SET banned_until = CASE WHEN p_banned THEN now() + interval '100 years' ELSE NULL END
     WHERE id = p_user_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'User not found';
    END IF;
    IF p_banned THEN
        DELETE FROM auth.sessions WHERE user_id = p_user_id;
        DELETE FROM auth.refresh_tokens WHERE user_id = p_user_id::TEXT;
    END IF;
    PERFORM public.log_activity(CASE WHEN p_banned THEN 'user.ban' ELSE 'user.unban' END, 'user', p_user_id::TEXT,
        (SELECT email FROM auth.users WHERE id = p_user_id), NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE target_email TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
    IF p_user_id = auth.uid() THEN
        RAISE EXCEPTION 'You cannot delete your own account from here';
    END IF;
    IF EXISTS (SELECT 1 FROM public.user_profiles WHERE id = p_user_id AND role = 'admin')
       AND (SELECT count(*) FROM public.user_profiles WHERE role = 'admin') <= 1 THEN
        RAISE EXCEPTION 'Cannot remove the last administrator';
    END IF;
    SELECT email INTO target_email FROM auth.users WHERE id = p_user_id;
    IF target_email IS NULL THEN
        RAISE EXCEPTION 'User not found';
    END IF;
    DELETE FROM auth.users WHERE id = p_user_id;
    PERFORM public.log_activity('user.delete', 'user', p_user_id::TEXT, target_email, NULL);
END;
$$;

-- ------------------------------------------------------------
-- 7b. Activity log writers + data retention
-- ------------------------------------------------------------
-- Internal: records one action by the signed-in user. Never blocks the action itself.
CREATE OR REPLACE FUNCTION public.log_activity(p_action TEXT, p_entity TEXT, p_entity_id TEXT, p_summary TEXT, p_details JSONB DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN;  -- anonymous visitors and direct SQL are not "activity"
    END IF;
    INSERT INTO public.activity_log (actor_id, actor_email, action, entity, entity_id, summary, details)
    VALUES (auth.uid(),
            COALESCE((SELECT email FROM auth.users WHERE id = auth.uid()), ''),
            left(p_action, 64), COALESCE(left(p_entity, 64), ''), COALESCE(left(p_entity_id, 100), ''),
            COALESCE(left(p_summary, 300), ''), p_details);
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'activity log skipped: %', SQLERRM;
END;
$$;

-- One trigger for requests, quotes and site content.
CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
    o JSONB;
    n JSONB;
    r JSONB;
    lbl TEXT;
    kind TEXT;
    vis TEXT;
    ignore_cols TEXT[] := ARRAY['status', 'updated_at', 'viewed_at', 'customer_response_at', 'request_id', 'created_by'];
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN NULL;
    END IF;
    IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD); END IF;
    IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW); END IF;
    r := COALESCE(n, o);
    lbl := COALESCE(NULLIF(r->>'title_he', ''), NULLIF(r->>'full_name', ''), NULLIF(r->>'customer_name', ''),
                    NULLIF(r->>'author_name', ''), NULLIF(r->>'slug', ''), '');
    kind := CASE TG_TABLE_NAME WHEN 'trip_requests' THEN 'request' WHEN 'quotes' THEN 'quote' ELSE 'content' END;

    IF TG_OP = 'DELETE' THEN
        PERFORM public.log_activity(kind || '.delete', TG_TABLE_NAME, o->>'id', lbl, NULL);
    ELSIF TG_OP = 'INSERT' THEN
        IF kind <> 'request' THEN  -- new requests are listed in the panel anyway
            PERFORM public.log_activity(kind || '.create', TG_TABLE_NAME, n->>'id', lbl,
                CASE WHEN kind = 'quote' THEN jsonb_build_object('status', n->>'status', 'total', n->'total_amount', 'currency', n->>'currency') END);
        END IF;
    ELSE
        IF (o->>'status') IS DISTINCT FROM (n->>'status') THEN
            PERFORM public.log_activity(kind || '.status', TG_TABLE_NAME, n->>'id', lbl,
                jsonb_build_object('from', o->>'status', 'to', n->>'status'));
        END IF;
        IF kind = 'request' THEN
            IF (o->>'admin_notes') IS DISTINCT FROM (n->>'admin_notes') THEN
                PERFORM public.log_activity('request.notes', TG_TABLE_NAME, n->>'id', lbl, NULL);
            END IF;
        ELSIF kind = 'quote' THEN
            IF (o - ignore_cols) IS DISTINCT FROM (n - ignore_cols) THEN
                PERFORM public.log_activity('quote.update', TG_TABLE_NAME, n->>'id', lbl,
                    jsonb_build_object('total', n->'total_amount', 'currency', n->>'currency'));
            END IF;
        ELSE
            vis := CASE WHEN TG_TABLE_NAME = 'blog_posts' THEN 'is_published' ELSE 'is_active' END;
            IF (o->>vis) IS DISTINCT FROM (n->>vis) THEN
                PERFORM public.log_activity(CASE WHEN (n->>vis)::BOOLEAN THEN 'content.publish' ELSE 'content.unpublish' END,
                    TG_TABLE_NAME, n->>'id', lbl, NULL);
            -- reordering alone is logged once by admin_reorder_content(), not per row
            ELSIF (o - 'updated_at' - 'sort_order') IS DISTINCT FROM (n - 'updated_at' - 'sort_order') THEN
                PERFORM public.log_activity('content.update', TG_TABLE_NAME, n->>'id', lbl, NULL);
            END IF;
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['trip_requests','quotes','destinations','testimonials','blog_posts'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_audit ON public.%I', t, t);
        EXECUTE format('CREATE TRIGGER trg_%I_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_row_change()', t, t);
    END LOOP;
END $$;

-- Data retention: delete old anonymous usage data (admin panel → Settings).
CREATE OR REPLACE FUNCTION public.admin_purge_old_data(p_months INT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
    cutoff TIMESTAMPTZ;
    n_events BIGINT;
    n_chat BIGINT;
    n_clicks BIGINT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
    IF p_months IS NULL OR p_months < 3 OR p_months > 120 THEN
        RAISE EXCEPTION 'Choose between 3 and 120 months';
    END IF;
    cutoff := now() - make_interval(months => p_months);
    DELETE FROM public.analytics_events WHERE created_at < cutoff;
    GET DIAGNOSTICS n_events = ROW_COUNT;
    DELETE FROM public.chatbot_logs WHERE created_at < cutoff;
    GET DIAGNOSTICS n_chat = ROW_COUNT;
    DELETE FROM public.affiliate_clicks WHERE created_at < cutoff;
    GET DIAGNOSTICS n_clicks = ROW_COUNT;
    PERFORM public.log_activity('data.purge', 'maintenance', '', NULL,
        jsonb_build_object('months', p_months, 'events', n_events, 'chat', n_chat, 'clicks', n_clicks));
    RETURN jsonb_build_object('events', n_events, 'chat', n_chat, 'clicks', n_clicks, 'cutoff', cutoff);
END;
$$;

-- Reorder destinations / testimonials in one transaction (sort_order = 10, 20, 30…)
-- and write a single activity-log entry instead of one per row.
CREATE OR REPLACE FUNCTION public.admin_reorder_content(p_table TEXT, p_ids UUID[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i INT;
BEGIN
    IF NOT public.is_staff() THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
    IF p_table NOT IN ('destinations', 'testimonials') THEN
        RAISE EXCEPTION 'This list cannot be reordered';
    END IF;
    IF p_ids IS NULL OR cardinality(p_ids) = 0 OR cardinality(p_ids) > 500 THEN
        RAISE EXCEPTION 'Nothing to reorder';
    END IF;
    FOR i IN 1 .. cardinality(p_ids) LOOP
        EXECUTE format('UPDATE public.%I SET sort_order = $1 WHERE id = $2 AND sort_order IS DISTINCT FROM $1', p_table)
            USING i * 10, p_ids[i];
    END LOOP;
    PERFORM public.log_activity('content.reorder', p_table, '', NULL, jsonb_build_object('count', cardinality(p_ids)));
END;
$$;

-- ------------------------------------------------------------
-- 8. Admin RPC — usage analytics (aggregated in the database,
--    so counts are exact even with many thousands of events)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_analytics(p_days INT DEFAULT 30)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
    tz CONSTANT TEXT := 'Asia/Jerusalem';
    d INT := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
    today DATE := (now() AT TIME ZONE tz)::date;
    start_day DATE := today - (d - 1);
    since TIMESTAMPTZ := start_day::timestamp AT TIME ZONE tz;
    prev_since TIMESTAMPTZ := (start_day - d)::timestamp AT TIME ZONE tz;
    result JSONB;
BEGIN
    IF NOT public.is_staff() THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;

    WITH ev AS (
        SELECT event_type, event_data, page, created_at,
               NULLIF(session_id, '') AS sid,
               COALESCE(NULLIF(visitor_id, ''), NULLIF(session_id, '')) AS vid
        FROM public.analytics_events WHERE created_at >= since
    ),
    pv AS (SELECT * FROM ev WHERE event_type = 'page_view'),
    prev AS (
        SELECT event_type, COALESCE(NULLIF(visitor_id, ''), NULLIF(session_id, '')) AS vid
        FROM public.analytics_events WHERE created_at >= prev_since AND created_at < since
    )
    SELECT jsonb_build_object(
        'days', d,
        'since', since,
        'totals', jsonb_build_object(
            'page_views', (SELECT count(*) FROM pv),
            'visitors', (SELECT count(DISTINCT vid) FROM pv),
            'sessions', (SELECT count(DISTINCT sid) FROM pv),
            'form_starts', (SELECT count(*) FROM ev WHERE event_type = 'form_start'),
            'form_completes', (SELECT count(*) FROM ev WHERE event_type = 'form_complete'),
            'quiz_completes', (SELECT count(*) FROM ev WHERE event_type = 'quiz_complete'),
            'builder_generations', (SELECT count(*) FROM ev WHERE event_type = 'trip_builder_generate'),
            'whatsapp_clicks', (SELECT count(*) FROM ev WHERE event_type = 'whatsapp_click'),
            'chat_opens', (SELECT count(*) FROM ev WHERE event_type = 'chat_open'),
            'chat_messages', (SELECT count(*) FROM public.chatbot_logs WHERE created_at >= since),
            'chat_ai_messages', (SELECT count(*) FROM public.chatbot_logs WHERE created_at >= since AND was_ai),
            'affiliate_clicks', (SELECT count(*) FROM public.affiliate_clicks WHERE created_at >= since),
            'trip_requests', (SELECT count(*) FROM public.trip_requests WHERE created_at >= since),
            'signups', (SELECT count(*) FROM auth.users WHERE created_at >= since),
            'saved_trips', (SELECT count(*) FROM public.saved_trips WHERE created_at >= since),
            'total_users', (SELECT count(*) FROM auth.users),
            'quotes_sent', (SELECT count(*) FROM public.quotes WHERE created_at >= since AND status <> 'draft'),
            'quotes_accepted', (SELECT count(*) FROM public.quotes WHERE created_at >= since AND status = 'accepted'),
            'quotes_accepted_amount', (SELECT COALESCE(sum(total_amount), 0) FROM public.quotes WHERE created_at >= since AND status = 'accepted')
        ),
        'previous', jsonb_build_object(
            'page_views', (SELECT count(*) FROM prev WHERE event_type = 'page_view'),
            'visitors', (SELECT count(DISTINCT vid) FROM prev WHERE event_type = 'page_view'),
            'form_completes', (SELECT count(*) FROM prev WHERE event_type = 'form_complete'),
            'trip_requests', (SELECT count(*) FROM public.trip_requests WHERE created_at >= prev_since AND created_at < since),
            'signups', (SELECT count(*) FROM auth.users WHERE created_at >= prev_since AND created_at < since)
        ),
        'daily', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'day', to_char(g.day, 'YYYY-MM-DD'),
                'views', COALESCE(v.views, 0),
                'visitors', COALESCE(v.visitors, 0),
                'requests', COALESCE(r.cnt, 0),
                'signups', COALESCE(s.cnt, 0)
            ) ORDER BY g.day), '[]'::jsonb)
            FROM generate_series(start_day::timestamp, today::timestamp, interval '1 day') AS g(day)
            LEFT JOIN (SELECT (created_at AT TIME ZONE tz)::date AS day, count(*) AS views, count(DISTINCT vid) AS visitors
                       FROM pv GROUP BY 1) v ON v.day = g.day::date
            LEFT JOIN (SELECT (created_at AT TIME ZONE tz)::date AS day, count(*) AS cnt
                       FROM public.trip_requests WHERE created_at >= since GROUP BY 1) r ON r.day = g.day::date
            LEFT JOIN (SELECT (created_at AT TIME ZONE tz)::date AS day, count(*) AS cnt
                       FROM auth.users WHERE created_at >= since GROUP BY 1) s ON s.day = g.day::date
        ),
        'top_pages', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            FROM (SELECT COALESCE(NULLIF(page, ''), '/') AS label, count(*) AS cnt FROM pv GROUP BY 1 ORDER BY 2 DESC LIMIT 10) x
        ),
        'referrers', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            FROM (SELECT COALESCE(NULLIF(event_data->>'referrer_host', ''), 'direct') AS label, count(*) AS cnt
                  FROM pv GROUP BY 1 ORDER BY 2 DESC LIMIT 10) x
        ),
        'utm_sources', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            FROM (SELECT event_data->>'utm_source' AS label, count(*) AS cnt
                  FROM pv WHERE COALESCE(event_data->>'utm_source', '') <> '' GROUP BY 1 ORDER BY 2 DESC LIMIT 10) x
        ),
        'devices', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            FROM (SELECT COALESCE(NULLIF(event_data->>'device', ''), 'unknown') AS label, count(DISTINCT vid) AS cnt
                  FROM pv GROUP BY 1) x
        ),
        'languages', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            FROM (SELECT COALESCE(NULLIF(event_data->>'lang', ''), 'he') AS label, count(*) AS cnt FROM pv GROUP BY 1) x
        ),
        'top_destinations', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            FROM (SELECT event_data->>'destination' AS label, count(*) AS cnt FROM ev
                  WHERE event_type IN ('dest_click', 'dest_save', 'trip_builder_generate')
                    AND COALESCE(event_data->>'destination', '') <> ''
                  GROUP BY 1 ORDER BY 2 DESC LIMIT 10) x
        ),
        'requested_destinations', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            -- "rome" and "Rome" are counted together; the most common spelling is shown
            FROM (SELECT mode() WITHIN GROUP (ORDER BY trim(destination)) AS label, count(*) AS cnt FROM public.trip_requests
                  WHERE created_at >= since AND COALESCE(trim(destination), '') <> ''
                  GROUP BY lower(trim(destination)) ORDER BY 2 DESC LIMIT 10) x
        ),
        'affiliates', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            FROM (SELECT link_name AS label, count(*) AS cnt FROM public.affiliate_clicks
                  WHERE created_at >= since GROUP BY 1 ORDER BY 2 DESC) x
        ),
        'hours', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('hour', h, 'count', COALESCE(c.cnt, 0)) ORDER BY h), '[]'::jsonb)
            FROM generate_series(0, 23) AS h
            LEFT JOIN (SELECT extract(hour FROM created_at AT TIME ZONE tz)::int AS hr, count(*) AS cnt
                       FROM pv GROUP BY 1) c ON c.hr = h
        ),
        'events', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('label', event_type, 'count', cnt) ORDER BY cnt DESC), '[]'::jsonb)
            FROM (SELECT event_type, count(*) AS cnt FROM ev GROUP BY 1) x
        )
    ) INTO result;

    RETURN result;
END;
$$;

-- ------------------------------------------------------------
-- 9. Function privileges (defense in depth: anonymous visitors
--    cannot even call the admin/customer RPCs)
-- ------------------------------------------------------------
REVOKE ALL ON FUNCTION public.admin_list_users() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_user_role(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_user_banned(UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_delete_user(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_analytics(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_requests() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_quotes() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_quote_viewed(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_to_quote(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_verified_email() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_purge_old_data(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_reorder_content(TEXT, UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.log_activity(TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_row_change() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_list_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_banned(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_analytics(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_requests() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_quotes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_quote_viewed(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_quote(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_verified_email() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_purge_old_data(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reorder_content(TEXT, UUID[]) TO authenticated;
-- is_admin / is_staff / get_my_role / admin_exists stay callable by everyone
-- (they are used inside RLS policies and only reveal true/false).
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_exists() TO anon, authenticated;

-- Make PostgREST pick up the new functions immediately.
NOTIFY pgrst, 'reload schema';

-- ============================================================
-- 10. LAST STEP — make yourself the administrator.
--     Replace the e-mail below with the address you log in with,
--     remove the two dashes at the start of the line and run it:
--
-- UPDATE public.user_profiles SET role = 'admin'
--  WHERE id = (SELECT id FROM auth.users WHERE lower(email) = lower('YOUR-EMAIL@example.com'));
--
--  (The admin login screen shows this exact command, with your
--   own e-mail filled in, if no administrator exists yet.)
-- ============================================================

-- ============================================================
-- 11. REVIEW — everyone listed below has staff access to the admin
--     panel. Until this upgrade ANY registered customer could make
--     himself admin, so demote anyone you don't recognise:
--     UPDATE public.user_profiles SET role = 'customer' WHERE id = '<id>';
-- ============================================================
SELECT p.id, u.email, p.role, u.created_at
FROM public.user_profiles p
JOIN auth.users u ON u.id = p.id
WHERE p.role IN ('admin', 'agent')
ORDER BY u.created_at;
