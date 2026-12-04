create table statement_presentation_order (
  tenant_id uuid not null,closing_folder_id uuid not null,parent_code text not null,
  revision integer not null check(revision>0),order_codes jsonb not null check(jsonb_typeof(order_codes)='array'),
  taxonomy_version integer not null,actor_id uuid not null references app_user(id),
  primary key(tenant_id,closing_folder_id,parent_code),
  foreign key(closing_folder_id,tenant_id) references closing_folder(id,tenant_id)
);
