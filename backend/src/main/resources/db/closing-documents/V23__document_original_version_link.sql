create table document_series (
  id uuid not null, tenant_id uuid not null, closing_folder_id uuid not null,
  revision integer not null default 1 check(revision>0), archived boolean not null default false,
  primary key(tenant_id,closing_folder_id,id),
  foreign key(closing_folder_id,tenant_id) references closing_folder(id,tenant_id)
);
create table document_link (
  tenant_id uuid not null, closing_folder_id uuid not null, series_id uuid not null, workpaper_id uuid not null,
  primary key(tenant_id,closing_folder_id,series_id,workpaper_id),
  foreign key(tenant_id,closing_folder_id,series_id) references document_series(tenant_id,closing_folder_id,id),
  foreign key(tenant_id,closing_folder_id,workpaper_id) references workpaper(tenant_id,closing_folder_id,id)
);
alter table document add column closing_folder_id uuid, add column series_id uuid,
  add column version_no integer not null default 1 check(version_no>0);
insert into document_series(tenant_id,closing_folder_id,id)
select d.tenant_id,w.closing_folder_id,d.id from document d join workpaper w on w.id=d.workpaper_id and w.tenant_id=d.tenant_id;
update document d set closing_folder_id=w.closing_folder_id,series_id=d.id
from workpaper w where w.id=d.workpaper_id and w.tenant_id=d.tenant_id;
insert into document_link select tenant_id,closing_folder_id,series_id,workpaper_id from document;
alter table document alter column closing_folder_id set not null,alter column series_id set not null,alter column workpaper_id drop not null,
  drop constraint fk_document_workpaper, add foreign key(tenant_id,closing_folder_id,workpaper_id) references workpaper(tenant_id,closing_folder_id,id),
  add foreign key(tenant_id,closing_folder_id,series_id) references document_series(tenant_id,closing_folder_id,id),
  add unique(tenant_id,closing_folder_id,series_id,version_no);
create index document_folder_checksum on document(tenant_id,closing_folder_id,checksum_sha256);
create index document_link_by_workpaper on document_link(tenant_id,closing_folder_id,workpaper_id);
create table document_library_command (
  tenant_id uuid not null, closing_folder_id uuid not null, command_id uuid not null, actor_id uuid not null references app_user(id),
  fingerprint char(64) not null, series_id uuid not null, revision integer not null, version_id uuid not null references document(id),
  primary key(tenant_id,closing_folder_id,command_id),
  foreign key(tenant_id,closing_folder_id,series_id) references document_series(tenant_id,closing_folder_id,id)
);
-- Les dépôts par la route historique restent des originaux rattachés à leur justification.
create function initialize_anchored_document() returns trigger language plpgsql as $body$
begin
  if new.series_id is null then
    select w.closing_folder_id into strict new.closing_folder_id from workpaper w where w.tenant_id=new.tenant_id and w.id=new.workpaper_id;
    new.series_id := new.id;
    insert into document_series(tenant_id,closing_folder_id,id) values(new.tenant_id,new.closing_folder_id,new.id);
    insert into document_link values(new.tenant_id,new.closing_folder_id,new.id,new.workpaper_id);
  end if;
  return new;
end $body$;
create trigger document_origin before insert on document for each row execute function initialize_anchored_document();

create view document_current_linked as
select d.id,d.tenant_id,l.workpaper_id,d.storage_backend,d.storage_object_key,d.file_name,d.media_type,d.byte_size,d.checksum_sha256,
       d.source_label,d.document_date,d.created_at,d.created_by_user_id,d.closing_folder_id,d.series_id,d.version_no
from document_series s join document_link l on (l.tenant_id,l.closing_folder_id,l.series_id)=(s.tenant_id,s.closing_folder_id,s.id)
join lateral (select v.* from document v where (v.tenant_id,v.closing_folder_id,v.series_id)=(s.tenant_id,s.closing_folder_id,s.id)
              order by version_no desc limit 1) d on true where not s.archived;
