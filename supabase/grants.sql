-- SmartMed: let signed-in users reach the tables (Row Level Security still decides which rows).
-- Not-signed-in visitors (anon) get nothing.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.caretakers, public.patients, public.medicines, public.history, public.alerts to authenticated;
grant select on public.patient_devices to authenticated;
revoke all on public.caretakers, public.patients, public.patient_devices, public.medicines, public.history, public.alerts from anon;
