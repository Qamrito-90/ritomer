-- Combined local environment only. Missing mode on V12 snapshots means review without assignment.
alter table agent_mission drop constraint agent_mission_status_check;
alter table agent_mission add constraint agent_mission_status_check check (
  status in ('RUNNING','WAITING','AGREED','APPLIED','REJECTED','CANCELLED','EXPIRED',
             'INTERRUPTED','UNKNOWN_RESULT','UNAVAILABLE','STALE','ABSTAINED')
);
alter table agent_mission add constraint agent_mission_decision_mode check (
  coalesce(snapshot->>'decisionMode', 'REVIEW_ONLY') in ('REVIEW_ONLY','ASSIGNMENT')
  and (coalesce(snapshot->>'decisionMode', 'REVIEW_ONLY') <> 'ASSIGNMENT' or
       (closing_folder_id = '00520000-0000-4000-8000-000000000004' and status <> 'AGREED'))
  and (status <> 'APPLIED' or coalesce(snapshot->>'decisionMode', 'REVIEW_ONLY') = 'ASSIGNMENT')
);
alter table agent_mission add constraint agent_mission_receipt check (
  (case when snapshot->>'decisionMode' = 'ASSIGNMENT' and status in ('APPLIED','REJECTED') then
    jsonb_typeof(snapshot->'receipt') = 'object'
    and snapshot#>>'{receipt,proposalId}' = snapshot#>>'{proposal,id}'
    and snapshot#>>'{receipt,proposalVersion}' = snapshot#>>'{proposal,version}'
    and snapshot#>>'{receipt,fingerprint}' = snapshot#>>'{proposal,fingerprint}'
    and snapshot#>>'{receipt,proposedTarget}' = snapshot#>>'{proposal,targetCode}'
    and (snapshot#>>'{receipt,actorId}')::uuid = actor_id
    and (snapshot#>>'{receipt,baseRevision}')::int = revision - 1
    and (case when status = 'APPLIED' then
      (snapshot#>>'{receipt,mappingId}')::uuid is not null
      and ((snapshot#>>'{receipt,action}' = 'ACCEPT' and snapshot#>>'{receipt,correctedTarget}' is null
           and snapshot#>>'{receipt,appliedTarget}' = snapshot#>>'{proposal,targetCode}')
        or (snapshot#>>'{receipt,action}' = 'CORRECT' and snapshot#>>'{receipt,correctedTarget}' <> snapshot#>>'{proposal,targetCode}'
           and snapshot#>>'{receipt,appliedTarget}' = snapshot#>>'{receipt,correctedTarget}'))
    else snapshot#>>'{receipt,action}' = 'REJECT' and snapshot#>>'{receipt,mappingId}' is null
      and snapshot#>>'{receipt,appliedTarget}' is null and snapshot#>>'{receipt,correctedTarget}' is null end)
  else snapshot->>'receipt' is null end) is true
);
alter table agent_mission_event add column decision_receipt jsonb;
alter table agent_mission_event add constraint agent_mission_event_decision check (
  (decision_receipt is null and action not in ('ACCEPT','CORRECT','REJECT')) or (jsonb_typeof(decision_receipt) = 'object'
    and action = decision_receipt->>'action' and action in ('ACCEPT','CORRECT','REJECT')
    and (decision_receipt->>'baseRevision')::int + 1 = revision
    and (decision_receipt->>'actorId')::uuid = actor_id
    and (decision_receipt->>'proposalId')::uuid = proposal_id
    and (decision_receipt->>'proposalVersion')::int = proposal_version) is true
);
