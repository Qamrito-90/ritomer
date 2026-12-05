-- Invoked on the owned M4 cluster with a checked run UUID. No writes or secrets.
begin transaction read only;
select jsonb_build_object(
  'id', m.id, 'tenant',m.tenant_id, 'actor',m.actor_id,'folder',m.closing_folder_id,'account',m.account_code,
  'status',m.status,'revision',m.revision,'proposal',m.snapshot->'proposal','receipt',m.snapshot->'receipt',
  'attempts',m.snapshot->'attempts','trial',m.trial_id,'spent',m.snapshot->'externalSpentUsd',
  'history',(select jsonb_agg(jsonb_build_object('revision',e.revision,'action',e.action,'actor',e.actor_id,
    'proposalId',e.proposal_id,'proposalVersion',e.proposal_version,'receipt',e.decision_receipt) order by e.revision)
    from agent_mission_event e where (e.tenant_id,e.mission_id)=(m.tenant_id,m.id)),
  'missionAudit',(select jsonb_agg(jsonb_build_object('action',a.action,'actor',a.actor_user_id,'metadata',a.metadata)
    order by (a.metadata->>'revision')::int) from audit_event a where a.tenant_id=m.tenant_id
    and a.resource_type='AGENT_MISSION' and a.resource_id=m.id::text and a.request_id=m.id::text),
  'currentMapping',(select jsonb_build_object('id',mm.id,'target',mm.target_code) from manual_mapping mm
    where (mm.tenant_id,mm.closing_folder_id,mm.account_code)=(m.tenant_id,m.closing_folder_id,m.account_code)),
  'creationAudit',(select jsonb_agg(jsonb_build_object('id',a.resource_id,'actor',a.actor_user_id,'target',a.metadata#>>'{targetCode,after}'))
    from audit_event a where a.action='MANUAL_MAPPING.CREATED' and a.resource_type='MANUAL_MAPPING'
    and a.tenant_id=m.tenant_id and exists (
      select 1 from audit_event d where d.tenant_id=a.tenant_id and d.resource_type='AGENT_MISSION'
      and d.resource_id=m.id::text and d.request_id=m.id::text and d.action in ('MISSION_ACCEPT','MISSION_CORRECT')
      and d.metadata->>'revision'=m.revision::text and d.metadata->>'mappingId'=a.resource_id
    )),
  'accountWrites',(select count(*) from audit_event a where a.tenant_id=m.tenant_id and a.resource_type='MANUAL_MAPPING'
    and a.metadata->>'closingFolderId'=m.closing_folder_id::text and a.metadata->>'accountCode'=m.account_code)
)
from agent_mission m where m.id=:'run'::uuid and m.tenant_id='036a0000-0000-4000-8000-000000000001'
and m.closing_folder_id in ('00480000-0000-4000-8000-000000000004','00520000-0000-4000-8000-000000000004')
and m.actor_id='036a0000-0000-4000-8000-000000000002';
commit;
