-- psql --no-psqlrc --set=ON_ERROR_STOP=1 --set=run=<UUID>. Output contains only synthetic evidence.
begin transaction read only;
select jsonb_build_object(
  'id', m.id, 'status', m.status, 'snapshot', m.snapshot,
  'events', (select jsonb_agg(jsonb_build_object('revision',e.revision,'action',e.action,'author',e.actor_id,
       'proposal',e.proposal_id,'version',e.proposal_version) order by e.revision)
       from agent_mission_event e where e.tenant_id=m.tenant_id and e.mission_id=m.id),
  'auditCount', (select count(*) from audit_event a where a.tenant_id=m.tenant_id and a.resource_type='AGENT_MISSION' and a.resource_id=m.id::text),
  'mappingCount', (select count(*) from manual_mapping a where a.tenant_id=m.tenant_id and a.closing_folder_id=m.closing_folder_id and a.account_code=m.account_code),
  'migrations', (select jsonb_agg(version order by installed_rank) from flyway_schema_history where success and version is not null)
)
from agent_mission m where m.id=:'run'::uuid and m.tenant_id='036a0000-0000-4000-8000-000000000001'
  and m.closing_folder_id='00480000-0000-4000-8000-000000000004' and m.account_code='1000'
  and m.actor_id='036a0000-0000-4000-8000-000000000002';
commit;
