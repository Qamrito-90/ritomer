create table closing_folder_revision (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  revision_no integer not null check(revision_no>0),
  command_id uuid not null,
  reference_pack uuid not null,
  actor_id uuid not null references app_user(id),
  opened_at timestamptz not null,
  reason varchar(500) not null check (length(trim(reason))>0),
  archived_at timestamptz,
  archived_by uuid,
  primary key(tenant_id,closing_folder_id,revision_no),
  unique(tenant_id,closing_folder_id,command_id),
  unique(tenant_id,closing_folder_id,reference_pack),
  foreign key(tenant_id,closing_folder_id,reference_pack) references export_pack(tenant_id,closing_folder_id,id)
);
create table closing_revision_pack (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  revision_no integer not null,
  pack_id uuid not null,
  primary key(tenant_id,closing_folder_id,pack_id),
  foreign key(tenant_id,closing_folder_id,revision_no) references closing_folder_revision(tenant_id,closing_folder_id,revision_no),
  foreign key(tenant_id,closing_folder_id,pack_id) references export_pack(tenant_id,closing_folder_id,id)
);
