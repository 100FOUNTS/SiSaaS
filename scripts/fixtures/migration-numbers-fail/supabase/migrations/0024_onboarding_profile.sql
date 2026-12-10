-- Story B. Its design.md said 00NN and told the implementer to run `ls` and take the next free
-- number. It did exactly that, saw 0023, and wrote 0024 — in the same minutes as story A.
alter table profiles add column if not exists onboarding_completed_at timestamptz;
