create table closing_folder_successor (
  tenant_id uuid not null,
  source_id uuid not null,
  target_id uuid not null,
  command_id uuid not null,
  source_updated_at timestamptz not null,
  target_start date not null,
  target_end date not null,
  target_name text not null,
  target_reference text,
  actor_id uuid not null references app_user(id),
  created_at timestamptz not null,
  primary key(tenant_id,target_id),
  unique(tenant_id,source_id,command_id),
  unique(tenant_id,source_id,target_start,target_end),
  check(source_id<>target_id and target_start<=target_end),
  foreign key(source_id,tenant_id) references closing_folder(id,tenant_id),
  foreign key(target_id,tenant_id) references closing_folder(id,tenant_id)
);
create table period_mapping_proposal (
  tenant_id uuid not null,
  target_id uuid not null,
  account_code text not null,
  target_code text not null,
  source_import_version integer not null,
  source_taxonomy_version integer not null,
  primary key(tenant_id,target_id,account_code),
  foreign key(tenant_id,target_id) references closing_folder_successor(tenant_id,target_id)
);
