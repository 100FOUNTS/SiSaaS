-- Same number wearing different padding. A runner sorting as text puts this nowhere near the two
-- above, which is why the check compares numerically rather than by string.
alter table profiles add column if not exists nothing_real boolean;
