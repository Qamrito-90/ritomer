create table mapping_review_flag (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  import_version integer not null,
  account_code text not null,
  revision integer not null check (revision>0),
  command_id uuid not null,
  actor_id uuid not null references app_user(id),
  opened boolean not null,
  reason text not null check(length(btrim(reason)) between 1 and 500),
  saved_at timestamptz not null,
  primary key(tenant_id,closing_folder_id,import_version,account_code,revision),
  unique(tenant_id,closing_folder_id,command_id),
  foreign key(tenant_id,closing_folder_id,import_version) references balance_import(tenant_id,closing_folder_id,version)
);
