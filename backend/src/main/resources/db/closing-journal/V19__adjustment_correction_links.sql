alter table adjustment_posting add unique (tenant_id,closing_folder_id,import_version,posting_id,kind);
create table adjustment_replacement_link (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  import_version integer not null,
  draft_id uuid not null,
  first_revision integer not null default 1 check (first_revision=1),
  reversal_id uuid not null,
  kind varchar(10) not null default 'REVERSAL' check (kind='REVERSAL'),
  primary key (tenant_id,closing_folder_id,draft_id),
  unique (tenant_id,closing_folder_id,reversal_id),
  foreign key (tenant_id,closing_folder_id,import_version,draft_id,first_revision)
    references adjustment_draft_revision(tenant_id,closing_folder_id,import_version,draft_id,revision),
  foreign key (tenant_id,closing_folder_id,import_version,reversal_id,kind)
    references adjustment_posting(tenant_id,closing_folder_id,import_version,posting_id,kind)
);
create table adjustment_draft_disposition (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  import_version integer not null,
  draft_id uuid not null,
  revision integer not null,
  reason varchar(500) not null check(length(trim(reason))>0),
  command_id uuid not null,
  actor_id uuid not null references app_user(id),
  saved_at timestamptz not null,
  primary key(tenant_id,closing_folder_id,draft_id,revision),
  unique(tenant_id,closing_folder_id,command_id),
  foreign key(tenant_id,closing_folder_id,import_version,draft_id,revision)
    references adjustment_draft_revision(tenant_id,closing_folder_id,import_version,draft_id,revision)
);
