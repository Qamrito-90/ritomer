create table workspace_preference (
  tenant_id uuid not null references tenant(id),
  actor_id uuid not null references app_user(id),
  revision integer not null check(revision>0),
  density text not null check(density in ('compact','comfort')),
  last_folder uuid,
  last_step text not null,
  primary key(tenant_id,actor_id),
  foreign key(last_folder,tenant_id) references closing_folder(id,tenant_id)
);

create table workspace_tree_preference (
  tenant_id uuid not null,actor_id uuid not null references app_user(id),closing_folder_id uuid not null,
  period_start date not null,period_end date not null,view_code text not null check(view_code in ('balance','income')),
  revision integer not null check(revision>0),branches jsonb not null check(jsonb_typeof(branches)='array'),
  primary key(tenant_id,actor_id,closing_folder_id,period_start,period_end,view_code),
  foreign key(closing_folder_id,tenant_id) references closing_folder(id,tenant_id)
);
