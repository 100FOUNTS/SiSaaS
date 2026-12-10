-- The last migration that existed when both concurrent stories ran `ls`.
alter table profiles add column if not exists locale text;
