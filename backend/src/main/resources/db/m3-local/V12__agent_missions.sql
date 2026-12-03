-- Applied only alongside V1..V11 on the disposable local M3 campaign database.
create table agent_mission (
  id uuid primary key,
  tenant_id uuid not null,
  closing_folder_id uuid not null,
  actor_id uuid not null references app_user(id),
  account_code text not null,
  status text not null check (status in ('RUNNING','WAITING','AGREED','REJECTED','CANCELLED','EXPIRED','INTERRUPTED','UNKNOWN_RESULT','UNAVAILABLE','STALE','ABSTAINED')),
  started_at timestamptz not null,
  deadline timestamptz not null check (deadline > started_at),
  revision integer not null check (revision > 0),
  trial_id uuid unique,
  snapshot jsonb not null,
  unique(tenant_id,id),
  check (jsonb_typeof(snapshot) = 'object' and snapshot ?& array['id','scope','status','revision','objective','startedAt','deadline','reads','attempts','externalBudgetUsd','externalSpentUsd']),
  check ((snapshot->'scope' ?& array['tenantId','folderId','actorId','accountCode','role']) is true),
  check ((snapshot->>'externalBudgetUsd' = '0' and snapshot->>'externalSpentUsd' = '0'
      and snapshot->>'maxAttempts' = '1' and snapshot->>'maxReads' = '2') is true),
  check ((trial_id is null and (snapshot->>'attempts')::int=0) or
         (trial_id is not null and (snapshot->>'attempts')::int=1 and (snapshot->>'requestSha256' ~ '^[a-f0-9]{64}$') is true)),
  foreign key(closing_folder_id,tenant_id) references closing_folder(id,tenant_id),
  check (((snapshot->>'id')::uuid = id and snapshot->>'status' = status and (snapshot->>'revision')::integer = revision) is true),
  check ((snapshot->'scope'->>'role' = 'ACCOUNTANT') is true),
  check (((snapshot->'scope'->>'tenantId')::uuid = tenant_id and (snapshot->'scope'->>'actorId')::uuid = actor_id
     and (snapshot->'scope'->>'folderId')::uuid = closing_folder_id and snapshot->'scope'->>'accountCode' = account_code) is true),
  check ((snapshot->>'trialId')::uuid is not distinct from trial_id),
  check (((snapshot->>'reads')::int between 0 and 2 and (snapshot->>'attempts')::int between 0 and 1) is true),
  check (status not in ('WAITING','AGREED','REJECTED') or jsonb_typeof(snapshot->'proposal') = 'object' and snapshot ? 'proposal')
);
create unique index agent_mission_one_open on agent_mission(tenant_id,closing_folder_id,actor_id,account_code)
  where status in ('RUNNING','WAITING');
create index agent_mission_by_account on agent_mission(tenant_id,closing_folder_id,actor_id,account_code,started_at desc);
create table agent_mission_event (
  tenant_id uuid not null,
  mission_id uuid not null,
  revision integer not null,
  occurred_at timestamptz not null,
  action text not null,
  actor_id uuid references app_user(id),
  proposal_id uuid,
  proposal_version integer,
  primary key(tenant_id,mission_id,revision),
  foreign key(tenant_id,mission_id) references agent_mission(tenant_id,id),
  check ((proposal_id is null) = (proposal_version is null))
);
create function protect_agent_mission_event() returns trigger language plpgsql as $$
begin
  raise exception 'Mission history is append-only';
end;
$$;
create trigger agent_mission_event_append_only before update or delete on agent_mission_event
for each row execute function protect_agent_mission_event();
