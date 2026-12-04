create table adjustment_draft_revision (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  draft_id uuid not null,
  revision integer not null check (revision > 0),
  command_id uuid not null,
  author_id uuid not null references app_user(id),
  saved_at timestamptz not null,
  import_version integer not null,
  entry_date date not null,
  description varchar(500) not null,
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  primary key (tenant_id, closing_folder_id, draft_id, revision),
  unique (tenant_id, closing_folder_id, command_id),
  foreign key (closing_folder_id, tenant_id) references closing_folder(id, tenant_id),
  foreign key (tenant_id, closing_folder_id, import_version)
    references balance_import(tenant_id, closing_folder_id, version)
);
