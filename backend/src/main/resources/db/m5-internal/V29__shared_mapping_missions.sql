-- Operator-owned admission. The runtime only reads these two slots.
create table m5_mission_folder (
  slot text primary key check (slot in ('A','B')),
  tenant_id uuid not null unique,
  closing_folder_id uuid not null unique check (closing_folder_id not in
    ('00480000-0000-4000-8000-000000000004','00520000-0000-4000-8000-000000000004')),
  unique (closing_folder_id, tenant_id),
  foreign key (closing_folder_id, tenant_id) references closing_folder(id, tenant_id)
);

-- A nullable foreign key leaves historical rows and their receipts untouched.
alter table agent_mission add column shared_folder_id uuid;
alter table agent_mission add foreign key (shared_folder_id,tenant_id)
  references m5_mission_folder(closing_folder_id,tenant_id);
alter table agent_mission drop constraint agent_mission_decision_mode;
alter table agent_mission add constraint agent_mission_decision_mode check (
  coalesce(snapshot->>'decisionMode','REVIEW_ONLY') in ('REVIEW_ONLY','ASSIGNMENT')
  and (shared_folder_id is null or (shared_folder_id = closing_folder_id and snapshot->>'decisionMode' = 'ASSIGNMENT') is true)
  and (coalesce(snapshot->>'decisionMode','REVIEW_ONLY') <> 'ASSIGNMENT' or
       (status <> 'AGREED' and (shared_folder_id is not null or closing_folder_id = '00520000-0000-4000-8000-000000000004')))
  and (status <> 'APPLIED' or snapshot->>'decisionMode' = 'ASSIGNMENT') is true
);

-- Only the owner of the successful compare-and-set may dispatch. These private
-- transport facts are separate from the versioned human decision receipt.
alter table agent_mission add column transport_consumed boolean not null default false;
alter table agent_mission add column transport_receipt text;
alter table agent_mission add constraint m5_transport_state check (
  (not transport_consumed or (shared_folder_id is not null and trial_id is not null))
  and (transport_receipt is null or
       (transport_consumed and transport_receipt in ('SUGGESTION','ABSTENTION','INVALID','UNAVAILABLE','TIMEOUT')))
);
