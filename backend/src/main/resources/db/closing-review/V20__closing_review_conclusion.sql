create table closing_review_conclusion (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  command_id uuid not null,
  actor_id uuid not null references app_user(id),
  saved_at timestamptz not null,
  basis_hash char(64) not null,
  object_hashes jsonb not null,
  primary key (tenant_id,closing_folder_id,command_id),
  foreign key (closing_folder_id,tenant_id) references closing_folder(id,tenant_id)
);
