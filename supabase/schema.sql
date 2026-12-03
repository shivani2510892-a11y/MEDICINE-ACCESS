-- =====================================================================
--  SmartMed - Supabase database
--  Run once: Supabase dashboard -> SQL Editor -> paste this file -> Run.
--
--  Caretakers log in with email + password. Each caretaker has a private
--  Caretaker ID (`code`). Patients' phones sign in anonymously (no password
--  for grandparents) and are linked to ONE patient with link_patient(),
--  which checks the Caretaker ID. Row Level Security makes sure:
--    - a caretaker sees only their own patients, medicines, history, alerts
--    - a patient's phone sees only its own patient
-- =====================================================================

-- ───────────── tables ─────────────

create table if not exists public.caretakers (
    code        text primary key,                       -- the Caretaker ID, e.g. U5L8NAA3
    user_id     uuid not null unique default auth.uid() references auth.users (id) on delete cascade,
    name        text,
    gender      text,
    conditions  text[] not null default '{}',
    updated_at  timestamptz not null default now()
);

create table if not exists public.patients (
    id              text primary key,
    caretaker_code  text not null references public.caretakers (code) on delete cascade,
    profile         jsonb not null default '{}',        -- name, age, eyesight, hearing, language...
    updated_at      timestamptz not null default now()
);
create index if not exists patients_caretaker_idx on public.patients (caretaker_code);

-- Which patient's phone (anonymous user) belongs to which patient.
create table if not exists public.patient_devices (
    user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
    patient_id  text not null references public.patients (id) on delete cascade,
    linked_at   timestamptz not null default now(),
    primary key (user_id, patient_id)
);

create table if not exists public.medicines (
    patient_id  text not null references public.patients (id) on delete cascade,
    id          text not null,
    data        jsonb not null,
    updated_at  timestamptz not null default now(),
    primary key (patient_id, id)
);

create table if not exists public.history (
    patient_id  text not null references public.patients (id) on delete cascade,
    id          text not null,
    data        jsonb not null,
    created_at  bigint not null default 0,
    primary key (patient_id, id)
);
create index if not exists history_recent_idx on public.history (patient_id, created_at desc);

create table if not exists public.alerts (
    caretaker_code  text not null references public.caretakers (code) on delete cascade,
    id              text not null,
    patient_id      text,
    data            jsonb not null,
    created_at      bigint not null default 0,
    primary key (caretaker_code, id)
);
create index if not exists alerts_recent_idx on public.alerts (caretaker_code, created_at desc);

-- ───────────── helpers used by the access rules ─────────────

create or replace function public.owns_code(c text) returns boolean
language sql stable security definer set search_path = public as $$
    select exists (select 1 from caretakers where code = c and user_id = auth.uid());
$$;

create or replace function public.can_see_patient(p text) returns boolean
language sql stable security definer set search_path = public as $$
    select exists (
        select 1 from patients pt join caretakers c on c.code = pt.caretaker_code
        where pt.id = p and c.user_id = auth.uid()
    ) or exists (
        select 1 from patient_devices d where d.patient_id = p and d.user_id = auth.uid()
    );
$$;

create or replace function public.is_real_user() returns boolean
language sql stable as $$
    select auth.uid() is not null and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false;
$$;

-- ───────────── row level security ─────────────

alter table public.caretakers      enable row level security;
alter table public.patients        enable row level security;
alter table public.patient_devices enable row level security;
alter table public.medicines       enable row level security;
alter table public.history         enable row level security;
alter table public.alerts          enable row level security;

drop policy if exists "caretaker reads own account" on public.caretakers;
create policy "caretaker reads own account" on public.caretakers
    for select using (user_id = auth.uid());
drop policy if exists "caretaker creates own account" on public.caretakers;
create policy "caretaker creates own account" on public.caretakers
    for insert with check (user_id = auth.uid() and public.is_real_user());
drop policy if exists "caretaker updates own account" on public.caretakers;
create policy "caretaker updates own account" on public.caretakers
    for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "caretaker manages own patients" on public.patients;
create policy "caretaker manages own patients" on public.patients
    for all using (public.owns_code(caretaker_code)) with check (public.owns_code(caretaker_code));
drop policy if exists "patient phone reads its patient" on public.patients;
create policy "patient phone reads its patient" on public.patients
    for select using (public.can_see_patient(id));

drop policy if exists "phone sees own links" on public.patient_devices;
create policy "phone sees own links" on public.patient_devices
    for select using (user_id = auth.uid());
-- No insert policy: phones are linked only through link_patient() below.

drop policy if exists "medicines for allowed patient" on public.medicines;
create policy "medicines for allowed patient" on public.medicines
    for all using (public.can_see_patient(patient_id)) with check (public.can_see_patient(patient_id));

drop policy if exists "history for allowed patient" on public.history;
create policy "history for allowed patient" on public.history
    for all using (public.can_see_patient(patient_id)) with check (public.can_see_patient(patient_id));

drop policy if exists "alerts read" on public.alerts;
create policy "alerts read" on public.alerts
    for select using (public.owns_code(caretaker_code) or public.can_see_patient(patient_id));
drop policy if exists "alerts write" on public.alerts;
create policy "alerts write" on public.alerts
    for insert with check (
        public.owns_code(caretaker_code) or (
            public.can_see_patient(patient_id)
            and exists (select 1 from public.patients p where p.id = patient_id and p.caretaker_code = alerts.caretaker_code)
        )
    );
drop policy if exists "alerts update" on public.alerts;
create policy "alerts update" on public.alerts
    for update using (public.owns_code(caretaker_code) or public.can_see_patient(patient_id))
    with check (public.owns_code(caretaker_code) or public.can_see_patient(patient_id));

-- ───────────── patient phone linking ─────────────

-- "Enter your caretaker's ID" -> list of names to tap. Only id and name are returned.
create or replace function public.find_patients(c text)
returns table (id text, patient_name text)
language sql stable security definer set search_path = public as $$
    select p.id, p.profile ->> 'patientName'
    from patients p
    where p.caretaker_code = upper(regexp_replace(c, '[^A-Za-z0-9]', '', 'g'))
    order by p.profile ->> 'patientName';
$$;

-- Link this phone to one patient, only if the patient belongs to that Caretaker ID.
create or replace function public.link_patient(c text, p text)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
    if auth.uid() is null then
        return false;
    end if;
    if not exists (
        select 1 from patients
        where id = p and caretaker_code = upper(regexp_replace(c, '[^A-Za-z0-9]', '', 'g'))
    ) then
        return false;
    end if;
    insert into patient_devices (user_id, patient_id) values (auth.uid(), p)
    on conflict do nothing;
    return true;
end;
$$;

revoke all on function public.find_patients(text) from public, anon;
revoke all on function public.link_patient(text, text) from public, anon;
grant execute on function public.find_patients(text) to authenticated;
grant execute on function public.link_patient(text, text) to authenticated;

-- ───────────── table access (newer projects do not grant this automatically) ─────────────

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.caretakers, public.patients, public.medicines, public.history, public.alerts to authenticated;
grant select on public.patient_devices to authenticated;
revoke all on public.caretakers, public.patients, public.patient_devices, public.medicines, public.history, public.alerts from anon;

-- ───────────── live updates ─────────────

do $$
declare t text;
begin
    foreach t in array array['patients', 'medicines', 'history', 'alerts'] loop
        if not exists (
            select 1 from pg_publication_tables
            where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
        ) then
            execute format('alter publication supabase_realtime add table public.%I', t);
        end if;
    end loop;
end $$;
