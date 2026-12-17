-- PM82: when a person was asked for an email address and answered, yes or no, so that they are asked once.
alter table user_email add column asked_at timestamptz;
