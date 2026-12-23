create function public.stack_owner_summary_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is distinct from 'a990813e-af9d-4e1c-a15d-2e9281128c71'::uuid then
  raise exception 'Owner required' using errcode='42501';
 end if;
 with members as (
 select u.id,u.email,u.created_at as "createdAt",u.last_sign_in_at as "lastSignInAt",u.email_confirmed_at as "emailConfirmedAt",
 p.username,p.display_name as "profileDisplayName",
 coalesce(m.data::jsonb->'settings','{}'::jsonb) settings,
 case when jsonb_typeof(m.data::jsonb)='array' then m.data::jsonb when jsonb_typeof(m.data::jsonb->'items')='array' then m.data::jsonb->'items' else '[]'::jsonb end items,
 case when jsonb_typeof(m.data::jsonb->'feedback')='array' then m.data::jsonb->'feedback' else '[]'::jsonb end feedback,
 (select count(*) from public.friends f where f.user_id=u.id) as "friendCount",
 (select count(*) from public.friend_requests f where f.requested_id=u.id and f.status='pending') as "incomingPending",
 (select count(*) from public.friend_requests f where f.requester_id=u.id and f.status='pending') as "outgoingPending"
 from auth.users u left join public.profiles p on p.id=u.id
 left join lateral (select data from public.media_items where user_id=u.id order by updated_at desc nulls last limit 1) m on true
 ), entries as (select jsonb_array_elements(items) e from members)
 select jsonb_build_object('generatedAt',now(),'members',coalesce((select jsonb_agg(to_jsonb(m) order by m.username) from members m),'[]'::jsonb),
 'summary',jsonb_build_object('members',(select count(*) from members),'mediaItems',count(*),
 'privateItems',count(*) filter(where e->>'isPrivate'='true'),'publicItems',count(*) filter(where e->>'isPrivate' is distinct from 'true'),
 'completedItems',count(*) filter(where e->>'status'='completed'),'pendingFriendRequests',(select count(*) from public.friend_requests where status='pending'),
 'friendships',(select count(*) from public.friends),'feedbackItems',(select coalesce(sum(jsonb_array_length(feedback)),0) from members)))
 into result from entries;
 return result;
end $$;
revoke all on function public.stack_owner_summary_v1() from public,anon;
grant execute on function public.stack_owner_summary_v1() to authenticated;
