create function public.stack_social_delta_v1(known text default '') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare revision text;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 select coalesce(string_agg(m.user_id::text||':'||coalesce(m.updated_at::text,''),',' order by m.user_id),'empty') into revision
 from public.media_items m where m.user_id<>auth.uid()
 and exists(select from public.friends f where f.user_id=auth.uid() and f.friend_id=m.user_id)
 and exists(select from public.friends f where f.friend_id=auth.uid() and f.user_id=m.user_id);
 revision:=md5(auth.uid()::text||revision);
 if known=revision then return null; end if;
 return jsonb_build_object('revision',revision,'rows',coalesce((
 select jsonb_agg(jsonb_build_object('user_id',v.user_id,'data',
 jsonb_set(v.data,'{settings}',(v.data->'settings') || jsonb_build_object(
 'avatar',case when length(s->>'avatar')<=24000 and s->>'avatar' ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' then s->>'avatar' end,
 'accent',case when s->>'accent' in ('mint','gold','violet','rose','blue') then s->>'accent' end))))
 from public.stack_visible_friends_v1() v join public.media_items m on m.user_id=v.user_id
 cross join lateral (select m.data->'settings' as s) prefs),'[]'::jsonb));
end $$;
revoke all on function public.stack_social_delta_v1(text) from public,anon;
grant execute on function public.stack_social_delta_v1(text) to authenticated;
