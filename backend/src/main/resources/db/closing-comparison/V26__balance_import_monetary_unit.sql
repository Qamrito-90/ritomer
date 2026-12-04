create table balance_import_monetary_unit (
  tenant_id uuid not null,closing_folder_id uuid not null,import_version integer not null,
  currency char(3) not null check(currency ~ '^[A-Z]{3}$'),declared_by uuid not null references app_user(id),
  primary key(tenant_id,closing_folder_id,import_version),
  foreign key(tenant_id,closing_folder_id,import_version) references balance_import(tenant_id,closing_folder_id,version)
);
