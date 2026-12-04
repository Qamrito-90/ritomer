alter table export_pack add unique (tenant_id, closing_folder_id, id);
create table export_pack_journal_basis (
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  pack_id uuid not null,
  journal_revision bigint not null check (journal_revision >= 0),
  primary key (tenant_id, closing_folder_id, pack_id),
  foreign key (tenant_id,closing_folder_id,pack_id) references export_pack(tenant_id,closing_folder_id,id)
);
