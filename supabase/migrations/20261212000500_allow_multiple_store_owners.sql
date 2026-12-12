begin;

-- The Admin app authorizes every trusted account by role='owner'; allow more
-- than one trusted owner profile for the same small business.
drop index if exists public.profiles_single_owner_uq;

commit;
