create table historical_correction_resolution (
  tenant_id uuid not null,closing_folder_id uuid not null,command_id uuid not null,
  request_id text not null,source_paper uuid not null,target_paper uuid not null,
  target_basis char(64) not null,basis_hash char(64) not null,reason text not null check(length(btrim(reason)) between 1 and 500),
  actor_id uuid not null references app_user(id),saved_at timestamptz not null,
  primary key(tenant_id,closing_folder_id,command_id),
  foreign key(tenant_id,closing_folder_id,source_paper) references workpaper(tenant_id,closing_folder_id,id),
  foreign key(tenant_id,closing_folder_id,target_paper) references workpaper(tenant_id,closing_folder_id,id),
  check(source_paper<>target_paper)
);
