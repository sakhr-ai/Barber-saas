-- Ensure the SECURITY DEFINER function can update queue state without restoring
-- direct UPDATE access to authenticated shop members.
begin;

alter function public.start_queue_entry(uuid) owner to postgres;
grant select on public.queue_entries to postgres;
grant update (status, started_at, updated_at) on public.queue_entries to postgres;

notify pgrst, 'reload schema';
commit;
