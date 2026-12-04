alter table workpaper add unique (tenant_id, closing_folder_id, id);
create table workpaper_basis_record (
  record_no bigint generated always as identity primary key,
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  workpaper_id uuid not null,
  recorded_at timestamptz not null,
  actor_id uuid not null references app_user(id),
  decision text not null,
  source_hash char(64) not null,
  source_amount numeric not null,
  import_version integer not null,
  taxonomy_version integer not null,
  note_text text not null,
  review_comment text,
  documents jsonb not null,
  foreign key (tenant_id, closing_folder_id, workpaper_id)
    references workpaper(tenant_id, closing_folder_id, id)
);
create index workpaper_basis_history on workpaper_basis_record(tenant_id,closing_folder_id,workpaper_id,record_no desc);
