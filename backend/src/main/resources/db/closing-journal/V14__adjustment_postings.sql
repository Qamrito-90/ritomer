alter table adjustment_draft_revision add unique
  (tenant_id, closing_folder_id, import_version, draft_id, revision);

create table adjustment_posting (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  import_version integer not null,
  journal_revision bigint not null check (journal_revision > 0),
  posting_id uuid not null,
  draft_id uuid not null,
  draft_revision integer not null,
  kind varchar(10) not null check (kind in ('APPLY', 'REVERSAL')),
  original_id uuid,
  original_kind varchar(10) not null default 'APPLY' check (original_kind = 'APPLY'),
  reason varchar(500) not null,
  entry_date date not null,
  author_id uuid not null references app_user(id),
  saved_at timestamptz not null,
  command_id uuid not null,
  preview_hash char(64) not null,
  primary key (tenant_id, closing_folder_id, import_version, journal_revision),
  unique (tenant_id, closing_folder_id, command_id),
  unique (tenant_id, closing_folder_id, posting_id),
  unique (tenant_id, closing_folder_id, import_version, draft_id, draft_revision, posting_id, kind),
  foreign key (tenant_id, closing_folder_id, import_version, draft_id, draft_revision)
    references adjustment_draft_revision(tenant_id, closing_folder_id, import_version, draft_id, revision),
  foreign key (tenant_id, closing_folder_id, import_version, draft_id, draft_revision, original_id, original_kind)
    references adjustment_posting(tenant_id, closing_folder_id, import_version, draft_id, draft_revision, posting_id, kind),
  check ((kind = 'APPLY' and original_id is null and reason = '') or
         (kind = 'REVERSAL' and original_id is not null and length(trim(reason)) > 0))
);
create unique index adjustment_apply_once on adjustment_posting(tenant_id, closing_folder_id, draft_id)
  where kind = 'APPLY';
create unique index adjustment_reverse_once on adjustment_posting(tenant_id, closing_folder_id, original_id)
  where kind = 'REVERSAL';

create table adjustment_preparation (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  command_id uuid not null,
  import_version integer not null,
  basis_hash char(64) not null,
  no_entries boolean not null,
  reason varchar(500) not null,
  author_id uuid not null references app_user(id),
  saved_at timestamptz not null,
  primary key (tenant_id, closing_folder_id, command_id),
  foreign key (tenant_id, closing_folder_id, import_version)
    references balance_import(tenant_id, closing_folder_id, version)
);
